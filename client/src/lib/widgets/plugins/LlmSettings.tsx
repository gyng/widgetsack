// The AI Provider plugin's settings pane (studio → Plugins → AI Provider). A container (AGENTS.md §6):
// owns the provider-config form and drives the Tauri commands via llm-commands.ts; the api_key is
// write-only (a blank save keeps the saved one). Below the form sit two consumers that prove the
// provider is usable across the app:
//   - the natural-language LAYOUT ASSISTANT (builds a prompt from the widget/sensor catalog + the live
//     tree, asks the model for edit ops, applies them to the editor via the plugin's StudioApi slot,
//     llm-studio.ts), and
//   - a quick streaming CHAT tester (useLlmChat).
import { t } from '../../core/i18n';
import { errorText } from '../../core/errorText';
import { useEffect, useRef, useState } from 'react';
import { useTelemetryHub } from '../telemetryContext';
import {
	PROVIDERS,
	buildLayoutSystemPrompt,
	buildLayoutUserPrompt,
	parseAssistantReply,
	modelInUse,
	providerMeta,
	type ChatMessage
} from '../../core/llm';
import { listMetas } from '../../core/widget';
import { captureLlmStudioTarget, llmStudioReady } from './llm-studio';
import { ingestLlmStatus } from './llm-status';
import { useLlmChat } from '../../llm/useLlmChat';
import { ttsAvailable } from '../../tts';
import { speakSmart } from './llm-tts';
import Select from '../Select';
import {
	controlStart,
	controlStop,
	llmClearKey,
	llmComplete,
	llmConfigStatus,
	llmListModels,
	llmTestConnection,
	llmTranscribe,
	saveLlmConfig,
	setAgentControl as persistAgentControl
} from './llm-commands';
import { sttAvailable } from '../../stt';
import { useRecording } from '../../useRecording';
import type { LlmModel, LlmStatus } from './llm-types';
import { Action, Actions, Field, Input, Note, Switch, TextArea } from '../../studio/kit';
import { SubSection } from '../settingsRows';
import { Feedback, SaveAction, type TestState } from './settingsFeedback';
import { useHold } from '../OpensWhole';
import { useSettingsOperations } from './useSettingsOperations';

// The model-picker's own status, kept SEPARATE from `test` so refresh feedback shows under the
// model field, not with the Save/Test result.
type ModelsState = TestState | { kind: 'loading' };

