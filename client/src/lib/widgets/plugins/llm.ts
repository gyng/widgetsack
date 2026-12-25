// The AI Provider plugin: one LLM provider (Anthropic / OpenAI-compatible / local Ollama) configured
// server-side (widgetsack/src/llm.rs, plugins/llm.json) and used ACROSS THE APP — the settings panel's
// layout assistant + chat tester, and the `assistant` briefing widget. Calling `registerLlmPlugin()`
// (via plugins/index.ts) registers the settings panel + the status source + the Assistant widget.
import { registerPlugin } from '../plugin';
import { settingsPane } from '../settingsPane';
import type { SensorSource } from '../../core/plugin';
import AssistantHost from '../AssistantHost';
import AiChatHost from '../AiChatHost';
import Transcribe from '../meters/Transcribe';
import { llmConfigStatus, onLlmConfigChanged } from './llm-commands';
import { ingestLlmStatus, LLM_STATUS_SENSOR } from './llm-status';
import { setLlmStudioApi } from './llm-studio';
import { asMeter } from '../registry';

// Readiness-only source: one `llm.status` sample at startup (configured/unconfigured from the
// non-secret config command); LlmSettings re-ingests after a save so the dot stays live. Silent
// when the command is unavailable (no backend in tests/dev) — the dot just stays "Not connected".
const llmStatusSource: SensorSource = {
	id: 'ai-provider',
	start: async (hub) => {
		let active = true;
		let revision = 0;
		const refresh = async () => {
			const at = ++revision;
			try {
				const status = await llmConfigStatus();
				if (active && at === revision) ingestLlmStatus(hub, status);
			} catch {
				/* Keep the previous readiness sample during a transient failure. */
			}
		};
		let stop = () => {};
		try {
			stop = await onLlmConfigChanged(() => {
				void refresh();
			});
		} catch {
			/* No event bridge in a plain preview. */
		}
		await refresh();
		return () => {
			active = false;
			revision++;
			stop();
		};
	},
	catalog: () => [LLM_STATUS_SENSOR],
	catalogEntries: () => [{ id: LLM_STATUS_SENSOR, label: 'AI provider status' }]
};

