// What Studio draws among the widgets: the grid, the usable area, the boxes of rows, columns and grids
// with their empty cells and movable boundaries, and a ghost of what a menu item would make. In the
// layout's coordinates, so it pans and zooms with them.
import { useMemo, type CSSProperties } from 'react';
import type { Rect } from '../core/layout';
import type { MonitorLayout } from '../core/layoutTree';
import {
	collectGridPlaceholders,
	collectSplitters,
	type ContainerBox,
	type Solved,
	type Splitter
} from '../core/solve';
import CellGrid from '../widgets/canvas/CellGrid';
import StageGrid from '../widgets/canvas/StageGrid';
import { buildMenuPreview } from '../widgets/canvas/menuPreview';
import type { EditorOps } from '../widgets/canvas/useEditorModel';
import type { StageEditor } from '../widgets/canvas/useStageEditor';
import { useSplitters } from '../widgets/canvas/useSplitters';
import type { LayoutOp } from '../widgets/ops';

type Props = {
	monitor: MonitorLayout;
	solved: Solved;
	containers: ContainerBox[];
	workArea: Rect;
	zoom: number;
	selectedId: string | null;
	ops: EditorOps;
	editor: Pick<StageEditor, 'hoverId' | 'setHoverId' | 'openMenu' | 'cells' | 'drag'>;
	/** The menu item in focus. */
	preview: LayoutOp | null;
};

const place = ({ x, y, w, h }: Rect): CSSProperties => ({ left: x, top: y, width: w, height: h });
const PREVIEW_CLASS = {
	bar: 'ctx-preview-bar',
	zone: 'ctx-preview-zone',
	cell: 'ctx-preview-cell'
} as const;

/** The area to grab stays about 8px on the screen at any zoom; the line in it stays thin. */
function grabArea({ rect, axis }: Splitter, zoom: number): Rect {
	const { x, y, w, h } = rect;
	if (axis === 'row') return { x: x + w / 2 - w / zoom / 2, y, w: w / zoom, h };
	return { x, y: y + h / 2 - h / zoom / 2, w, h: h / zoom };
}

export default function StudioStageLayer(props: Props) {
	const { monitor, solved, containers, workArea, selectedId, ops, preview } = props;
	const { hoverId, setHoverId, openMenu } = props.editor;
	const { dispatch, commitOp, mutateNoSave } = ops;
	const zoom = props.zoom || 1;
	const cells = useMemo(() => collectGridPlaceholders(monitor, solved), [monitor, solved]);
	const splitters = useMemo(() => collectSplitters(monitor, solved), [monitor, solved]);
	const split = useSplitters({ zoom, commitOp, mutateNoSave });
	const ghosts = useMemo(
		() => (preview ? buildMenuPreview(preview, monitor, solved, cells, workArea) : []),
		[preview, monitor, solved, cells, workArea]
	);
	const select = (id: string) => dispatch({ type: 'select', id });

	return (
		<>
			<StageGrid />
			{props.editor.cells && (
				<CellGrid
					cells={props.editor.cells}
					busy={!!props.editor.drag.hint}
					near={props.editor.drag.near}
				/>
			)}
			<div className="monitor-frame" style={place(workArea)} />
			{containers.map((c) => {
				if (c.id === monitor.root.id) return null;
				const states = [
					c.id === selectedId && 'csel',
					c.id === hoverId && 'chl',
					c.empty && 'cempty'
				];
				return (
					<div
						key={c.id}
						className={['cbound', ...states].filter(Boolean).join(' ')}
						style={place(c.rect)}
					>
						<button
							type="button"
							className="ctag"
							title={`Select ${c.name}`}
							onClick={() => select(c.id)}
							onMouseEnter={() => setHoverId(c.id)}
							onMouseLeave={() => setHoverId(null)}
						>
							{c.name}
						</button>
					</div>
				);
			})}
			{cells.map((cell) => (
				<button
					type="button"
					key={`${cell.gridId}:${cell.index}`}
					className="grid-cell"
					style={place(cell.rect)}
					title="Empty grid cell — click to select the grid; right-click to add a row / column / grid inside"
					onClick={() => select(cell.gridId)}
					onContextMenu={(e) => {
						e.preventDefault();
						e.stopPropagation();
						openMenu(cell.gridId, { x: e.clientX, y: e.clientY }, cell.index);
					}}
				/>
			))}
			{splitters.map((s) => (
				<div
					key={`${s.aId}|${s.bId}`}
					className={`splitter ${s.axis === 'row' ? 'v' : 'h'}`}
					role="separator"
					aria-orientation={s.axis === 'row' ? 'vertical' : 'horizontal'}
					aria-label="Resize panes (arrow keys; Shift for a larger step)"
					tabIndex={0}
					style={place(grabArea(s, zoom))}
					title="Drag to resize (snaps to ¼ ⅓ ½ ⅔ ¾) · double-click to even · arrow keys to nudge"
					onPointerDown={(e) => split.onSplitDown(e, s)}
					onPointerMove={split.onSplitMove}
					onPointerUp={split.onSplitUp}
					onPointerCancel={split.onSplitCancel}
					onLostPointerCapture={split.onSplitCancel}
					onDoubleClick={() => split.onSplitReset(s)}
					onKeyDown={(e) => split.onSplitKey(e, s)}
				/>
			))}
			{/* They let the pointer through, so they never take it from the menu. */}
			{ghosts.map((ghost, i) => (
				<div key={`pv${i}`} className={PREVIEW_CLASS[ghost.kind]} style={place(ghost.rect)} />
			))}
		</>
	);
}
