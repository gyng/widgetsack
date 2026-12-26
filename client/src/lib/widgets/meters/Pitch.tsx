// The note that is playing and how far off it is, like a tuner (presentational, props-only).
import type { CSSProperties } from 'react';
import { noteOf } from '../../core/music';
import './SoundMeters.css';

type Props = { hz?: number | null; a4?: number; showHz?: boolean; color?: string };

/** Within this many cents it counts as in tune. */
const IN_TUNE = 8;

export default function Pitch({ hz = null, a4 = 440, showHz = true, color }: Props) {
	const note = hz === null ? null : noteOf(hz, a4);
	const vars = {
		...(color ? { '--sound-accent': color } : {}),
		'--pitch-at': `${50 + (note?.cents ?? 0)}%`
	} as CSSProperties;
	return (
		<div
			className="pitch np-pitch"
			style={vars}
			data-empty={!note || undefined}
			data-tuned={(note && Math.abs(note.cents) <= IN_TUNE) || undefined}
		>
			<span className="pitch-note">
				{note?.name ?? '—'}
				{note && <sub>{note.octave}</sub>}
			</span>
			<span className="pitch-scale">{note && <span className="pitch-needle" />}</span>
			{showHz && (
				<span className="pitch-hz">
					{note
						? `${hz!.toFixed(1)} Hz · ${note.cents > 0 ? '+' : ''}${note.cents} cents`
						: 'No clear note'}
				</span>
			)}
		</div>
	);
}
