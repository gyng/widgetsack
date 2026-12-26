import Icon from '../Icon';
import SetupLink from './SetupLink';
// The AI Briefing meter — pure presentation (AGENTS.md §6): renders the generated text / busy /
// error state it is GIVEN. The generation wiring (sensor-hub snapshot, LLM call, interval/cron
// schedule, TTS) lives in the AssistantHost container (../AssistantHost.tsx + ../useAssistant.ts).
import './Assistant.css';

export type AssistantViewProps = {
	text?: string;
	busy?: boolean;
	error?: string;
	/** No AI provider is set up yet. */
	unconfigured?: boolean;
	label?: string;
	color?: string;
	onRefresh?: () => void;
};

export default function Assistant({
	text = '',
	busy = false,
	error = '',
	unconfigured = false,
	label = '',
	color,
	onRefresh
}: AssistantViewProps) {
	// `||` (not `??`) so a blank config color falls back to the theme variable.
	const colorCss = color || 'var(--np-fg, rgb(255, 255, 255))';
	const waiting = busy ? 'Thinking…' : 'No response yet. Generate now.';
	const problem = unconfigured ? (
		<SetupLink plugin="ai-provider">Set up an AI provider</SetupLink>
	) : (
		error
	);

	return (
		<div className="assistant np-assistant" data-part="root" style={{ color: colorCss }}>
			{label && (
				<span className="assistant-label" data-part="label">
					{label}
				</span>
			)}
			{/* One failed run in between doesn't take the last answer away. */}
			{(text || !problem) && (
				<span className="assistant-text" data-part="value">
					{text || waiting}
				</span>
			)}
			{problem && (
				<span className="assistant-problem" data-part="problem" role="status">
					<Icon name="alert" /> {problem}
				</span>
			)}
			{onRefresh && (
				<button
					type="button"
					className="assistant-refresh"
					data-part="refresh"
					onClick={onRefresh}
					disabled={busy}
					title="Generate now"
					aria-label="Generate now"
				>
					<Icon name="refresh" />
				</button>
			)}
		</div>
	);
}