export default function LlmSettings() {
	const hub = useTelemetryHub();

	// `status` holds EVERY configured provider's non-secret settings, so switching the active provider
	// reloads its saved entry (URL / model / audio) without losing the others — several stay authed.
	const [status, setStatus] = useState<LlmStatus | null>(null);
	const [provider, setProvider] = useState('openai');
	const [baseUrl, setBaseUrl] = useState('');
	const [apiKey, setApiKey] = useState(''); // write-only; blank = keep saved
	const [model, setModel] = useState('');
	const [insecure, setInsecure] = useState(false);
	const [sttModel, setSttModel] = useState('');
	const [ttsModel, setTtsModel] = useState('');
	const [ttsVoice, setTtsVoice] = useState('');
	const [temperature, setTemperature] = useState(0.7); // global
	const [maxTokens, setMaxTokens] = useState(1024); // global
	const [agentControl, setAgentControl] = useState(false); // global
	const {
		saving,
		saved,
		error: saveError,
		invalidate,
		capture,
		save,
		latest
	} = useSettingsOperations();
	const [dirty, setDirty] = useState(false); // form differs from the saved plugins/llm.json
	const [test, setTest] = useState<TestState>({ kind: 'idle' });
	const [models, setModels] = useState<LlmModel[]>([]);
	const [modelsState, setModelsState] = useState<ModelsState>({ kind: 'idle' });

	const meta = providerMeta(provider);
	const needsKey = meta.needsKey;
	const savedKey = !!status?.providers[provider]?.hasKey;
	const hasKey = !needsKey || savedKey;

	// Populate the form from a provider's SAVED entry (or the catalog defaults when it has none yet) —
	// this is what makes the Base URL / model / audio fields follow the provider on switch. The api key
	// is write-only, so it always resets to blank ("leave blank to keep").
	const loadProvider = (id: string, st: LlmStatus | null) => {
		const m = providerMeta(id);
		const p = st?.providers[id];
		const url = p?.baseUrl ?? m.defaultBaseUrl;
		setBaseUrl(url);
		// Default each model field to the provider's first sample (which mirrors the backend
		// default models) instead of blank, so there's always a selected item
		// to start from rather than an empty box.
		setModel(modelInUse(m, url, p?.model, m.sampleModels));
		setInsecure(p?.insecure ?? false);
		setSttModel(modelInUse(m, url, p?.sttModel, m.sampleSttModels));
		setTtsModel(p?.ttsModel || m.sampleTtsModels[0] || '');
		setTtsVoice(p?.ttsVoice || m.sampleVoices[0] || '');
		setApiKey('');
		setModels([]);
		setModelsState({ kind: 'idle' });
	};

	const hold = useHold();
	useEffect(() => {
		let alive = true;
		const current = capture();
		const ready = hold();
		llmConfigStatus()
			.then((s) => {
				if (!alive || !current()) return;
				setStatus(s);
				const active = s.active || 'openai';
				setProvider(active);
				setTemperature(s.temperature);
				setMaxTokens(s.maxTokens);
				setAgentControl(s.agentControl);
				loadProvider(active, s);
			})
			.catch(() => undefined)
			.finally(ready);
		return () => {
			alive = false;
		};
	}, [capture, hold]);

	// Any field edit marks the form dirty (and clears the Saved tick) so an "Unsaved — click Save" cue can
	// nudge the user to persist — the #1 confusion was Test working while Chat/widgets need a saved config.
	const dirtied = () => {
		invalidate();
		setDirty(true);
		setTest({ kind: 'idle' });
		setModelsState({ kind: 'idle' });
	};
	const onPickProvider = (id: string) => {
		setProvider(id);
		loadProvider(id, status);
		dirtied();
	};

	const canSubmit = !saving && (!needsKey || hasKey || apiKey.trim().length > 0);
	// Listing models needs auth, so disable refresh until a key is usable (saved or just typed).
	const canListModels = !needsKey || hasKey || apiKey.trim().length > 0;
	// The Chat tester + assistant call the SAVED active provider (the backend reads plugins/llm.json), so
	// readiness tracks the saved file, NOT the in-progress form — surfacing this kills the "I added a key
	// but chat hangs" trap (Test works unsaved; Chat needs a Save).
	const activeReady = !!status?.configured;
	const activeLabel = status?.active ? providerMeta(status.active).label : undefined;

	// Build the typeahead options for a free-text Select: the live list (when loaded) else the samples.
	const modelOptions = models.length
		? models.map((m) => ({ value: m.id, label: m.label }))
		: meta.sampleModels.map((m) => ({ value: m, label: m }));
	const sampleOptions = (xs: string[]) => xs.map((x) => ({ value: x, label: x }));

	// The Save body: the active provider's entry + the global params. A blank apiKey keeps the saved key.
	const configBody = () => ({
		provider,
		baseUrl: baseUrl.trim(),
		apiKey,
		model: model.trim(),
		insecure,
		temperature,
		maxTokens,
		agentControl,
		sttModel: sttModel.trim(),
		ttsModel: ttsModel.trim(),
		ttsVoice: ttsVoice.trim()
	});

	const onSave = async () => {
		/* v8 ignore next -- the only Save control is disabled for invalid or in-flight submissions. */
		if (!canSubmit) return;
		setTest({ kind: 'idle' });
		setModelsState({ kind: 'idle' });
		await save(
			async () => {
				await saveLlmConfig(configBody());
				const next = await llmConfigStatus();
				ingestLlmStatus(hub, next);
				return next;
			},
			(next) => {
				setApiKey('');
				setStatus(next);
				setDirty(false);
			}
		);
	};
	// Forget the saved key for the provider shown (destructive → confirm). Unsaved form edits stay.
	const onClearKey = async () => {
		if (
			!window.confirm(
				`Remove the saved ${meta.label} API key? AI features that use it stop working until you save a new key.`
			)
		)
			return;
		const id = provider;
		setModelsState({ kind: 'idle' }); // saving drops a list that is still loading
		await save(
			async () => {
				await llmClearKey(id);
				const next = await llmConfigStatus();
				ingestLlmStatus(hub, next);
				return next;
			},
			(next) => {
				setApiKey('');
				setStatus(next);
			}
		);
	};
	// Agent control is INDEPENDENT of the LLM provider key (it actuates media/HA for an external MCP
	// agent, it doesn't call the provider), so the toggle applies + persists directly — NOT gated behind
	// the key-dependent Save button. It persists ONLY the toggle: unsaved provider edits stay unsaved.
	// The flip is optimistic; a failed persist reverts it so the checkbox matches the saved setting.
	const applyAgentControl = async (next: boolean) => {
		if (saving) return;
		const previous = agentControl;
		setAgentControl(next);
		const listing = modelsState.kind === 'loading';
		await save(
			async () => {
				try {
					await persistAgentControl(next);
				} catch (err) {
					setAgentControl(previous);
					throw err;
				}
				await (next ? controlStart() : controlStop());
			},
			() => undefined
		);
		if (listing) void onLoadModels(); // saving dropped the answer
	};
	const onTest = async () => {
		setTest({ kind: 'idle' });
		await latest(
			'test',
			() => llmTestConnection(provider, baseUrl.trim(), apiKey, model.trim(), insecure),
			(r) => setTest({ kind: 'ok', msg: `${r.model} replied: “${r.reply}”` }),
			(err) => setTest({ kind: 'err', msg: errorText(err) })
		);
	};
	// List the provider's models for the CURRENT form (provider/url/key/insecure), so refresh works for
	// a just-switched or not-yet-saved provider. Shows in-flight + result feedback next to the button —
	// the prior version gave none, so an empty list or a buried error read as "nothing happens".
	const onLoadModels = async () => {
		setModelsState({ kind: 'loading' });
		await latest(
			'models',
			() => llmListModels({ provider, baseUrl: baseUrl.trim(), apiKey, insecure }),
			(list) => {
				setModels(list);
				setModelsState(
					list.length
						? { kind: 'ok', msg: `Loaded ${list.length} model${list.length === 1 ? '' : 's'}` }
						: { kind: 'err', msg: `${meta.label} returned no models (type the id manually)` }
				);
			},
			(err) => setModelsState({ kind: 'err', msg: `Could not list models: ${errorText(err)}` })
		);
	};
	// Auto-load the model list when the active provider changes (or its saved key becomes usable), so the
	// dropdown populates without a manual "Refresh models" click. Keyed on `provider`/`hasKey` ONLY — a
	// not-yet-saved key typed char-by-char must not fire a request per keystroke; use Refresh models for that.
	useEffect(() => {
		if (!canListModels) return;
		// Defer the auto-load off the synchronous effect body: onLoadModels sets a `loading` status
		// immediately, and doing that synchronously inside an effect triggers a cascading render the
		// React Compiler flags. A macrotask hop lands the updates after commit (imperceptible); the
		// manual Refresh models button still calls onLoadModels directly from its handler.
		let cancelled = false;
		const id = setTimeout(() => {
			/* v8 ignore else -- cleanup clears the timeout; this protects an already-queued callback. */
			if (!cancelled) void onLoadModels();
		}, 0);
		return () => {
			cancelled = true;
			clearTimeout(id);
		};
		// oxlint-disable-next-line react-hooks/exhaustive-deps
	}, [provider, hasKey]);

	return (
		<>
			<Field label="Provider" help={meta.help}>
				<Select
					value={provider}
					options={PROVIDERS.map((p) => ({
						value: p.id,
						label: p.label,
						hint: !p.needsKey
							? 'no key needed'
							: status?.providers[p.id]?.hasKey
								? 'key saved'
								: undefined
					}))}
					aria-label="Provider"
					onChange={onPickProvider}
				/>
			</Field>
			{needsKey && (
				<Field label="API key">
					<Input
						type="password"
						autoComplete="off"
						placeholder={savedKey ? 'Saved. Leave blank to keep' : undefined}
						value={apiKey}
						onChange={(e) => {
							setApiKey(e.currentTarget.value);
							dirtied();
						}}
					/>
				</Field>
			)}
			<Field label="Model">
				<Select
					allowCustom
					value={model}
					options={modelOptions}
					placeholder={meta.sampleModels[0]}
					aria-label="Model"
					onChange={(v) => {
						setModel(v);
						dirtied();
					}}
				/>
			</Field>
			<div aria-live="polite">
				{modelsState.kind === 'ok' && <Note>{modelsState.msg}</Note>}
				{modelsState.kind === 'err' && <Note>{modelsState.msg}</Note>}
			</div>
			<Field label="Base URL">
				<Input
					autoComplete="off"
					placeholder={meta.defaultBaseUrl}
					value={baseUrl}
					onChange={(e) => {
						setBaseUrl(e.currentTarget.value);
						dirtied();
					}}
				/>
			</Field>

			{meta.supportsAudio && (
				<SubSection title="Speech">
					<Field label="Speech to text">
						<Select
							allowCustom
							value={sttModel}
							options={sampleOptions(meta.sampleSttModels)}
							placeholder="gpt-transcribe"
							aria-label="Speech-to-text model"
							onChange={(v) => {
								setSttModel(v);
								dirtied();
							}}
						/>
					</Field>
					<Field
						label="Text to speech"
						help="OpenAI ends its speech models on January 6, 2027. After that, your computer's own voice reads aloud."
					>
						<Select
							allowCustom
							value={ttsModel}
							options={sampleOptions(meta.sampleTtsModels)}
							placeholder="tts-1"
							aria-label="Text-to-speech model"
							onChange={(v) => {
								setTtsModel(v);
								dirtied();
							}}
						/>
					</Field>
					<Field label="Voice">
						<Select
							allowCustom
							value={ttsVoice}
							options={sampleOptions(meta.sampleVoices)}
							placeholder="alloy"
							aria-label="Text-to-speech voice"
							onChange={(v) => {
								setTtsVoice(v);
								dirtied();
							}}
						/>
					</Field>
				</SubSection>
			)}
			<SubSection title="Advanced" meta={insecure ? 'certificate checks off' : undefined}>
				<Field label="Temperature" help="New Claude and GPT models don't use it.">
					<Input
						type="number"
						min={0}
						max={2}
						step={0.1}
						value={temperature}
						onChange={(e) => {
							setTemperature(Number(e.currentTarget.value));
							dirtied();
						}}
					/>
				</Field>
				<Field label="Max tokens">
					<Input
						type="number"
						min={1}
						max={32000}
						value={maxTokens}
						onChange={(e) => {
							setMaxTokens(Number(e.currentTarget.value) || 1024);
							dirtied();
						}}
					/>
				</Field>
				<Field label="Allow self-signed certificate" help="For a local server you trust.">
					<Switch
						checked={insecure}
						onChange={(e) => {
							setInsecure(e.currentTarget.checked);
							dirtied();
						}}
					/>
				</Field>
				<Field
					label="Allow agent control"
					help="Opens a token-protected port on this computer, so an MCP agent can control media and Home Assistant. Applies at once."
				>
					<Switch
						checked={agentControl}
						onChange={(e) => void applyAgentControl(e.currentTarget.checked)}
					/>
				</Field>
			</SubSection>

			<Actions>
				<SaveAction saving={saving} disabled={!canSubmit} onClick={onSave} />
				<Action
					tone="quiet"
					onClick={onTest}
					disabled={saving}
					title="Checks these settings without saving them"
				>
					Test
				</Action>
				<Action
					tone="quiet"
					onClick={onLoadModels}
					disabled={modelsState.kind === 'loading' || !canListModels}
					aria-busy={modelsState.kind === 'loading'}
					title={canListModels ? "List the provider's models" : 'Enter an API key first'}
				>
					{modelsState.kind === 'loading' ? 'Loading models…' : 'Refresh models'}
				</Action>
				{needsKey && savedKey && (
					<Action tone="quiet" onClick={onClearKey} disabled={saving}>
						Clear saved key
					</Action>
				)}
			</Actions>
			{!saved && dirty && <Note>Unsaved. Widgets use the last saved settings.</Note>}
			<Feedback saved={saved} error={saveError} test={test} />

			<LayoutAssistant sensorIds={() => hub.sensorIds()} />
			<ChatTester ready={activeReady} activeLabel={activeLabel} />
		</>
	);
}

