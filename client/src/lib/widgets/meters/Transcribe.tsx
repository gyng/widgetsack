// Transcribe / Translate widget (binds:'none', interactive): push-to-talk speech-to-text, optionally
// translated and/or spoken, via the AI provider. Self-sourcing meter — the stateful capture lives in
// useTranscribe; the presentation is the pure TranscribeView below, so it stays trivially testable.
import { copyToClipboard } from '../../overlay';
import Icon from '../Icon';
import { LLM_STATUS_SENSOR } from '../plugins/llm-status';
import { useTelemetryHub } from '../telemetryContext';
import { useSensor } from '../useSensor';
import { CopyButton, type OnCopy } from './IconButton';
import SetupLink from './SetupLink';
import { useTranscribe } from './useTranscribe';
import './Transcribe.css';

export type TranscribeViewProps = {
	output?: string;
	source?: string;
	mode?: 'transcribe' | 'translate';
	busy?: boolean;
	error?: string;
	recording?: boolean;
	label?: string;
	color?: string;
	/** No AI provider is set up yet. */
	unconfigured?: boolean;
	onToggle?: () => void;
	onCopy?: OnCopy;
};

/** Pure presentation: the transcript/translation plus the mic toggle. */
export function TranscribeView({
	output = '',
	source = '',
	mode = 'transcribe',
	busy = false,
	error = '',
	recording = false,
	label = '',
	color,
	unconfigured = false,
	onToggle,
	onCopy
}: TranscribeViewProps) {
	const colorCss = color || 'var(--np-fg, rgb(255, 255, 255))';
	const doing = recording ? 'Listening…' : busy ? 'Transcribing…' : '';
	// What was said is never lost: not to a failed translation, nor to the next try going wrong.
	const said = output || source;

	return (
		<div className="transcribe np-transcribe" data-part="root" style={{ color: colorCss }}>
			<div className="transcribe-head">
				{label && (
					<span className="transcribe-label" data-part="label">
						{label}
					</span>
				)}
				{onCopy && said && !doing && (
					<CopyButton className="transcribe-copy" text={said} onCopy={onCopy} />
				)}
				{onToggle && (
					<button
						type="button"
						className={`transcribe-mic${recording ? ' is-recording' : ''}`}
						data-part="mic"
						onClick={onToggle}
						disabled={busy}
						title={recording ? 'Stop and transcribe' : 'Record'}
						aria-label={recording ? 'Stop and transcribe' : 'Record'}
					>
						<Icon name={recording ? 'stop' : 'mic'} />
					</button>
				)}
			</div>
			<span className="transcribe-text" data-part="value">
				{doing ||
					said ||
					(unconfigured ? (
						<SetupLink plugin="ai-provider">Set up an AI provider</SetupLink>
					) : (
						!error && 'Click the mic and speak'
					))}
			</span>
			{error && !doing && (
				<span className="transcribe-problem" data-part="problem" role="status">
					<Icon name="alert" /> {error}
				</span>
			)}
			{/* In translate mode, show the original transcript faintly beneath the translation. */}
			{mode === 'translate' && output && source && !doing && (
				<span className="transcribe-source" data-part="source">
					{source}
				</span>
			)}
		</div>
	);
}

type Props = {
	mode?: 'transcribe' | 'translate';
	targetLang?: string;
	sourceLang?: string;
	model?: string;
	audioSource?: string;
	speak?: boolean;
	label?: string;
	color?: string;
};

export default function Transcribe({
	mode = 'transcribe',
	targetLang = 'English',
	sourceLang = 'auto',
	model = '',
	audioSource = '',
	speak = false,
	label = '',
	color
}: Props) {
	const { source, output, busy, error, recording, toggle } = useTranscribe({
		mode,
		targetLang,
		sourceLang,
		model,
		audioSource,
		speak
	});
	const status = useSensor(useTelemetryHub(), LLM_STATUS_SENSOR).value;
	return (
		<TranscribeView
			output={output}
			source={source}
			mode={mode}
			busy={busy}
			error={error}
			recording={recording}
			label={label}
			color={color}
			unconfigured={status?.kind === 'text' && status.value === 'unconfigured'}
			onToggle={toggle}
			onCopy={copyToClipboard}
		/>
	);
}
