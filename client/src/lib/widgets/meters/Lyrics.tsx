// Lyrics (presentational): the lines around the one that is sung. Bare DOM; styled via --np-* tokens.
import type { CSSProperties, ReactNode } from 'react';
import type { LyricLine } from '../../core/lyrics';
import './Lyrics.css';

type Props = {
	lines: readonly LyricLine[];
	/** The line sung now; -1 before the first. */
	current: number;
	/** Said instead when there are no lines. */
	notice?: ReactNode;
	/** How many lines are seen. */
	count?: number;
	align?: string;
};

export default function Lyrics({ lines, current, notice, count = 5, align = 'center' }: Props) {
	if (!lines.length)
		return (
			<div className="np-lyrics-notice" data-part="notice">
				{notice}
			</div>
		);
	const shown = Math.max(1, Math.round(count));
	const before = Math.floor((shown - 1) / 2);
	// One more on each side is drawn out of sight, so that lines move in and out instead of appearing.
	const from = current - before - 1;
	return (
		<div
			className="np-lyrics"
			data-part="lines"
			style={{ '--lyrics-count': shown, textAlign: align } as CSSProperties}
		>
			{Array.from({ length: shown + 2 }, (_, i) => from + i).map((index) => {
				const away = Math.abs(index - current);
				return (
					<p
						// The same element all the way up, so that it moves.
						key={index}
						className="np-lyrics-line"
						data-part={away ? 'line' : 'current'}
						style={{ '--lyrics-row': index - from - 1, '--lyrics-away': away } as CSSProperties}
					>
						{lines[index]?.text || (away || index < 0 ? '' : '♪')}
					</p>
				);
			})}
		</div>
	);
}
