// The three ways to arrange a monitor. Free: widgets go anywhere. Grid: they keep to cells. Flow: they line
// up in rows and columns. Whoever makes an edit, `keepInMode` settles it. Pure.
import { boundsOf } from './align';
import {
	cellsOf,
	closestFree,
	fitAll,
	moveInCells,
	rectOf,
	sameRect,
	spanOf,
	usualGrid,
	type Cells,
	type Move
} from './cells';
import type { Rect } from './layout';
import { findNode, flowLeaves, insertChild } from './layoutEdit';
import {
	container,
	group,
	isContainer,
	isGroup,
	isLeaf,
	leaf,
	type Container,
	type Justify,
	type LayoutMode,
	type LayoutNode,
	type Leaf,
	type Library,
	type MonitorLayout
} from './layoutTree';
import { intrinsicSize, resolveGroup } from './solve';

/** A zone is a place for application windows, behind the widgets. It stays where it was put in every mode,
 * and takes no room from them. */
export const isZone = (node: LayoutNode): boolean =>
	isLeaf(node) && !isGroup(node.unit) && node.unit.type === 'zone';
const loose = ({ floating }: MonitorLayout): Leaf[] => floating.filter((node) => !isZone(node));

const FLOW_GAP = 24;
const clamp = (n: number, low: number, high: number) => Math.min(Math.max(n, low), high);

/** What a stage measures, to know which cells the rows and columns under the widgets take. */
export type Measured = { area: Rect; boxes: ReadonlyMap<string, Rect>; library?: Library };

/** The box of a floating widget. A group keeps its place, and its own size if it has one, in `config`. */
export function floatingBox(node: Leaf, library?: Library): Rect {
	if (!isGroup(node.unit)) return node.unit.rect;
	const { x, y, w, h } = (node.unit.config ?? {}) as Partial<Rect>;
	const { size } = resolveGroup(node.unit, library);
	return { x: x ?? 0, y: y ?? 0, w: w ?? size.w, h: h ?? size.h };
}
export const placed = (node: Leaf, box: Rect): Leaf => ({
	...node,
	unit: isGroup(node.unit)
		? { ...node.unit, config: { ...node.unit.config, ...box } }
		: { ...node.unit, rect: box }
});

export const flowRects = (monitor: MonitorLayout, boxes: ReadonlyMap<string, Rect>): Rect[] =>
	flowLeaves(monitor.root).flatMap(({ id }) => boxes.get(id) ?? []);

export const movesOf = (monitor: MonitorLayout, library?: Library): Move[] =>
	loose(monitor).map((node) => ({ id: node.id, rect: floatingBox(node, library) }));

export function withMoves(monitor: MonitorLayout, moves: readonly Move[]): MonitorLayout {
	const to = new Map(moves.map(({ id, rect }) => [id, rect]));
	return {
		...monitor,
		floating: monitor.floating.map((node) => {
			const rect = to.get(node.id);
			return rect ? placed(node, rect) : node;
		})
	};
}

const same = (a: Rect | undefined, b: Rect) => !!a && sameRect(a, b);

/** A monitor saved before there were modes is free. One with nothing on it yet starts as a grid. */
export const modeOf = ({ mode, root, floating }: MonitorLayout): LayoutMode =>
	mode ?? (floating.length || root.children.length ? 'free' : 'grid');

/** The cells of a monitor in grid mode, or null in the others. */
export const cellsFor = (monitor: MonitorLayout, area: Rect): Cells | null =>
	modeOf(monitor) === 'grid' ? cellsOf(monitor.grid ?? usualGrid(area), area) : null;

/** What is in rows and columns, put exactly where it is on screen. Something shown on a condition keeps it,
 * as a group. */
