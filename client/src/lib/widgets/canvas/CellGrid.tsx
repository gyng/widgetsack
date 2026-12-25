// The cells of grid mode: faint until something is moved or resized, then brightest around where it goes.
import { memo, useMemo, type CSSProperties } from 'react';
import { rectOf, type Cells } from '../../core/cells';
import type { Rect } from '../../core/layout';

function CellGrid({ cells, busy, near }: { cells: Cells; busy: boolean; near: Rect | null }) {
	const path = useMemo(() => {
		const parts: string[] = [];
		for (let row = 0; row < cells.rows; row++)
			for (let col = 0; col < cells.cols; col++) {
				const { x, y, w, h } = rectOf({ col, row, w: 1, h: 1 }, cells);
				parts.push(`M${x} ${y}h${w}v${h}h${-w}z`);
			}
		return parts.join('');
	}, [cells]);
	const glow = near && {
		'--near-x': `${near.x + near.w / 2}px`,
		'--near-y': `${near.y + near.h / 2}px`,
		'--near': `${Math.max(near.w, near.h) / 2 + cells.w * 2}px`
	};
	return (
		<>
			<svg className="cell-grid" data-busy={busy || undefined} aria-hidden="true">
				<path d={path} vectorEffect="non-scaling-stroke" />
			</svg>
			{glow && (
				<svg className="cell-grid near" style={glow as CSSProperties} aria-hidden="true">
					<path d={path} vectorEffect="non-scaling-stroke" />
				</svg>
			)}
		</>
	);
}

export default memo(CellGrid);
