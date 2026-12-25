// Grid mode: a monitor whose floating widgets sit in cells and span whole ones. The grid only decides
// where a widget may be; what is saved is still its real position, so nothing else has to know. Pure.
import type { ResizeHandle } from './geometry';
import type { Rect } from './layout';
import type { GridSpec } from './layoutTree';

/** The grid on a stage: where it starts and how large a cell is, in px. */
export type Cells = {
	cols: number;
	rows: number;
	gap: number;
	x: number;
	y: number;
	w: number;
	h: number;
};
/** Whole cells, counted from 0. */
export type Span = { col: number; row: number; w: number; h: number };
export type Move = { id: string; rect: Rect };

export const MAX_COLS = 48;
export const MAX_CELL_GAP = 100;
export const CELL_GAP = 24;
/** About the size of a small widget. */
const CELL = 160;
const SMALLEST = 8;

const clamp = (n: number, low: number, high: number) =>
	Math.min(Math.max(n, low), Math.max(low, high));
const whole = (value: unknown, low: number, high: number): number | null =>
	typeof value === 'number' && Number.isFinite(value) ? clamp(Math.round(value), low, high) : null;

export function parseGridSpec(value: unknown): GridSpec | undefined {
	if (typeof value !== 'object' || value === null) return undefined;
	const { cols, gap } = value as Record<string, unknown>;
	const count = whole(cols, 1, MAX_COLS);
	return count === null ? undefined : { cols: count, gap: whole(gap, 0, MAX_CELL_GAP) ?? CELL_GAP };
}

export const usualGrid = (area: Rect): GridSpec => ({
	cols: clamp(Math.round(area.w / CELL), 1, MAX_COLS),
	gap: CELL_GAP
});

/** Cells fill the area: as many rows as keep them close to square, and the gap around the outside too. */
export function cellsOf(spec: GridSpec, area: Rect): Cells {
	const gap = clamp(spec.gap, 0, Math.min(area.w, area.h) / 8);
	const fit = (size: number, count: number) =>
		clamp(count, 1, Math.floor((size - gap) / (SMALLEST + gap)));
	const cols = fit(area.w, spec.cols);
	const w = (area.w - gap * (cols + 1)) / cols;
	const rows = fit(area.h, Math.round((area.h - gap) / (w + gap)));
	const h = (area.h - gap * (rows + 1)) / rows;
	return { cols, rows, gap, x: area.x + gap, y: area.y + gap, w, h };
}

export function rectOf({ col, row, w, h }: Span, cells: Cells): Rect {
	const x = (n: number) => cells.x + n * (cells.w + cells.gap);
	const y = (n: number) => cells.y + n * (cells.h + cells.gap);
	const [left, top] = [Math.round(x(col)), Math.round(y(row))];
	return {
		x: left,
		y: top,
		w: Math.round(x(col + w) - cells.gap) - left,
		h: Math.round(y(row + h) - cells.gap) - top
	};
}

// A widget a little larger than its cells is shrunk rather than given another one.
const SPARE = 0.1;

/** The closest span that is on the grid. */
export const insideCells = (span: Span, cells: Cells): Span => {
	const w = clamp(span.w, 1, cells.cols);
	const h = clamp(span.h, 1, cells.rows);
	return { w, h, col: clamp(span.col, 0, cells.cols - w), row: clamp(span.row, 0, cells.rows - h) };
};

/** The cells closest to a rect, enough of them to hold it. */
export function spanOf(rect: Rect, cells: Cells): Span {
	const [across, down] = [cells.w + cells.gap, cells.h + cells.gap];
	return insideCells(
		{
			col: Math.round((rect.x - cells.x) / across),
			row: Math.round((rect.y - cells.y) / down),
			w: Math.ceil((rect.w + cells.gap) / across - SPARE),
			h: Math.ceil((rect.h + cells.gap) / down - SPARE)
		},
		cells
	);
}

export const sameRect = (a: Rect, b: Rect): boolean =>
	a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const overlap = (a: Rect, b: Rect): boolean =>
	a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The free cells closest to `span`, if there is room for it anywhere. */
