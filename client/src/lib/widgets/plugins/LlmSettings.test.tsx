import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

// Mock the LLM Tauri command adapter so the panel (the form + the model picker + the chat tester) can
// be exercised without a backend. Every fn is a spy so we can assert call args. The api_key is
// write-only over the bridge, so llmConfigStatus only ever reports `hasKey` (see llm-types.ts).
vi.mock('./llm-commands', () => ({
	controlStart: vi.fn(() => Promise.resolve()),
	controlStop: vi.fn(() => Promise.resolve()),
	llmConfigStatus: vi.fn(() =>
		Promise.resolve({
			configured: true,
			active: 'openai',
			providers: {
				openai: {
					baseUrl: 'https://my-proxy.test/v1',
					model: 'gpt-4o',
					hasKey: true,
					insecure: false,
					sttModel: '',
					ttsModel: '',
					ttsVoice: ''
				}
			},
			temperature: 0.7,
			maxTokens: 1024,
			agentControl: false
		})
	),
	saveLlmConfig: vi.fn(() => Promise.resolve()),
	setAgentControl: vi.fn(() => Promise.resolve()),
	llmTestConnection: vi.fn(() => Promise.resolve({ model: 'gpt-4o', reply: 'pong' })),
	llmClearKey: vi.fn(() => Promise.resolve()),
	llmComplete: vi.fn(() => Promise.resolve('{"ops":[],"summary":"ok"}')),
	llmListModels: vi.fn(() =>
		Promise.resolve([
			{ id: 'gpt-4o', label: 'gpt-4o' },
			{ id: 'gpt-4o-mini', label: 'gpt-4o-mini' }
		])
	),
	llmTranscribe: vi.fn(() => Promise.resolve('')),
	// Used by the chat tester (useLlmChat) + llm-tts; resolve so a Send doesn't hang.
	llmStream: vi.fn(() => Promise.resolve()),
	llmCancel: vi.fn(() => Promise.resolve()),
	llmSynthesize: vi.fn(() => Promise.reject(new Error('no tts')))
}));

// happy-dom exposes no real mic/speech APIs, so the mic + read-aloud controls never render unless we
// force the feature-detect adapters on. Mock them so the dictation / TTS branches are reachable.
vi.mock('../../stt', () => ({
	sttAvailable: vi.fn(() => true),
	startRecording: vi.fn()
}));
vi.mock('../../tts', () => ({
	ttsAvailable: vi.fn(() => true)
}));
vi.mock('./llm-tts', () => ({
	speakSmart: vi.fn(() => Promise.resolve())
}));

vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => undefined) }));
import LlmSettings from './LlmSettings';
import {
	controlStart,
	controlStop,
	llmClearKey,
	llmComplete,
	llmConfigStatus,
	llmListModels,
	llmStream,
	llmTestConnection,
	llmTranscribe,
	saveLlmConfig,
	setAgentControl
} from './llm-commands';
import type { LlmStatus } from './llm-types';
import { setLlmStudioApi } from './llm-studio';
import { speakSmart } from './llm-tts';
import { startRecording, type Recorder } from '../../stt';
import { handleDelta, resetChat } from '../../../stores/llmStore';
import { emptyMonitorLayout } from '../../core/layoutTree';
import { createTelemetryHub } from '../../core/telemetry';
import { TelemetryHubContext } from '../telemetryContext';

function renderPanel() {
	return render(
		<TelemetryHubContext.Provider value={createTelemetryHub()}>
			<LlmSettings />
		</TelemetryHubContext.Provider>
	);
}

// A configured status with one OpenAI provider that has a saved key — the default the panel loads.
const configuredStatus = (over: Partial<LlmStatus> = {}, hasKey = true): LlmStatus => ({
	configured: hasKey,
	active: 'openai',
	providers: {
		openai: {
			baseUrl: 'https://my-proxy.test/v1',
			model: 'gpt-4o',
			hasKey,
			insecure: false,
			sttModel: '',
			ttsModel: '',
			ttsVoice: ''
		}
	},
	temperature: 0.7,
	maxTokens: 1024,
	agentControl: false,
	...over
});