export const registerLlmPlugin = (): void =>
	registerPlugin({
		id: 'ai-provider',
		name: 'AI Provider',
		description:
			'Connect an AI service for AI Chat, scheduled prompts, speech and translation. API keys are stored locally.',
		setup: 'Set up provider',
		settings: settingsPane(() => import('./LlmSettings')),
		sources: [llmStatusSource],
		statusSensor: LLM_STATUS_SENSOR,
		// Studio capability: stash the editor api so the settings panel's layout assistant can read the
		// live monitor + apply model-proposed ops as one undo step (see llm-studio.ts).
		studio: (api) => {
			setLlmStudioApi(api);
			return () => setLlmStudioApi(null);
		},
		widgets: [
			{
				meta: {
					type: 'aichat',
					category: 'AI',
					label: 'AI Chat',
					description:
						'An interactive chat with your configured AI provider. Send messages, stop a reply, or clear the conversation. Chat is shared within each window.',
					binds: 'none',
					interactive: true,
					defaultSize: { w: 360, h: 300 },
					defaultConfig: { label: 'AI Chat' },
					configFields: [
						{
							key: 'label',
							label: 'title',
							kind: 'text',
							group: 'Data',
							help: 'Header displayed above the conversation.'
						}
					]
				},
				component: asMeter(AiChatHost)
			},
			{
				meta: {
					// No bound sensor (binds:'none'): the AssistantHost container generates the text on a
					// schedule and feeds the pure meter. interactive so the refresh control catches clicks in
					// the passive overlay.
					type: 'assistant',
					category: 'AI',
					binds: 'none',
					interactive: true,
					label: 'AI Prompt',
					description:
						'Run a saved prompt with live sensor readings, manually or on an interval or cron schedule. Displays the latest response; use AI Chat for conversations.',
					defaultSize: { w: 280, h: 96 },
					defaultConfig: {
						prompt: 'Summarize my system status in one short, friendly sentence.',
						schedule: '10m',
						sensors: 'auto',
						speak: false,
						label: 'AI Prompt',
						color: ''
					},
					configFields: [
						{
							key: 'prompt',
							group: 'Data',
							label: 'prompt',
							kind: 'text',
							help: 'what to ask the AI (your live sensors are included automatically)'
						},
						{
							key: 'schedule',
							group: 'Behaviour',
							label: 'schedule',
							kind: 'text',
							help: 'Interval: 30s, 5m, 2h (15s minimum). Cron: minute hour day month weekday, e.g. 0 9 * * * for 09:00 local time. Blank or manual disables automatic runs. Runs while the overlay is open; Studio refreshes manually.'
						},
						{
							key: 'sensors',
							group: 'Data',
							label: 'sensors',
							kind: 'text',
							help: 'comma-separated sensor ids to feed the prompt, or "auto"'
						},
						{
							key: 'speak',
							label: 'read aloud',
							kind: 'toggle',
							group: 'Behaviour',
							help: 'speak each update (TTS)'
						},
						{ key: 'label', label: 'label', kind: 'text', group: 'Data', help: 'header text' },
						{
							key: 'color',
							label: 'color',
							kind: 'color',
							group: 'Appearance',
							help: 'text color (blank = theme)'
						}
					]
				},
				component: asMeter(AssistantHost)
			},
			{
				meta: {
					// Push-to-talk speech-to-text, optionally translated. Self-sourcing + interactive (the
					// mic must catch clicks in the passive overlay).
					type: 'transcribe',
					category: 'Extras',
					binds: 'none',
					interactive: true,
					label: 'Transcribe / Translate',
					description:
						'Select the microphone to record speech. Select it again to stop and transcribe. Configure an OpenAI-compatible AI Provider. Translation and speech playback are optional.',
					defaultSize: { w: 320, h: 120 },
					defaultConfig: {
						mode: 'transcribe',
						targetLang: 'English',
						sourceLang: 'auto',
						model: '',
						audioSource: '',
						speak: false,
						label: '',
						color: ''
					},
					configFields: [
						{
							key: 'mode',
							group: 'Data',
							label: 'mode',
							kind: 'select',
							options: ['transcribe', 'translate'],
							help: 'transcribe speech, or transcribe then translate. Click the mic to talk (push-to-talk — never always-listening).'
						},
						{
							key: 'targetLang',
							group: 'Data',
							label: 'translate to',
							kind: 'text',
							help: 'target language for translate mode (e.g. English, Spanish, 日本語)'
						},
						{
							key: 'sourceLang',
							group: 'Data',
							label: 'spoken language',
							kind: 'text',
							help: 'a hint for accuracy, or "auto" to detect (e.g. auto, en, ja, es)'
						},
						{
							key: 'audioSource',
							group: 'Data',
							label: 'microphone',
							kind: 'select',
							options: [],
							catalog: 'microphones',
							help: 'which microphone to record from (blank = system default)'
						},
						{
							key: 'model',
							group: 'Data',
							label: 'transcription model',
							kind: 'text',
							help: 'blank = provider default (whisper-1); e.g. gpt-4o-transcribe, gpt-4o-mini-transcribe'
						},
						{
							key: 'speak',
							label: 'read aloud',
							kind: 'toggle',
							group: 'Behaviour',
							help: 'speak the result (TTS)'
						},
						{ key: 'label', label: 'label', kind: 'text', group: 'Data', help: 'header text' },
						{
							key: 'color',
							label: 'color',
							kind: 'color',
							group: 'Appearance',
							help: 'text color (blank = theme)'
						}
					]
				},
				component: asMeter(Transcribe)
			}
		]
	});