function lift(monitor: MonitorLayout, { boxes, library }: Measured): MonitorLayout {
	const lifted: Leaf[] = [];
	const walk = (node: LayoutNode) => {
		const on = boxes.get(node.id);
		// What is measured on a zoomed canvas is a hair off.
		const box = on && {
			x: Math.round(on.x),
			y: Math.round(on.y),
			w: Math.round(on.w),
			h: Math.round(on.h)
		};
		if (isContainer(node) && !node.condition) node.children.forEach(walk);
		else if (isContainer(node)) {
			const { w, h } = box ?? intrinsicSize(node, library);
			const id = unusedId(monitor, `${node.id}-group`);
			lifted.push(
				placed(leaf(group(id, { w, h }, node)), { x: box?.x ?? 0, y: box?.y ?? 0, w, h })
			);
		} else {
			const bare = leaf(node.unit);
			lifted.push(box ? placed(bare, box) : bare);
		}
	};
	walk(monitor.root);
	if (!lifted.length) return monitor;
	return {
		...monitor,
		root: { ...monitor.root, children: [] },
		floating: [...monitor.floating, ...lifted]
	};
}

const unusedId = (
	monitor: MonitorLayout,
	wanted: string,
	also: ReadonlySet<string> = new Set()
) => {
	const taken = (id: string) =>
		also.has(id) || !!findNode(monitor.root, id) || monitor.floating.some((node) => node.id === id);
	let id = wanted;
	for (let n = 2; taken(id); n++) id = `${wanted}-${n}`;
	return id;
};

type Item = { node: LayoutNode; rect: Rect };
type Axis = { at: 'x' | 'y'; size: 'w' | 'h' };
const ACROSS: Axis = { at: 'x', size: 'w' };
const DOWN: Axis = { at: 'y', size: 'h' };
/** Widgets this close still count as beside each other. */
const TOUCH = 4;

/** Items in bands along an axis, where a straight line fits between them. */
function bands(items: readonly Item[], { at, size }: Axis): Item[][] {
	const sorted = [...items].sort((a, b) => a.rect[at] - b.rect[at]);
	const found: Item[][] = [];
	let end = -Infinity;
	for (const item of sorted) {
		const start = item.rect[at];
		if (start >= end - TOUCH) found.push([]);
		found.at(-1)!.push(item);
		end = Math.max(end, start + item.rect[size]);
	}
	return found;
}
const around = (items: readonly Item[]): Rect => boundsOf(items.map((item) => item.rect))!;

/** Which end of `inside` the bands are at, or that they are spread over it. */
function justifyOf(rects: readonly Rect[], inside: Rect, { at, size }: Axis): Justify {
	const gaps = rects.slice(1).map((rect, i) => rect[at] - rects[i][at] - rects[i][size]);
	if (Math.max(0, ...gaps) > inside[size] / 4) return 'between';
	const last = rects.at(-1)!;
	const before = rects[0][at] - inside[at];
	const after = inside[at] + inside[size] - last[at] - last[size];
	if (Math.abs(before - after) < inside[size] / 10)
		return before > inside[size] / 5 ? 'center' : 'start';
	return before < after ? 'start' : 'end';
}