// --- the natural-language layout assistant ---------------------------------------------------

function LayoutAssistant({ sensorIds }: { sensorIds: () => string[] }) {
	const [prompt, setPrompt] = useState('');
	const [msg, setMsg] = useState('');

	const { saving: busy, error: generateError, capture, invalidate, save } = useSettingsOperations();
	const mic = useRecording(async ({ bytes, mime }, current) => {
		const text = (await llmTranscribe(bytes, mime)).trim();
		if (!current()) return;
		invalidate();
		setPrompt((p) => (p ? p + ' ' + text : text).trim());
		setMsg('');
	});
	const recording = mic.recording;
	const onMic = () => mic.toggle();

	const onGenerate = async () => {
		const instruction = prompt.trim();
		if (!instruction) return;
		if (!llmStudioReady()) {
			setMsg('Open the studio canvas first — the assistant edits the live layout.');
			return;
		}
		const target = captureLlmStudioTarget();
		if (!target) {
			setMsg('No layout to edit yet.');
			return;
		}
		mic.clearError();
		setMsg('');
		await save(async () => {
			const current = capture();
			const system = buildLayoutSystemPrompt(listMetas(), sensorIds());
			const user = buildLayoutUserPrompt(instruction, target.monitor);
			const messages: ChatMessage[] = [
				{ role: 'system', content: system },
				{ role: 'user', content: user }
			];
			const reply = await llmComplete(messages, { temperature: 0 });
			if (!current()) return;
			const parsed = parseAssistantReply(reply);
			if (!parsed) {
				setMsg('The model did not return valid layout ops. Try rephrasing.');
				return;
			}
			const res = target.apply(parsed.ops);
			const tail = res.errors.length ? ` (${res.errors.join('; ')})` : '';
			const changes = `${res.applied} change${res.applied === 1 ? '' : 's'}`;
			setMsg(`${parsed.summary || t('Done')} — ${changes}${tail}`);
			if (res.applied) setPrompt('');
		});
	};

	const micStatus = {
		idle: '',
		starting: 'Opening microphone…',
		recording: 'Listening…',
		processing: 'Transcribing…'
	}[mic.phase];
	let feedback = msg;
	if (micStatus) feedback = micStatus;
	if (mic.error) feedback = 'Voice failed: ' + mic.error;
	if (generateError) feedback = 'Failed: ' + generateError;

	return (
		<SubSection title="Change the layout">
			<Field label="Describe a change to the current layout" stack>
				<TextArea
					rows={2}
					placeholder="Add a clock at the top left and a memory bar under it"
					value={prompt}
					onChange={(e) => {
						invalidate();
						setPrompt(e.currentTarget.value);
						setMsg('');
					}}
					onKeyDown={(e) => {
						if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void onGenerate();
					}}
				/>
			</Field>
			<Actions>
				<Action
					onClick={onGenerate}
					disabled={busy || prompt.trim().length === 0}
					title="⌘/Ctrl+Enter. Undo reverts the whole change"
				>
					{busy ? 'Generating…' : 'Generate'}
				</Action>
				{sttAvailable() && (
					<Action tone="quiet" onClick={onMic} disabled={mic.busy} title="Dictate the request">
						{recording ? 'Stop' : 'Speak'}
					</Action>
				)}
			</Actions>
			<div aria-live="polite">{feedback && <Note>{feedback}</Note>}</div>
		</SubSection>
	);
}

