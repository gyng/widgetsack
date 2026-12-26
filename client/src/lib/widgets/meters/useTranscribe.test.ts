import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ChatMessage } from '../../core/llm';
import type { Recorder } from '../../stt';

// Mock every outer-ring dependency the hook touches: the mic recorder (lib/stt), the two LLM Tauri
// command adapters (transcribe + complete), and the TTS adapter. The hook's own branch logic
// (push-to-talk toggle, transcribe→translate→speak flow, the re-entrancy guard, error handling) is
// what we assert. `buildTranslateMessages` is a pure core fn, left REAL so we verify the host calls
// translate with the right shape.
const { startRecording, llmTranscribe, llmComplete, speakOwned, stopSpeech, makeRecorder } =
	vi.hoisted(() => {
		const makeRecorder = (bytes = new Uint8Array([1, 2, 3]), mime = 'audio/webm') => ({
			stop: vi.fn(() => Promise.resolve({ bytes, mime })),
			cancel: vi.fn()
		});
		const stopSpeech = vi.fn();
		return {
			makeRecorder,
			startRecording: vi.fn<(deviceId?: string) => Promise<Recorder>>(),
			llmTranscribe: vi.fn<
				(
					audio: Uint8Array,
					mime: string,
					opts?: { model?: string; language?: string }
				) => Promise<string>
			>(() => Promise.resolve('hello world')),
			llmComplete: vi.fn<
				(
					messages: ChatMessage[],
					opts?: { temperature?: number; maxTokens?: number }
				) => Promise<string>
			>(() => Promise.resolve('hola mundo')),
			stopSpeech,
			speakOwned: vi.fn<(text: string) => () => void>(() => stopSpeech)
		};
	});
vi.mock('../../stt', () => ({ startRecording }));
vi.mock('../plugins/llm-commands', () => ({ llmTranscribe, llmComplete }));
vi.mock('../plugins/llm-tts', () => ({ speakOwned }));

import { useTranscribe, type TranscribeConfig } from './useTranscribe';

const cfg = (over: Partial<TranscribeConfig> = {}): TranscribeConfig => ({
	mode: 'transcribe',
	targetLang: 'Spanish',
	...over
});

beforeEach(() => {
	startRecording.mockResolvedValue(makeRecorder());
	llmTranscribe.mockResolvedValue('hello world');
	llmComplete.mockResolvedValue('hola mundo');
	speakOwned.mockReturnValue(stopSpeech);
	stopSpeech.mockClear();
});
afterEach(() => vi.clearAllMocks());

describe('useTranscribe — push-to-talk recording', () => {
	it('starts the mic on first toggle and flips to recording', async () => {
		const { result } = renderHook(() => useTranscribe(cfg()));
		expect(result.current.recording).toBe(false);

		await act(async () => {
			result.current.toggle();
		});

		expect(startRecording).toHaveBeenCalledOnce();
		expect(result.current.recording).toBe(true);
		expect(result.current.error).toBe('');
	});

	it('passes a blank audioSource through as undefined (system default mic)', async () => {
		const { result } = renderHook(() => useTranscribe(cfg({ audioSource: '' })));
		await act(async () => {
			result.current.toggle();
		});
		expect(startRecording).toHaveBeenCalledWith(undefined);
	});

	it('passes a chosen audioSource through to the recorder', async () => {
		const { result } = renderHook(() => useTranscribe(cfg({ audioSource: 'mic-42' })));
		await act(async () => {
			result.current.toggle();
		});
		expect(startRecording).toHaveBeenCalledWith('mic-42');
	});

	it('surfaces a getUserMedia rejection as an error and stays not-recording', async () => {
		startRecording.mockRejectedValueOnce(new Error('permission denied'));
		const { result } = renderHook(() => useTranscribe(cfg()));

		await act(async () => {
			result.current.toggle();
		});

		expect(result.current.recording).toBe(false);
		expect(result.current.error).toContain('permission denied');
	});

	it('ignores a rapid second toggle while a start is still pending (re-entrancy guard)', async () => {
		let resolveStart!: (r: ReturnType<typeof makeRecorder>) => void;
		startRecording.mockImplementationOnce(
			() => new Promise((res) => (resolveStart = res as typeof resolveStart))
		);
		const { result } = renderHook(() => useTranscribe(cfg()));

		// Two presses before the first startRecording resolves: the second must be dropped.
		act(() => {
			result.current.toggle();
			result.current.toggle();
		});
		await act(async () => {
			resolveStart(makeRecorder());
		});

		expect(startRecording).toHaveBeenCalledOnce();
		expect(result.current.recording).toBe(true);
	});
});