/** Free widgets as columns that keep the arrangement as closely as columns can. */
function stack(monitor: MonitorLayout, { area, boxes, library }: Measured): MonitorLayout {
	const { root } = monitor;
	const floating = loose(monitor);
	if (!floating.length) return monitor;
	const used = new Set<string>();
	const box = (kind: 'row' | 'col', items: readonly Item[], children: LayoutNode[], more = {}) => {
		const id = unusedId(monitor, `flow-${kind}`, used);
		used.add(id);
		const axis = kind === 'row' ? ACROSS : DOWN;
		const rects = bands(items, axis).map(around);
		const gaps = rects.slice(1).map((r, i) => r[axis.at] - rects[i][axis.at] - rects[i][axis.size]);
		const gap = gaps.length ? clamp(Math.round(Math.min(...gaps)), 0, FLOW_GAP * 2) : FLOW_GAP;
		return container(id, kind, children, { gap, ...more });
	};
	/** A column of rows of columns, as deep as straight lines divide them. Each part keeps its size. */
	const divide = (items: readonly Item[], axis: Axis): LayoutNode[] =>
		bands(items, axis).map((part) => {
			const basis = Math.round(around(part)[axis.size]);
			if (part.length === 1) return { ...part[0].node, basis };
			const other = axis === DOWN ? ACROSS : DOWN;
			if (bands(part, other).length > 1)
				return box(axis === DOWN ? 'row' : 'col', part, divide(part, other), { basis });
			// Widgets on top of each other: nothing divides them.
			const stacked = [...part].sort((a, b) => a.rect.y - b.rect.y);
			return box(
				'col',
				part,
				stacked.map(({ node, rect }) => ({ ...node, basis: rect.h })),
				{ basis: 'auto', align: 'stretch' }
			);
		});
	const items: Item[] = floating.map((node) => {
		const rect = floatingBox(node, library);
		return { node: leaf(node.unit), rect };
	});
	const mine = flowRects(monitor, boxes);
	if (root.children.length) {
		const { id: _id, bounds: _bounds, pad: _pad, ...rest } = root;
		const id = unusedId(monitor, 'flow-main');
		used.add(id);
		items.push({ node: { ...rest, id }, rect: boundsOf(mine) ?? { ...area, w: 1, h: 1 } });
	}
	const all = around(items);
	const edge = Math.min(
		all.x - area.x,
		all.y - area.y,
		area.x + area.w - all.x - all.w,
		area.y + area.h - all.y - all.h
	);
	const pad = clamp(Math.round(edge), 0, FLOW_GAP * 2);
	const columns = bands(items, ACROSS);
	const cols = columns.map((column) =>
		box('col', column, divide(column, DOWN), {
			justify: justifyOf(bands(column, DOWN).map(around), area, DOWN),
			align: 'stretch',
			basis: Math.round(around(column).w)
		})
	);
	const row = box('row', items, cols, {
		basis: { fr: 1 },
		align: 'stretch',
		justify: justifyOf(columns.map(around), area, ACROSS)
	});
	return {
		...monitor,
		floating: monitor.floating.filter(isZone),
		root: { id: root.id, kind: 'col', align: 'stretch', pad, children: [row] }
	};
}

/** Something new in flow mode goes at the end of the column with the most room. */
function dockLoose(monitor: MonitorLayout, { boxes }: Measured): MonitorLayout {
	const { root, floating } = monitor;
	const top = root.children.length === 1 ? root.children[0] : root;
	const columns = isContainer(top)
		? top.children.filter((node): node is Container => isContainer(node) && node.kind === 'col')
		: [];
	const room = ({ id, children }: Container) =>
		(boxes.get(id)?.h ?? 0) -
		children.reduce((sum, child) => sum + (boxes.get(child.id)?.h ?? 0), 0);
	const target = columns.length ? columns.reduce((a, b) => (room(b) > room(a) ? b : a)) : root;
	return {
		...monitor,
		floating: floating.filter(isZone),
		root: loose(monitor).reduce((into, { unit }) => insertChild(into, target.id, leaf(unit)), root)
	};
}

/** Columns stay columns: one that is empty goes, and a widget dropped between them gets its own. */
function tidyColumns(monitor: MonitorLayout, library?: Library): MonitorLayout {
	const mine = (id: string) => id.startsWith('flow-');
	const prune = (node: Container): Container => {
		const children = node.children
			.map((child) => (isContainer(child) ? prune(child) : child))
			.filter((child) => !isContainer(child) || !mine(child.id) || child.children.length > 0);
		const kept =
			children.length === node.children.length && children.every((c, i) => c === node.children[i]);
		return kept ? node : { ...node, children };
	};
	const root = prune(monitor.root);
	const [row] = root.children;
	if (!row || !isContainer(row) || !mine(row.id) || !row.children.some(isLeaf))
		return root === monitor.root ? monitor : { ...monitor, root };
	const used = new Set<string>();
	const children = row.children.map((node) => {
		if (!isLeaf(node)) return node;
		const id = unusedId({ ...monitor, root }, 'flow-col', used);
		used.add(id);
		const { w, h } = intrinsicSize(node, library);
		return container(id, 'col', [{ ...node, basis: h }], {
			gap: FLOW_GAP,
			align: 'stretch',
			basis: typeof node.basis === 'number' ? node.basis : w
		});
	});
	return {
		...monitor,
		root: { ...root, children: [{ ...row, children }, ...root.children.slice(1)] }
	};
}

