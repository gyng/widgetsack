// Grid mode: a plus wherever four cells meet. While something is moved or resized those around
// where it goes glow. When it lands, a ripple runs outward over them.
import { memo, useMemo, useState, type CSSProperties } from 'react';
import type { Cells } from '../../core/cells';
import type { Rect } from '../../core/layout';

/** Half a plus, as a part of the shorter side of a cell. */
const ARM = 0.08;

function CellGrid({ cells, busy, near }: { cells: Cells; busy: boolean; near: Rect | null }) {
	const pluses = useMemo(() => {
		const parts: string[] = [];
		const arm = Math.min(cells.w, cells.h) * ARM;
		// In the middle of the gaps, and as far outside the outer cells.
		for (let row = 0; row <= cells.rows; row++)
			for (let col = 0; col <= cells.cols; col++) {
				const x = cells.x + col * (cells.w + cells.gap) - cells.gap / 2;
				const y = cells.y + row * (cells.h + cells.gap) - cells.gap / 2;
				parts.push(`M${x - arm} ${y}h${arm * 2}M${x} ${y - arm}v${arm * 2}`);
			}
		return parts.join('');
	}, [cells]);
	const around = (rect: Rect) =>
		({
			'--near-x': `${rect.x + rect.w / 2}px`,
			'--near-y': `${rect.y + rect.h / 2}px`,
			'--near': `${Math.max(rect.w, rect.h) / 2 + cells.w * 2}px`,
			'--glow': `${Math.min(cells.w, cells.h) * 0.1}px`
		}) as CSSProperties;
	const [was, setWas] = useState({ busy, near });
	const [landed, setLanded] = useState<{ count: number; rect: Rect } | null>(null);
	if (was.busy !== busy || was.near !== near) {
		setWas({ busy, near });
		if (was.busy && !busy && was.near)
			setLanded({ count: (landed?.count ?? 0) + 1, rect: was.near });
	}
	return (
		<>
			<svg className="cell-grid" data-busy={busy || undefined} aria-hidden="true">
				<path d={pluses} vectorEffect="non-scaling-stroke" />
			</svg>
			{near && (
				<svg className="cell-grid near" style={around(near)} aria-hidden="true">
					<path d={pluses} vectorEffect="non-scaling-stroke" />
				</svg>
			)}
			{landed && !busy && (
				<svg
					key={landed.count}
					className="cell-grid ripple"
					style={around(landed.rect)}
					onAnimationEnd={() => setLanded(null)}
					aria-hidden="true"
				>
					<path d={pluses} vectorEffect="non-scaling-stroke" />
				</svg>
			)}
		</>
	);
}

export default memo(CellGrid);