const baseUrl = () => screen.getByLabelText<HTMLInputElement>('Base URL');
const apiKey = () => document.querySelector<HTMLInputElement>('input[type="password"]')!;
const provider = () => screen.getByLabelText('Provider');
const pickProvider = (name: RegExp) => {
	fireEvent.click(provider());
	fireEvent.click(screen.getByRole('option', { name }));
};
// "Save"/"Test" also appear as <strong> in the help line, so target the actual <button> by its text.
const button = (text: string) =>
	[...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
const click = (text: string) => fireEvent.click(button(text));
const change = (el: Element, value: string) => fireEvent.change(el, { target: { value } });
const checkbox = (text: string) =>
	[...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((c) =>
		c.closest('label')?.textContent?.includes(text)
	)!;
const combobox = (label: string) => document.querySelector(`input[aria-label="${label}"]`)!;
const prompt = () => document.querySelector('textarea')!;

/** The panel with its saved settings filled in, and the given closed sections opened. */
async function openPanel(...sections: RegExp[]) {
	const view = renderPanel();
	for (const name of sections) fireEvent.click(screen.getByRole('button', { name }));
	await waitFor(() => expect(baseUrl().value).toBe('https://my-proxy.test/v1'));
	return view;
}

const LAYOUT = /^Change the layout/;
const CHAT = /^Try a chat/;

beforeEach(() => {
	vi.clearAllMocks();
	resetChat(); // the chat tester shares the module-level llmStore — clear it between tests
	setLlmStudioApi(null); // the layout assistant reads a module-level studio slot — reset it
	vi.mocked(llmConfigStatus).mockResolvedValue(configuredStatus());
	vi.mocked(llmListModels).mockResolvedValue([
		{ id: 'gpt-4o', label: 'gpt-4o' },
		{ id: 'gpt-4o-mini', label: 'gpt-4o-mini' }
	]);
});

describe('provider form', () => {
	it('loads the saved provider and its models without ever showing the key', async () => {
		await openPanel();
		expect(provider()).toHaveTextContent('OpenAI');
		expect(apiKey().value).toBe('');
		expect(apiKey().placeholder).toMatch(/Saved\. Leave blank to keep/);
		await waitFor(() =>
			expect(llmListModels).toHaveBeenCalledWith(
				expect.objectContaining({ provider: 'openai', baseUrl: 'https://my-proxy.test/v1' })
			)
		);
		change(baseUrl(), 'https://other.test/v1');
		expect(baseUrl().value).toBe('https://other.test/v1');
		expect(await screen.findByText(/Unsaved/)).toBeTruthy();
	});

	it('says which providers are ready, and fills in the picked one (a keyless one has no key field)', async () => {
		await openPanel(/^Speech/);
		expect(combobox('Speech-to-text model')).not.toBeNull();
		fireEvent.click(provider());
		expect(screen.getByRole('option', { name: /OpenAI/ })).toHaveTextContent('key saved');
		expect(screen.getByRole('option', { name: /Anthropic/ }).textContent).toBe(
			'Anthropic (Claude)'
		);
		const ollama = screen.getByRole('option', { name: /^Ollama/ });
		expect(ollama).toHaveTextContent('no key needed');
		fireEvent.click(ollama);
		await waitFor(() => expect(baseUrl().value).toBe('http://localhost:11434'));
		expect(apiKey()).toBeNull();
		expect(screen.queryByText(/Saved\. Leave blank to keep/)).toBeNull();
		// Nor can it hear or speak.
		expect(combobox('Speech-to-text model')).toBeNull();
	});

	it('saves every field, clears the key and re-reads the status', async () => {
		await openPanel(/^Speech/, /^Advanced/);
		// Downshift only reports a text that differs from the current value.
		change(combobox('Model'), 'gpt-4o-mini');
		change(combobox('Speech-to-text model'), 'gpt-4o-transcribe');
		change(combobox('Text-to-speech model'), 'tts-1-hd');
		change(combobox('Text-to-speech voice'), 'nova');
		change(document.querySelector('input[type="number"][max="2"]')!, '0.2');
		const maxTokens = document.querySelector('input[type="number"][max="32000"]')!;
		change(maxTokens, '2048');
		fireEvent.click(checkbox('self-signed'));
		change(apiKey(), 'sk-new-key');
		click('Save');
		await waitFor(() =>
			expect(saveLlmConfig).toHaveBeenCalledWith(
				expect.objectContaining({
					provider: 'openai',
					baseUrl: 'https://my-proxy.test/v1',
					apiKey: 'sk-new-key',
					model: 'gpt-4o-mini',
					sttModel: 'gpt-4o-transcribe',
					ttsModel: 'tts-1-hd',
					ttsVoice: 'nova',
					temperature: 0.2,
					maxTokens: 2048,
					insecure: true
				})
			)
		);
		expect(await screen.findByText('Saved')).toBeTruthy();
		expect(llmConfigStatus).toHaveBeenCalledTimes(2);
		expect(apiKey().value).toBe('');

		change(maxTokens, '');
		click('Save');
		await waitFor(() =>
			expect(saveLlmConfig).toHaveBeenLastCalledWith(expect.objectContaining({ maxTokens: 1024 }))
		);
		vi.mocked(saveLlmConfig).mockRejectedValueOnce('disk full');
		await waitFor(() => expect(button('Save').disabled).toBe(false));
		click('Save');
		expect(await screen.findByText(/Couldn.t save: disk full/)).toBeTruthy();
	});

	it('cannot save a provider that needs a key before one is typed', async () => {
		vi.mocked(llmConfigStatus).mockResolvedValue(configuredStatus({}, false));
		await openPanel();
		expect(button('Save').disabled).toBe(true);
		change(apiKey(), 'sk-typed');
		expect(button('Save').disabled).toBe(false);
	});

	it('dismisses the "Saved" tick after 2.5s', async () => {
		vi.useFakeTimers();
		try {
			renderPanel();
			await act(async () => {}); // the saved settings arrive
			await act(async () => {
				click('Save');
				await Promise.resolve();
				await Promise.resolve();
			});
			expect(screen.getByText('Saved')).toBeTruthy();
			await act(async () => {
				await vi.advanceTimersByTimeAsync(2500);
			});
			expect(screen.queryByText('Saved')).toBeNull();
		} finally {
			vi.clearAllTimers();
			vi.useRealTimers();
		}
	});

	it('clears the saved key only once confirmed, and says so when that fails', async () => {
		const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
		await openPanel();
		click('Clear saved key');
		expect(llmClearKey).not.toHaveBeenCalled();

		confirm.mockReturnValue(true);
		vi.mocked(llmClearKey).mockRejectedValueOnce('disk full');
		click('Clear saved key');
		expect(await screen.findByText(/Couldn’t save: disk full/)).toBeTruthy();
		expect(button('Clear saved key')).toBeTruthy();

		vi.mocked(llmConfigStatus).mockResolvedValueOnce(configuredStatus({}, false));
		click('Clear saved key');
		await waitFor(() => expect(button('Clear saved key')).toBeUndefined());
		expect(llmClearKey).toHaveBeenLastCalledWith('openai');
		expect(apiKey().placeholder).toBe('');
		expect(saveLlmConfig).not.toHaveBeenCalled();
		confirm.mockRestore();
	});

	it('tests the connection without saving, and shows the reply or the reason', async () => {
		await openPanel();
		click('Test');
		expect(await screen.findByText(/gpt-4o replied.*pong/)).toBeTruthy();
		expect(llmTestConnection).toHaveBeenCalledWith(
			'openai',
			'https://my-proxy.test/v1',
			'',
			'gpt-4o',
			false
		);
		expect(saveLlmConfig).not.toHaveBeenCalled();
		vi.mocked(llmTestConnection).mockRejectedValueOnce('401 invalid api key');
		click('Test');
		expect(await screen.findByText(/401 invalid api key/)).toBeTruthy();
	});

	it('refreshes the model list and always says what came of it', async () => {
		await openPanel();
		click('Refresh models');
		expect(await screen.findByText('Loaded 2 models')).toBeTruthy();
		vi.mocked(llmListModels).mockResolvedValueOnce([{ id: 'gpt-4o', label: 'gpt-4o' }]);
		click('Refresh models');
		expect(await screen.findByText('Loaded 1 model')).toBeTruthy();
		vi.mocked(llmListModels).mockResolvedValueOnce([]);
		click('Refresh models');
		expect(await screen.findByText(/returned no models/)).toBeTruthy();
		vi.mocked(llmListModels).mockRejectedValueOnce('network down');
		click('Refresh models');
		expect(await screen.findByText(/Could not list models: network down/)).toBeTruthy();
	});

	it('keeps the defaults when there is no active provider, or no status at all', async () => {
		vi.mocked(llmConfigStatus).mockResolvedValue(configuredStatus({ active: '' }));
		renderPanel().unmount(); // a status that arrives after this is dropped
		await act(async () => {});
		const { unmount } = renderPanel();
		await act(async () => {});
		expect(provider()).toHaveTextContent('OpenAI');
		unmount();
		vi.mocked(llmConfigStatus).mockRejectedValue(new Error('no backend'));
		renderPanel();
		await act(async () => {});
		expect(provider()).toHaveTextContent('OpenAI');
		expect(baseUrl().value).toBe('');
	});
});

describe('agent control', () => {
	const toggle = () => checkbox('agent control');

	it('applies at once, on its own: an unsaved provider stays unsaved', async () => {
		await openPanel(/^Advanced/);
		pickProvider(/^Anthropic/);
		fireEvent.click(toggle());
		await waitFor(() => expect(controlStart).toHaveBeenCalled());
		expect(setAgentControl).toHaveBeenCalledWith(true);
		expect(saveLlmConfig).not.toHaveBeenCalled();
		expect(provider()).toHaveTextContent('Anthropic');
	});

	it('loads the models again when the switch interrupts them', async () => {
		vi.mocked(llmListModels).mockReturnValueOnce(new Promise(() => undefined));
		await openPanel(/^Advanced/);
		await waitFor(() => expect(button('Loading models…')).toBeDisabled());
		fireEvent.click(toggle());
		expect(await screen.findByText('Loaded 2 models')).toBeVisible();
		expect(button('Refresh models')).toBeEnabled();
	});

	it('stops the server when switched off', async () => {
		vi.mocked(llmConfigStatus).mockResolvedValue(configuredStatus({ agentControl: true }));
		await openPanel(/^Advanced/);
		expect(toggle().checked).toBe(true);
		fireEvent.click(toggle());
		await waitFor(() => expect(controlStop).toHaveBeenCalled());
		expect(setAgentControl).toHaveBeenCalledWith(false);
		expect(controlStart).not.toHaveBeenCalled();
	});

	it('stays off, and starts nothing, when the change cannot be saved', async () => {
		vi.mocked(setAgentControl).mockRejectedValueOnce('locked');
		await openPanel(/^Advanced/);
		fireEvent.click(toggle());
		expect(await screen.findByText(/Couldn.t save: locked/)).toBeTruthy();
		expect(toggle().checked).toBe(false);
		expect(controlStart).not.toHaveBeenCalled();
		expect(controlStop).not.toHaveBeenCalled();
	});

	it('ignores the switch while the form is saving', async () => {
		let saved!: () => void;
		vi.mocked(saveLlmConfig).mockImplementationOnce(() => new Promise((r) => (saved = r)));
		await openPanel(/^Advanced/);
		click('Save');
		fireEvent.click(toggle());
		expect(saveLlmConfig).toHaveBeenCalledOnce();
		expect(setAgentControl).not.toHaveBeenCalled();
		await act(async () => saved());
	});
});

describe('layout assistant', () => {
	const wire = (result: { applied: number; errors?: string[] }) => {
		const monitor = emptyMonitorLayout();
		const apply = vi.fn(() => ({ addedIds: [], errors: [], ...result }));
		setLlmStudioApi({ monitor: () => monitor, apply });
		return apply;
	};
	const generate = (text: string) => {
		change(prompt(), text);
		fireEvent.click(screen.getByText(/Generate/));
	};

	it('needs a prompt, the studio and a layout', async () => {
		await openPanel(LAYOUT);
		const button = screen.getByText(/Generate/).closest('button')!;
		expect(button.disabled).toBe(true);
		change(prompt(), 'add a clock');
		expect(button.disabled).toBe(false);
		fireEvent.click(button);
		expect(await screen.findByText(/Open the studio canvas first/)).toBeTruthy();
		setLlmStudioApi({ monitor: () => null as never, apply: vi.fn() });
		generate('add a clock');
		expect(await screen.findByText(/No layout to edit yet/)).toBeTruthy();
	});

	it('runs on Ctrl+Enter, applies the reply and clears the prompt', async () => {
		const apply = wire({ applied: 2 });
		await openPanel(LAYOUT);
		fireEvent.keyDown(prompt(), { key: 'Enter', ctrlKey: true }); // nothing typed yet
		change(prompt(), 'add a clock and a gauge');
		fireEvent.keyDown(prompt(), { key: 'Enter' }); // a new line
		fireEvent.keyDown(prompt(), { key: 'a', ctrlKey: true });
		expect(llmComplete).not.toHaveBeenCalled();
		fireEvent.keyDown(prompt(), { key: 'Enter', ctrlKey: true });
		expect(await screen.findByText(/ok — 2 changes/)).toBeTruthy();
		expect(apply).toHaveBeenCalledWith([]);
		expect(prompt().value).toBe('');
	});

	it('says what went wrong, and replaces an older message', async () => {
		wire({ applied: 1, errors: ['bad op'] });
		vi.mocked(startRecording).mockRejectedValueOnce('NotAllowedError');
		await openPanel(LAYOUT);
		click('Speak');
		expect(await screen.findByText(/Voice failed: NotAllowedError/)).toBeTruthy();
		vi.mocked(llmComplete).mockResolvedValueOnce('not json at all');
		generate('do a thing');
		expect(await screen.findByText(/did not return valid layout ops/)).toBeTruthy();
		expect(screen.queryByText(/Voice failed/)).toBeNull();
		generate('again');
		expect(await screen.findByText(/1 change \(bad op\)/)).toBeTruthy();
		vi.mocked(llmComplete).mockResolvedValueOnce('{"ops":[]}');
		generate('no summary');
		expect(await screen.findByText(/Done — 1 change/)).toBeTruthy();
		vi.mocked(llmComplete).mockRejectedValueOnce('timeout');
		generate('boom');
		expect(await screen.findByText(/Failed: timeout/)).toBeTruthy();
	});

	it.each(['monitor', 'prompt', 'unmount'])(
		'does not apply a generated proposal after %s changes',
		async (what) => {
			let current = emptyMonitorLayout();
			const apply = vi.fn(() => ({ applied: 1, addedIds: [], errors: [] }));
			setLlmStudioApi({ monitor: () => current, apply });
			let resolve!: (reply: string) => void;
			vi.mocked(llmComplete).mockImplementationOnce(() => new Promise((r) => (resolve = r)));
			const { unmount } = await openPanel(LAYOUT);
			generate('clear');
			await waitFor(() => expect(llmComplete).toHaveBeenCalled());
			const typed = prompt();
			if (what === 'monitor') current = emptyMonitorLayout();
			else if (what === 'prompt') change(typed, 'new request');
			else unmount();
			await act(async () => resolve('{"ops":[{"op":"clear"}],"summary":"cleared"}'));
			expect(apply).not.toHaveBeenCalled();
			if (what === 'prompt') expect(typed.value).toBe('new request');
		}
	);

	it('dictates into the prompt, after what is there, and never records twice at once', async () => {
		let ready!: (recorder: Recorder) => void;
		vi.mocked(startRecording).mockImplementationOnce(() => new Promise((r) => (ready = r)));
		const recorder: Recorder = {
			stop: async () => ({ bytes: new Uint8Array([1, 2]), mime: 'audio/webm' }),
			cancel: vi.fn()
		};
		await openPanel(LAYOUT);
		click('Speak');
		click('Speak');
		expect(startRecording).toHaveBeenCalledOnce();
		await act(async () => ready(recorder));
		expect(await screen.findByText(/Listening/)).toBeTruthy();
		vi.mocked(llmTranscribe).mockResolvedValueOnce('hello world');
		click('Stop');
		await waitFor(() => expect(prompt().value).toBe('hello world'));
		expect(llmTranscribe).toHaveBeenCalledWith(new Uint8Array([1, 2]), 'audio/webm');

		const dictate = async () => {
			click('Speak');
			await waitFor(() => expect(button('Stop')).toBeTruthy());
			click('Stop');
		};
		vi.mocked(startRecording).mockResolvedValue(recorder);
		vi.mocked(llmTranscribe).mockResolvedValueOnce('more');
		await dictate();
		await waitFor(() => expect(prompt().value).toBe('hello world more'));
		vi.mocked(llmTranscribe).mockRejectedValueOnce('whisper 500');
		await dictate();
		expect(await screen.findByText(/Voice failed: whisper 500/)).toBeTruthy();
	});

	it('drops a transcription that arrives after the panel closed', async () => {
		let transcribed!: (text: string) => void;
		vi.mocked(startRecording).mockResolvedValueOnce({
			cancel: vi.fn(),
			stop: async () => ({ bytes: new Uint8Array(), mime: 'audio/webm' })
		});
		vi.mocked(llmTranscribe).mockImplementationOnce(() => new Promise((r) => (transcribed = r)));
		const { unmount } = await openPanel(LAYOUT);
		const field = prompt();
		click('Speak');
		await waitFor(() => expect(button('Stop')).toBeTruthy());
		click('Stop');
		await waitFor(() => expect(llmTranscribe).toHaveBeenCalled());
		unmount();
		await act(async () => transcribed('late text'));
		expect(field.value).toBe('');
	});

	it('releases the microphone when the panel closes before it is ready', async () => {
		let ready!: (recorder: Recorder) => void;
		vi.mocked(startRecording).mockImplementationOnce(() => new Promise((r) => (ready = r)));
		const { unmount } = await openPanel(LAYOUT);
		click('Speak');
		unmount();
		const cancel = vi.fn();
		await act(async () => ready({ cancel, stop: vi.fn() }));
		expect(cancel).toHaveBeenCalledOnce();
	});
});

describe('chat tester', () => {
	const input = () => screen.findByLabelText<HTMLInputElement>('Chat message');
	/** Send with Enter; returns the id the reply streams under. */
	const send = async (text: string) => {
		const before = vi.mocked(llmStream).mock.calls.length;
		const field = await input();
		change(field, text);
		fireEvent.keyDown(field, { key: 'Enter' });
		await waitFor(() => expect(llmStream).toHaveBeenCalledTimes(before + 1));
		return vi.mocked(llmStream).mock.lastCall![0];
	};

	it('is there only for a saved provider', async () => {
		vi.mocked(llmConfigStatus).mockResolvedValue(configuredStatus({}, false));
		await openPanel(CHAT);
		expect(await screen.findByText(/Save a provider first/)).toBeTruthy();
		expect(screen.queryByLabelText('Chat message')).toBeNull();
	});

	it('streams a reply that can be read aloud, and clears', async () => {
		await openPanel(CHAT);
		const field = await input();
		fireEvent.keyDown(field, { key: 'Enter' }); // nothing typed yet
		change(field, 'hello there');
		fireEvent.keyDown(field, { key: 'a' });
		expect(llmStream).not.toHaveBeenCalled();
		click('Send');
		expect(await screen.findByText('hello there')).toBeTruthy();
		await waitFor(() =>
			expect(llmStream).toHaveBeenCalledWith(
				expect.stringMatching(/^chat-/),
				expect.arrayContaining([expect.objectContaining({ role: 'user', content: 'hello there' })])
			)
		);
		expect(field.value).toBe('');
		const requestId = vi.mocked(llmStream).mock.lastCall![0];
		act(() => {
			handleDelta({ requestId, token: 'a reply', done: false });
			handleDelta({ requestId, token: '', done: true });
		});
		fireEvent.click(await screen.findByRole('button', { name: 'Read aloud' }));
		expect(speakSmart).toHaveBeenCalledWith('a reply');
		click('Clear');
		await waitFor(() => expect(document.querySelector('[data-turn]')).toBeNull());
	});

	it('shows a failed turn, and an empty one as finished', async () => {
		await openPanel(CHAT);
		const failed = await send('go');
		act(() => handleDelta({ requestId: failed, token: '', done: true, error: 'rate limited' }));
		expect(await screen.findByText(/rate limited/)).toBeTruthy();
		const empty = await send('hi');
		act(() => handleDelta({ requestId: empty, token: '', done: true }));
		const rows = document.querySelectorAll('[data-turn]');
		expect(rows).toHaveLength(4);
		expect(rows[3].textContent).toContain('AI');
		expect(rows[3].textContent).not.toContain('…'); // finished, so not the streaming ellipsis
		expect(screen.queryByRole('button', { name: 'Read aloud' })).toBeNull();
	});
});