function freeNear(span: Span, taken: readonly Rect[], cells: Cells): Span | null {
	const wanted = insideCells(span, cells);
	let best: Span | null = null;
	let least = Infinity;
	for (let row = 0; row <= cells.rows - wanted.h; row++)
		for (let col = 0; col <= cells.cols - wanted.w; col++) {
			const far = Math.hypot(col - wanted.col, row - wanted.row);
			if (far >= least) continue;
			const rect = rectOf({ ...wanted, col, row }, cells);
			if (taken.some((other) => overlap(rect, other))) continue;
			best = { ...wanted, col, row };
			least = far;
		}
	return best;
}
/** The same, or `span` itself when there is no room. */
export const closestFree = (span: Span, taken: readonly Rect[], cells: Cells): Span =>
	freeNear(span, taken, cells) ?? insideCells(span, cells);

/** Where a widget goes when it is let go at `rect`, and what makes way for it: one of the same size takes its
 * old place, others move to the closest free cells. If they can't, it takes the closest free cells itself.
 * `fixed` can't be moved. The widget comes first in `moves`. */
export function moveInCells(
	{ id, rect: from }: Move,
	rect: Rect,
	others: readonly Move[],
	fixed: readonly Rect[],
	cells: Cells
): { moves: Move[]; swaps?: string } {
	const size = spanOf(from, cells);
	const { col, row } = spanOf({ ...rect, w: 1, h: 1 }, cells);
	const wanted = insideCells({ ...size, col, row }, cells);
	const target = rectOf(wanted, cells);
	const me = { id, rect: target };
	const under = others.filter((other) => overlap(target, other.rect));
	const old = rectOf(size, cells);
	const [host] = under;
	if (!fixed.some((r) => overlap(target, r))) {
		if (under.length === 1 && sameRect(host.rect, target) && !sameRect(old, target))
			return { moves: [me, { id: host.id, rect: old }], swaps: host.id };
		const taken = [
			...fixed,
			target,
			...others.filter((other) => !under.includes(other)).map((other) => other.rect)
		];
		const aside: Move[] = [];
		for (const other of under) {
			const free = freeNear(spanOf(other.rect, cells), taken, cells);
			if (!free) break;
			aside.push({ id: other.id, rect: rectOf(free, cells) });
			taken.push(aside.at(-1)!.rect);
		}
		if (aside.length === under.length) return { moves: [me, ...aside] };
	}
	const free = closestFree(wanted, [...others.map((other) => other.rect), ...fixed], cells);
	return { moves: [{ id, rect: rectOf(free, cells) }] };
}

const steps = (from: number, to: number): number[] =>
	Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => from + Math.sign(to - from) * i);

/** Resize by whole cells, as far as the neighbours leave room. */
export function resizeInCells(
	from: Rect,
	rect: Rect,
	handle: ResizeHandle,
	taken: readonly Rect[],
	cells: Cells
): Rect {
	const start = spanOf(from, cells);
	const [across, down] = [cells.w + cells.gap, cells.h + cells.gap];
	const right = start.col + start.w;
	const bottom = start.row + start.h;
	const lefts = handle.includes('w')
		? steps(start.col, clamp(Math.round((rect.x - cells.x) / across), 0, right - 1))
		: [start.col];
	const rights = handle.includes('e')
		? steps(
				right,
				clamp(
					Math.round((rect.x + rect.w + cells.gap - cells.x) / across),
					start.col + 1,
					cells.cols
				)
			)
		: [right];
	const tops = handle.includes('n')
		? steps(start.row, clamp(Math.round((rect.y - cells.y) / down), 0, bottom - 1))
		: [start.row];
	const bottoms = handle.includes('s')
		? steps(
				bottom,
				clamp(Math.round((rect.y + rect.h + cells.gap - cells.y) / down), start.row + 1, cells.rows)
			)
		: [bottom];
	let best = rectOf(start, cells);
	let most = -1;
	lefts.forEach((l, i) =>
		rights.forEach((r, j) =>
			tops.forEach((t, k) =>
				bottoms.forEach((b, n) => {
					// How far towards the pointer it got. Shrinking counts as much as growing.
					if (i + j + k + n <= most) return;
					const next = rectOf({ col: l, row: t, w: r - l, h: b - t }, cells);
					if (taken.some((other) => overlap(next, other))) return;
					best = next;
					most = i + j + k + n;
				})
			)
		)
	);
	return best;
}

/** Put each of `items` in the free cells closest to it, from the top left on. */
export function fitAll(items: readonly Move[], fixed: readonly Rect[], cells: Cells): Move[] {
	const taken = [...fixed];
	return [...items]
		.sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x)
		.map(({ id, rect }) => {
			const next = rectOf(closestFree(spanOf(rect, cells), taken, cells), cells);
			taken.push(next);
			return { id, rect: next };
		});
}