describe('useTranscribe — stop, transcribe, translate, speak', () => {
	it('transcribe mode: stops, transcribes, and shows the trimmed transcript (no translate/speak)', async () => {
		llmTranscribe.mockResolvedValueOnce('  hello world  ');
		const rec = makeRecorder(new Uint8Array([9, 9]), 'audio/ogg');
		startRecording.mockResolvedValueOnce(rec);
		const { result } = renderHook(() => useTranscribe(cfg({ mode: 'transcribe' })));

		await act(async () => {
			result.current.toggle(); // start
		});
		await act(async () => {
			result.current.toggle(); // stop → transcribe
		});

		expect(rec.stop).toHaveBeenCalledOnce();
		expect(llmTranscribe).toHaveBeenCalledWith(new Uint8Array([9, 9]), 'audio/ogg', {
			model: undefined,
			language: undefined
		});
		expect(result.current.source).toBe('hello world');
		expect(result.current.output).toBe('hello world');
		expect(result.current.recording).toBe(false);
		expect(result.current.busy).toBe(false);
		expect(llmComplete).not.toHaveBeenCalled();
		expect(speakOwned).not.toHaveBeenCalled();
	});

	it('forwards the model + sourceLang overrides to the transcription call', async () => {
		const { result } = renderHook(() =>
			useTranscribe(cfg({ model: 'gpt-4o-transcribe', sourceLang: 'de' }))
		);
		await act(async () => {
			result.current.toggle();
		});
		await act(async () => {
			result.current.toggle();
		});
		expect(llmTranscribe).toHaveBeenCalledWith(expect.any(Uint8Array), expect.any(String), {
			model: 'gpt-4o-transcribe',
			language: 'de'
		});
	});

	it('translate mode: transcribes then translates into the target language', async () => {
		llmTranscribe.mockResolvedValueOnce('hello world');
		llmComplete.mockResolvedValueOnce('  hola mundo  ');
		const { result } = renderHook(() =>
			useTranscribe(cfg({ mode: 'translate', targetLang: 'Spanish' }))
		);

		await act(async () => {
			result.current.toggle();
		});
		await act(async () => {
			result.current.toggle();
		});

		expect(result.current.source).toBe('hello world'); // raw transcript kept
		expect(result.current.output).toBe('hola mundo'); // translated + trimmed
		const [messages, opts] = llmComplete.mock.calls[0]!;
		expect(opts).toEqual({ temperature: 0 });
		// buildTranslateMessages (real) → a system translate instruction naming the target + the user text.
		expect(messages[0].role).toBe('system');
		expect(messages[0].content).toContain('Spanish');
		expect(messages[1]).toEqual({ role: 'user', content: 'hello world' });
	});

	it('translate mode with an empty transcript skips the translate call', async () => {
		llmTranscribe.mockResolvedValueOnce('   ');
		const { result } = renderHook(() => useTranscribe(cfg({ mode: 'translate' })));

		await act(async () => {
			result.current.toggle();
		});
		await act(async () => {
			result.current.toggle();
		});

		expect(llmComplete).not.toHaveBeenCalled();
		expect(result.current.source).toBe('');
		expect(result.current.output).toBe('');
	});

	it('speaks the result when speak is enabled', async () => {
		llmTranscribe.mockResolvedValueOnce('hello world');
		const { result } = renderHook(() => useTranscribe(cfg({ speak: true })));

		await act(async () => {
			result.current.toggle();
		});
		await act(async () => {
			result.current.toggle();
		});

		expect(speakOwned).toHaveBeenCalledWith('hello world');
	});

	it('shows no older translation beside what was just said, when translating fails', async () => {
		llmTranscribe.mockResolvedValueOnce('one').mockResolvedValueOnce('two');
		llmComplete.mockResolvedValueOnce('uno').mockRejectedValueOnce('rate limited');
		const { result } = renderHook(() => useTranscribe(cfg({ mode: 'translate' })));
		for (let i = 0; i < 4; i++) await act(async () => result.current.toggle());
		expect(result.current).toMatchObject({ source: 'two', output: '', error: 'rate limited' });
	});

	it('stops speaking before the microphone starts, which would hear it', async () => {
		const { result } = renderHook(() => useTranscribe(cfg({ speak: true })));
		for (let i = 0; i < 2; i++) await act(async () => result.current.toggle());
		expect(stopSpeech).not.toHaveBeenCalled();
		await act(async () => result.current.toggle());
		expect(stopSpeech.mock.invocationCallOrder[0]).toBeLessThan(
			startRecording.mock.invocationCallOrder[1]!
		);
	});

	it('stops its own speech when the widget unmounts', async () => {
		const { result, unmount } = renderHook(() => useTranscribe(cfg({ speak: true })));
		await act(async () => {
			result.current.toggle();
		});
		await act(async () => {
			result.current.toggle();
		});
		expect(stopSpeech).not.toHaveBeenCalled();
		unmount();
		expect(stopSpeech).toHaveBeenCalledOnce();
	});

	it('does not speak when the result is empty even with speak enabled', async () => {
		llmTranscribe.mockResolvedValueOnce('');
		const { result } = renderHook(() => useTranscribe(cfg({ speak: true })));

		await act(async () => {
			result.current.toggle();
		});
		await act(async () => {
			result.current.toggle();
		});

		expect(speakOwned).not.toHaveBeenCalled();
	});

	it('a second stop in the same batch is a no-op once the recorder ref is consumed', async () => {
		const rec = makeRecorder();
		startRecording.mockResolvedValueOnce(rec);
		const { result } = renderHook(() => useTranscribe(cfg()));

		await act(async () => {
			result.current.toggle(); // start
		});
		// Two stop presses in one batch: the memoised `run` still sees recording===true on the second
		// call, but the recorder ref was already nulled by the first → the `if (!rec) return` guard.
		await act(async () => {
			result.current.toggle();
			result.current.toggle();
		});

		expect(rec.stop).toHaveBeenCalledOnce(); // only the first stop actually transcribed
		expect(llmTranscribe).toHaveBeenCalledOnce();
		expect(result.current.recording).toBe(false);
	});

	it('surfaces a transcription rejection as an error and clears busy', async () => {
		llmTranscribe.mockRejectedValueOnce(new Error('whisper 401'));
		const { result } = renderHook(() => useTranscribe(cfg()));

		await act(async () => {
			result.current.toggle();
		});
		await act(async () => {
			result.current.toggle();
		});

		expect(result.current.error).toContain('whisper 401');
		expect(result.current.busy).toBe(false);
		expect(result.current.recording).toBe(false);
	});
});