/** Keeps what an edit changed to the mode of the monitor, and converts everything when the mode changed. */
export function keepInMode(
	before: MonitorLayout,
	after: MonitorLayout,
	measured: Measured
): MonitorLayout {
	if (
		after.floating === before.floating &&
		after.root === before.root &&
		after.mode === before.mode &&
		after.grid === before.grid
	)
		return after;
	const was = modeOf(before);
	// What is put on a bare monitor makes it a grid.
	const mode = after.mode ?? (before.mode ? modeOf(after) : was);
	const switched = mode !== was;
	if (mode === 'flow') {
		const flow = switched ? stack(after, measured) : after;
		return tidyColumns(loose(flow).length ? dockLoose(flow, measured) : flow, measured.library);
	}
	if (mode === 'free') return switched && after.mode ? lift(after, measured) : after;
	const grid = after.grid ?? usualGrid(measured.area);
	const next = { ...(switched ? lift(after, measured) : after), mode, grid };
	return fitChanged(before, next, measured, switched || before.grid !== after.grid);
}

/** A whole layout from elsewhere, in its own mode. Its cells may not be the ones of this screen. */
export function fitted(monitor: MonitorLayout, on: Omit<Measured, 'boxes'>): MonitorLayout {
	const whole = { ...monitor, mode: modeOf(monitor) };
	return keepInMode({ ...whole, floating: [] }, whole, { ...on, boxes: new Map() });
}

/** Put what an edit added, moved or resized in the closest free cells, or everything. */
function fitChanged(
	before: MonitorLayout,
	after: MonitorLayout,
	{ area, boxes, library }: Measured,
	everything: boolean
): MonitorLayout {
	const cells = cellsFor(after, area)!;
	const fixed = flowRects(after, boxes);
	const all = movesOf(after, library);
	const was = new Map(movesOf(before, library).map(({ id, rect }) => [id, rect]));
	const changed = all.filter(({ id, rect }) => !same(was.get(id), rect));
	// Another set of widgets altogether is fitted like a new grid, from the top left.
	if (everything || (changed.length === all.length && all.length > 1))
		return withMoves(after, fitAll(all, fixed, cells));
	const settled = all.filter((move) => !changed.includes(move));
	for (const { id, rect } of changed) {
		const taken = [...fixed, ...settled.map((move) => move.rect)];
		settled.push({ id, rect: rectOf(closestFree(spanOf(rect, cells), taken, cells), cells) });
	}
	return withMoves(after, settled);
}

/** Move widgets together by whole cells. Null when there is no room for all of them there. */
export function shiftInCells(
	monitor: MonitorLayout,
	ids: readonly string[],
	across: number,
	down: number,
	cells: Cells,
	{ boxes, library }: Omit<Measured, 'area'>
): Move[] | null {
	const all = movesOf(monitor, library);
	const mine = all.filter(({ id }) => ids.includes(id));
	const others = all.filter(({ id }) => !ids.includes(id));
	const zones = monitor.floating
		.filter((node) => isZone(node) && ids.includes(node.id))
		.map((node): Move => {
			const { x, y, w, h } = floatingBox(node);
			const step = { x: across * (cells.w + cells.gap), y: down * (cells.h + cells.gap) };
			return { id: node.id, rect: { x: x + step.x, y: y + step.y, w, h } };
		});
	if (!mine.length) return zones.length ? zones : null;
	const fixed = flowRects(monitor, boxes);
	const moves = mine.map(({ id, rect }) => {
		const span = spanOf(rect, cells);
		return { id, rect: rectOf({ ...span, col: span.col + across, row: span.row + down }, cells) };
	});
	const fits = moves.every(({ rect }) => {
		const back = rectOf(spanOf(rect, cells), cells);
		const taken = [...fixed, ...others.map((other) => other.rect)];
		return (
			same(back, rect) && same(rectOf(closestFree(spanOf(rect, cells), taken, cells), cells), rect)
		);
	});
	if (fits) return [...moves, ...zones];
	// One widget can still swap with a neighbour of its size.
	if (mine.length > 1) return null;
	const { moves: swap, swaps } = moveInCells(mine[0], moves[0].rect, others, fixed, cells);
	return swaps ? swap : null;
}
