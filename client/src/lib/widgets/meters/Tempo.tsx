// The tempo of what is playing, with a dot that beats along, and its key (presentational, props-only).
import type { CSSProperties } from 'react';
import { keyName } from '../../core/music';
import './SoundMeters.css';

type Props = {
	bpm?: number | null;
	musicKey?: number | null;
	/** Counts the beats: the dot flashes when it changes. */
	beats?: number;
	showKey?: boolean;
	color?: string;
};

export default function Tempo({
	bpm = null,
	musicKey = null,
	beats = 0,
	showKey = true,
	color
}: Props) {
	const vars = color ? ({ '--sound-accent': color } as CSSProperties) : undefined;
	return (
		<div className="tempo np-tempo" style={vars} data-empty={bpm === null || undefined}>
			<span className="tempo-dot" key={beats} data-beating={bpm !== null || undefined} />
			<span className="tempo-bpm">{bpm ?? '—'}</span>
			<span className="tempo-unit">BPM</span>
			{showKey && musicKey !== null && <span className="tempo-key">{keyName(musicKey)}</span>}
		</div>
	);
}
