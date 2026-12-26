// Where a drag lands. One plan drives the preview, the words beside the pointer and the drop itself, so
// what is shown is always what happens. Pure: no React, no DOM.
import type { Rect } from './layout';
import { contains, dropTarget, findNode, findParent, flowLeaves, type Drop } from './layoutEdit';
import { type Container, type MonitorLayout } from './layoutTree';
import { nodeName } from './nodeName';
import { gridCellRects } from './solve';

export type DragKeys = {
	/** Alt, or a right-button drag: place it freely, never into a row, column or grid. */
	free?: boolean;
	/** Shift: share an occupied grid cell and not push its widget along. */
	share?: boolean;
	/** How far something already in the layout has been dragged. */
	dx?: number;
	dy?: number;
};

export type DropPlan = {
	/** The slot it lands in, or null to float. */
	drop: Drop | null;
	/** It is over its own slot, so letting go changes nothing. */
	stays: boolean;
	/** A line between two neighbours, or the area it fills. At most one is set. */
	line: Rect | null;
	area: Rect | null;
	/** "In row, left of GPU". Null while it floats. */
	label: string | null;
	/** The keys that would change this drop. */
	keys: ('free' | 'share')[];
};

const FLOATS: DropPlan = {
	drop: null,
	stays: false,
	line: null,
	area: null,
	label: null,
	keys: []
};
const LINE = 2;
// Whole sentences, because other languages order the words differently.
const IN = {
	col: ['In column, above {0}', 'In column, below {0}'],
	row: ['In row, left of {0}', 'In row, right of {0}'],
	grid: ['In grid, before {0}', 'In grid, after {0}']
};
const IN_CELL = {
	col: ['In cell, above {0}', 'In cell, below {0}'],
	row: ['In cell, left of {0}', 'In cell, right of {0}'],
	grid: ['In cell, before {0}', 'In cell, after {0}']
};
const INTO = { row: 'Into this row', col: 'Into this column', grid: 'Into this grid' };
const INTO_CELL = 'Into this cell';
const BESIDE = {
	left: 'Side by side, left of {0}',
	right: 'Side by side, right of {0}',
	above: 'Stacked, above {0}',
	below: 'Stacked, below {0}'
};
const named = (sentence: string, node: Parameters<typeof nodeName>[0]): string =>
	sentence.replace('{0}', () => nodeName(node));

function mark(
	parent: Container,
	index: number,
	solved: ReadonlyMap<string, Rect>,
	dragging: string
): Pick<DropPlan, 'line' | 'area'> {
	// The solver gives every container a box.
	const box = solved.get(parent.id)!;
	const siblings = parent.children.filter((child) => child.id !== dragging);
	const before = solved.get(siblings[index - 1]?.id);
	const next = solved.get(siblings[index]?.id);
	if (parent.kind === 'grid') {
		if (next) return { line: { x: next.x - LINE / 2, y: next.y, w: LINE, h: next.h }, area: null };
		return { line: null, area: gridCellRects(parent, box)[index] ?? box };
	}
	const near = next ?? before;
	if (!near) return { line: null, area: box };
	if (parent.kind === 'col') {
		const at =
			before && next ? (before.y + before.h + next.y) / 2 : next ? next.y : near.y + near.h;
		return { line: { x: box.x, y: at - LINE / 2, w: box.w, h: LINE }, area: null };
	}
	const at = before && next ? (before.x + before.w + next.x) / 2 : next ? next.x : near.x + near.w;
	return { line: { x: at - LINE / 2, y: box.y, w: LINE, h: box.h }, area: null };
}

/** The point on the closest widget in the layout, for a drop on a bare spot. Null when there is none. */
export function closestSlot(
	root: Container,
	solved: Map<string, Rect>,
	point: { x: number; y: number },
	dragging: string
): { x: number; y: number } | null {
	let best: { x: number; y: number } | null = null;
	let least = Infinity;
	for (const { id } of flowLeaves(root)) {
		const r = solved.get(id);
		if (!r || id === dragging) continue;
		const x = Math.min(Math.max(point.x, r.x), r.x + r.w - 1);
		const y = Math.min(Math.max(point.y, r.y), r.y + r.h - 1);
		const far = Math.hypot(point.x - x, point.y - y);
		if (far >= least) continue;
		best = { x, y };
		least = far;
	}
	return best;
}

/** `dragging` is the moved node's id, or any unused id for something new from the catalog. */
export function planDrop(
	mon: MonitorLayout,
	solved: Map<string, Rect>,
	point: { x: number; y: number },
	dragging: string,
	{ free = false, share = false, dx, dy }: DragKeys = {}
): DropPlan {
	if (free) return FLOATS;
	const moved = dx === undefined || dy === undefined ? undefined : { dx, dy };
	const drop = dropTarget(mon.root, solved, point, dragging, share, moved);
	const own = solved.get(dragging);
	const from = findParent(mon.root, dragging);
	const stays: DropPlan = {
		...FLOATS,
		stays: true,
		area: own ?? null,
		label: 'Stays here',
		keys: ['free']
	};
	// In the main column nothing lies under a widget but itself. A nudge must not float it.
	if (!drop) return from && contains(own, point) ? stays : FLOATS;
	const parent = findNode(mon.root, drop.parentId) as Container;
	const cell = findParent(mon.root, parent.id)?.kind === 'grid';

	if (drop.merge) {
		const host = findNode(mon.root, drop.merge)!;
		return {
			drop,
			stays: false,
			line: null,
			area: solved.get(drop.merge)!,
			label: `Share a cell with ${nodeName(host)}`,
			keys: ['free']
		};
	}
	if (drop.into) {
		return {
			drop,
			stays: false,
			line: null,
			area: solved.get(parent.id)!,
			label: INTO_CELL,
			keys: ['free']
		};
	}

	// Shift helps only over a cell that holds one bare widget.
	const canShare = !share && !!dropTarget(mon.root, solved, point, dragging, true)?.merge;
	const keys: DropPlan['keys'] = canShare ? ['free', 'share'] : ['free'];
	if (drop.beside) {
		const { id, side } = drop.beside;
		const r = solved.get(id)!;
		const across = side === 'left' || side === 'right';
		const line = across
			? { x: (side === 'left' ? r.x : r.x + r.w) - LINE / 2, y: r.y, w: LINE, h: r.h }
			: { x: r.x, y: (side === 'above' ? r.y : r.y + r.h) - LINE / 2, w: r.w, h: LINE };
		const label = named(BESIDE[side], findNode(mon.root, id)!);
		return { drop, stays: false, line, area: null, label, keys };
	}

	if (from?.id === parent.id && from.children.findIndex((c) => c.id === dragging) === drop.index)
		return stays;
	const siblings = parent.children.filter((child) => child.id !== dragging);
	const next = siblings[drop.index];
	const last = siblings[drop.index - 1];
	const [before, after] = (cell ? IN_CELL : IN)[parent.kind];
	const label = next
		? named(before, next)
		: last
			? named(after, last)
			: cell
				? INTO_CELL
				: INTO[parent.kind];
	return {
		drop,
		stays: false,
		...mark(parent, drop.index, solved, dragging),
		label,
		keys
	};
}
