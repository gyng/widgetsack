// Where a NEW floating widget lands when nothing says where (a palette click, not a drag): the
// first free spot on the stage, so an add is always visible instead of stacking every new widget
// on the same default (24,24) corner under the last one. Pure — the editor model calls it with
// the rects already on the monitor (measured flow + floating) and the stage bounds.
import { usualGap } from './align';
import type { Rect } from './layout';

export type Size = { w: number; h: number };

export type PlacementOptions = {
	/** Editor grid (px): candidate origins snap to it so the widget aligns with everything else. */
	grid?: number;
	/** Inset from the stage edges (px) for the first candidate row/column. */
	margin?: number;
	/** Clearance kept between the new widget and an existing rect (px). */
	gap?: number;
	/** Cascade step (px) when the stage has no free spot at all. */
	cascade?: number;
	/** Take the free spot closest to this rect, instead of the first from the top. */
	near?: Rect;
};

const DEFAULTS: Required<Omit<PlacementOptions, 'near'>> = {
	grid: 8,
	margin: 24,
	gap: 8,
	cascade: 24
};

function overlaps(a: Rect, b: Rect, gap: number): boolean {
	return (
		a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y
	);
}

/**
 * The top-left for a `size` box that fits inside `bounds` without overlapping any of `existing`
 * (keeping `gap` clearance), scanning top-to-bottom then left-to-right over the "corner" candidates
 * (the margin origin, and the right/bottom edge of every existing rect). Snapped to the grid.
 * When nothing fits — the stage is full, or the box is bigger than the stage — falls back to a
 * cascade from the margin origin (+`cascade` px per existing widget, wrapping so it stays on
 * the stage), so repeated adds still fan out instead of piling exactly on top of each other.
 */
export function firstFreeSpot(
	existing: Rect[],
	size: Size,
	bounds: Rect,
	opts: PlacementOptions = {}
): { x: number; y: number } {
	const { grid, margin, gap, cascade, near } = { ...DEFAULTS, ...opts };
	// Snap UP so a candidate never lands short of the edge it was derived from (a rect's right edge
	// + gap, or the stage margin) — rounding down would re-overlap by up to half a grid step.
	const snap = (n: number) => Math.ceil(n / grid) * grid;
	const x0 = bounds.x + margin;
	const y0 = bounds.y + margin;
	const xMax = bounds.x + bounds.w - margin - size.w;
	const yMax = bounds.y + bounds.h - margin - size.h;
	if (xMax >= x0 && yMax >= y0) {
		const xs = new Set<number>([snap(x0)]);
		const ys = new Set<number>([snap(y0)]);
		if (near) {
			xs.add(Math.round(Math.min(Math.max(near.x, x0), xMax)));
			ys.add(Math.round(Math.min(Math.max(near.y, y0), yMax)));
		}
		for (const r of existing) {
			xs.add(snap(r.x + r.w + gap));
			xs.add(snap(r.x));
			ys.add(snap(r.y + r.h + gap));
			ys.add(snap(r.y));
			if (near) {
				xs.add(Math.floor((r.x - gap - size.w) / grid) * grid);
				ys.add(Math.floor((r.y - gap - size.h) / grid) * grid);
			}
		}
		const xList = [...xs].filter((x) => x >= x0 && x <= xMax).sort((a, b) => a - b);
		const yList = [...ys].filter((y) => y >= y0 && y <= yMax).sort((a, b) => a - b);
		let best: { x: number; y: number; far: number } | null = null;
		for (const y of yList) {
			for (const x of xList) {
				const cand = { x, y, w: size.w, h: size.h };
				if (existing.some((r) => overlaps(cand, r, gap))) continue;
				if (!near) return { x, y };
				// Straight below or beside is closer than a corner. The last of a tie wins: below, or right.
				const [dx, dy] = [Math.abs(x - near.x), Math.abs(y - near.y)];
				const far = dx + dy + (dx && dy ? near.w + near.h : 0);
				if (!best || far <= best.far) best = { x, y, far };
			}
		}
		if (best) return { x: best.x, y: best.y };
	}
	// Cascade fallback: fan out from the margin origin, one step per widget already there, wrapping
	// before the box would leave the stage (or every step when the box can't fit at all).
	const stepsX = Math.max(1, Math.floor((xMax - x0) / cascade) + 1);
	const stepsY = Math.max(1, Math.floor((yMax - y0) / cascade) + 1);
	const n = existing.length % Math.max(1, Math.min(stepsX, stepsY));
	return { x: snap(x0 + n * cascade), y: snap(y0 + n * cascade) };
}

/** How the widgets on a stage are spaced: the gap most of them keep, and how far in they start. */
export function usualSpacing(existing: Rect[], bounds: Rect): { gap: number; margin: number } {
	const gap = Math.max(DEFAULTS.gap, usualGap(existing));
	const inset = Math.min(
		...existing.flatMap((r) => [
			r.x - bounds.x,
			r.y - bounds.y,
			bounds.x + bounds.w - r.x - r.w,
			bounds.y + bounds.h - r.y - r.h
		])
	);
	const margin = inset >= DEFAULTS.grid && inset <= 96 ? inset : DEFAULTS.margin;
	return { gap, margin };
}

export const CORNERS = [
	'top left',
	'top',
	'top right',
	'left',
	'center',
	'right',
	'bottom left',
	'bottom',
	'bottom right'
] as const;
export type Corner = (typeof CORNERS)[number];

/** A box of this size at one edge, corner or the middle, `margin` in. */
export function atCorner(corner: Corner, size: Size, bounds: Rect, margin: number): Rect {
	const place = (from: number, room: number, own: number, low: boolean, high: boolean) =>
		Math.round(low ? from + margin : high ? from + room - margin - own : from + (room - own) / 2);
	return {
		x: place(bounds.x, bounds.w, size.w, corner.includes('left'), corner.includes('right')),
		y: place(bounds.y, bounds.h, size.h, corner.startsWith('top'), corner.startsWith('bottom')),
		...size
	};
}

export type Side = 'above' | 'below' | 'left' | 'right';
/** A box beside another one, lined up with its top or left edge. */
export function besideRect({ x, y, w, h }: Rect, side: Side, size: Size, gap: number): Rect {
	if (side === 'above') return { x, y: y - gap - size.h, ...size };
	if (side === 'below') return { x, y: y + h + gap, ...size };
	return { x: side === 'left' ? x - gap - size.w : x + w + gap, y, ...size };
}
