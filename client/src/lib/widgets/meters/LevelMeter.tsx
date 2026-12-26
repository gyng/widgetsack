// How loud the left and right channel are (presentational). The host moves the bars by setting
// `--level-0`, `--level-1`, `--peak-0` and `--peak-1` (0..1) on the root.
import type { CSSProperties, Ref } from 'react';
import './SoundMeters.css';

type Props = { ref?: Ref<HTMLDivElement>; vertical?: boolean; showDb?: boolean; color?: string };

const MARKS = [-48, -36, -24, -12, 0];

export default function LevelMeter({ ref, vertical = false, showDb = false, color }: Props) {
	const vars = color ? ({ '--sound-accent': color } as CSSProperties) : undefined;
	return (
		<div
			ref={ref}
			className="levels np-levels"
			role="img"
			aria-label="sound level"
			data-vertical={vertical || undefined}
			style={vars}
		>
			{['L', 'R'].map((side, i) => (
				<span
					key={side}
					className="level-bar"
					style={
						{ '--level': `var(--level-${i}, 0)`, '--peak': `var(--peak-${i}, 0)` } as CSSProperties
					}
				/>
			))}
			{showDb && (
				<span className="level-marks">
					{MARKS.map((db) => (
						<span key={db} style={{ '--at': 1 + db / 60 } as CSSProperties}>
							{db}
						</span>
					))}
				</span>
			)}
		</div>
	);
}