// --- a quick streaming chat tester -----------------------------------------------------------

function ChatTester({ ready, activeLabel }: { ready: boolean; activeLabel?: string }) {
	const { chat, send, reset } = useLlmChat();
	const [input, setInput] = useState('');
	const logRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
	}, [chat]);

	const onSend = () => {
		const text = input.trim();
		if (!text) return;
		void send(text);
		setInput('');
	};

	return (
		<SubSection title="Try a chat" meta={`with ${activeLabel}`}>
			{!ready ? (
				// The chat calls the SAVED active provider — make the "you must Save first" requirement
				// explicit instead of letting a send fail with an error turn.
				<Note>Save a provider first.</Note>
			) : (
				<>
					{chat.turns.length > 0 && (
						<div className="st-turns" ref={logRef}>
							{chat.turns.map((t) => (
								<div
									key={t.id}
									className={t.role === 'user' ? 'st-mute' : undefined}
									data-turn={t.role}
								>
									<span className="sr-only">{t.role === 'user' ? 'You: ' : 'AI: '}</span>
									{t.error ? (
										<Note tone="error">{errorText(t.error)}</Note>
									) : (
										t.content || (t.streaming ? '…' : '')
									)}
									{t.role === 'assistant' && t.content && !t.streaming && ttsAvailable() && (
										<div>
											<Action tone="quiet" onClick={() => void speakSmart(t.content)}>
												Read aloud
											</Action>
										</div>
									)}
								</div>
							))}
						</div>
					)}
					<div className="st-with-action">
						<Input
							autoComplete="off"
							aria-label="Chat message"
							placeholder="Ask anything"
							value={input}
							onChange={(e) => setInput(e.currentTarget.value)}
							onKeyDown={(e) => {
								if (e.key === 'Enter') onSend();
							}}
						/>
						<Action onClick={onSend} disabled={!input.trim()}>
							Send
						</Action>
						{chat.turns.length > 0 && (
							<Action tone="quiet" onClick={reset}>
								Clear
							</Action>
						)}
					</div>
				</>
			)}
		</SubSection>
	);
}