describe('useTranscribe — lifecycle', () => {
	it('cancels the recorder on unmount while recording (releases the mic)', async () => {
		const rec = makeRecorder();
		startRecording.mockResolvedValueOnce(rec);
		const { result, unmount } = renderHook(() => useTranscribe(cfg()));

		await act(async () => {
			result.current.toggle();
		});
		unmount();

		expect(rec.cancel).toHaveBeenCalledOnce();
		expect(rec.stop).not.toHaveBeenCalled();
	});

	it('cancels a recorder whose start resolves AFTER unmount (mic not left captured)', async () => {
		let resolveStart!: (r: ReturnType<typeof makeRecorder>) => void;
		startRecording.mockImplementationOnce(
			() => new Promise((res) => (resolveStart = res as typeof resolveStart))
		);
		const { result, unmount } = renderHook(() => useTranscribe(cfg()));
		act(() => {
			result.current.toggle();
		});
		unmount(); // getUserMedia still pending → nothing to cancel yet
		const rec = makeRecorder();
		await act(async () => {
			resolveStart(rec);
		});
		expect(rec.cancel).toHaveBeenCalledOnce();
		expect(rec.stop).not.toHaveBeenCalled();
	});

	it('swallows a getUserMedia rejection that lands after unmount', async () => {
		let rejectStart!: (e: unknown) => void;
		startRecording.mockImplementationOnce(
			() => new Promise((_, rej) => (rejectStart = rej as typeof rejectStart))
		);
		const { result, unmount } = renderHook(() => useTranscribe(cfg()));
		act(() => {
			result.current.toggle();
		});
		unmount();
		await expect(
			act(async () => {
				rejectStart(new Error('permission denied'));
			})
		).resolves.toBeUndefined();
	});

	it('stops the stop→transcribe→translate→speak chain when it unmounts mid-transcribe', async () => {
		let resolveTranscribe!: (text: string) => void;
		llmTranscribe.mockImplementationOnce(
			() => new Promise((res) => (resolveTranscribe = res as typeof resolveTranscribe))
		);
		const { result, unmount } = renderHook(() =>
			useTranscribe(cfg({ mode: 'translate', speak: true }))
		);
		await act(async () => {
			result.current.toggle(); // start
		});
		await act(async () => {
			result.current.toggle(); // stop → transcribe pending
		});
		unmount();
		await act(async () => {
			resolveTranscribe('hello');
		});
		// Neither the translate step nor TTS runs for a widget that no longer exists.
		expect(llmComplete).not.toHaveBeenCalled();
		expect(speakOwned).not.toHaveBeenCalled();
	});

	it('does not speak a translation that lands after unmount', async () => {
		let resolveComplete!: (text: string) => void;
		llmComplete.mockImplementationOnce(
			() => new Promise((res) => (resolveComplete = res as typeof resolveComplete))
		);
		const { result, unmount } = renderHook(() =>
			useTranscribe(cfg({ mode: 'translate', speak: true }))
		);
		await act(async () => {
			result.current.toggle();
		});
		await act(async () => {
			result.current.toggle(); // stop → transcribe resolves → translate pending
		});
		expect(llmComplete).toHaveBeenCalledOnce();
		unmount();
		await act(async () => {
			resolveComplete('hola');
		});
		expect(speakOwned).not.toHaveBeenCalled();
	});

	it('swallows a transcription failure that lands after unmount', async () => {
		let rejectTranscribe!: (e: unknown) => void;
		llmTranscribe.mockImplementationOnce(
			() => new Promise((_, rej) => (rejectTranscribe = rej as typeof rejectTranscribe))
		);
		const { result, unmount } = renderHook(() => useTranscribe(cfg()));
		await act(async () => {
			result.current.toggle();
		});
		await act(async () => {
			result.current.toggle();
		});
		unmount();
		await expect(
			act(async () => {
				rejectTranscribe(new Error('late 500'));
			})
		).resolves.toBeUndefined();
	});

	it('uses the LATEST config at stop time (cfgRef freshness across a re-render)', async () => {
		llmTranscribe.mockResolvedValueOnce('hello world');
		llmComplete.mockResolvedValueOnce('bonjour le monde');
		const { result, rerender } = renderHook((c: TranscribeConfig) => useTranscribe(c), {
			initialProps: cfg({ mode: 'transcribe', targetLang: 'Spanish' })
		});

		await act(async () => {
			result.current.toggle(); // start under the transcribe config
		});
		// Config changes to translate→French between start and stop.
		rerender(cfg({ mode: 'translate', targetLang: 'French' }));
		await act(async () => {
			result.current.toggle(); // stop → should honor the NEW config
		});

		expect(llmComplete).toHaveBeenCalledOnce();
		expect(llmComplete.mock.calls[0]![0][0].content).toContain('French');
		expect(result.current.output).toBe('bonjour le monde');
	});
});
