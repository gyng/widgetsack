// Pure alignment-snapping geometry for the editor: nudge a dragged rect so its
// edges/centers align with nearby peers, and report the guide lines to draw. No
// React/Tauri; unit-tested.

import type { ResizeHandle } from './geometry';
import type { Rect } from './layout';

export type SnapResult = { rect: Rect; guideXs: number[]; guideYs: number[] };

type Best = { delta: number; guide: number } | null;

function consider(best: Best, target: number, moving: number): Best {
	const delta = target - moving;
	if (best === null || Math.abs(delta) < Math.abs(best.delta)) {
		return { delta, guide: target };
	}
	return best;
}

/**
 * Snap `rect` to `peers` within `threshold` px. Compares the moving rect's left /
 * centre / right against each peer's left / centre / right (and likewise vertically),
 * snapping to the single closest match per axis. Returns the adjusted rect plus the
 * x/y of any guide line to draw. Preserves width/height.
 */
export function snapRectToPeers(rect: Rect, peers: Rect[], threshold: number): SnapResult {
	const { w, h } = rect;
	const movingX = [rect.x, rect.x + w / 2, rect.x + w];
	const movingY = [rect.y, rect.y + h / 2, rect.y + h];

	let bestX: Best = null;
	let bestY: Best = null;

	for (const p of peers) {
		const peerX = [p.x, p.x + p.w / 2, p.x + p.w];
		const peerY = [p.y, p.y + p.h / 2, p.y + p.h];
		for (const m of movingX) {
			for (const t of peerX) {
				if (Math.abs(t - m) <= threshold) bestX = consider(bestX, t, m);
			}
		}
		for (const m of movingY) {
			for (const t of peerY) {
				if (Math.abs(t - m) <= threshold) bestY = consider(bestY, t, m);
			}
		}
	}

	let { x, y } = rect;
	const guideXs: number[] = [];
	const guideYs: number[] = [];
	if (bestX) {
		x += bestX.delta;
		guideXs.push(bestX.guide);
	}
	if (bestY) {
		y += bestY.delta;
		guideYs.push(bestY.guide);
	}

	return { rect: { x, y, w, h }, guideXs, guideYs };
}

/** Something to place a floating widget beside. */
export type Neighbour = { rect: Rect; name: string };
export type Beside = {
	side: 'below' | 'above' | 'right of' | 'left of';
	name: string;
	gap: number;
};
export type Placement = SnapResult & { beside: Beside | null };

const DEFAULT_GAP = 24;
/** Further apart than this, two widgets are not a pair with a gap. */
const WIDEST_GAP = 64;
const overlap = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 && b0 < a1;

/** The gap most often left between neighbours, or a default where there are none. */
export function usualGap(rects: readonly Rect[]): number {
	const seen = new Map<number, number>();
	const note = (gaps: number[]) => {
		const near = Math.round(Math.min(...gaps.filter((gap) => gap >= 0)));
		if (near <= WIDEST_GAP) seen.set(near, (seen.get(near) ?? 0) + 1);
	};
	for (const a of rects) {
		const others = rects.filter((b) => b !== a);
		note(others.filter((b) => overlap(a.x, a.x + a.w, b.x, b.x + b.w)).map((b) => b.y - a.y - a.h));
		note(others.filter((b) => overlap(a.y, a.y + a.h, b.y, b.y + b.h)).map((b) => b.x - a.x - a.w));
	}
	const [most] = [...seen].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
	return most ? most[0] : DEFAULT_GAP;
}

/**
 * Place `rect` near its neighbours: `gap` away from the one it is dragged up against, even when it
 * overlaps that one a little, and otherwise lined up with the edges and centres of `frame` and all of
 * them.
 */
export function snapPlacement(
	rect: Rect,
	neighbours: readonly Neighbour[],
	frame: Rect,
	gap: number,
	threshold: number
): Placement {
	const to = gap + 2 * threshold;
	type Hit = Beside & { at: number; guide: number; off: number };
	let down: Hit | null = null;
	let across: Hit | null = null;
	// A little over a neighbour is a miss; half over it, or inside it, is meant.
	const nearer = (
		best: Hit | null,
		distance: number,
		size: number,
		hit: Omit<Hit, 'off' | 'gap'>
	) => {
		const from = -Math.min(4 * threshold, size / 2);
		const off = Math.abs(distance - gap);
		if (distance < from || distance > to || (best && best.off <= off)) return best;
		return { ...hit, gap, off };
	};
	const { x, y, w, h } = rect;
	for (const { rect: p, name } of neighbours) {
		if (x >= p.x && y >= p.y && x + w <= p.x + p.w && y + h <= p.y + p.h) continue;
		if (overlap(x, x + w, p.x, p.x + p.w)) {
			const bottom = p.y + p.h;
			down = nearer(down, y - bottom, h, { side: 'below', name, at: bottom + gap, guide: bottom });
			down = nearer(down, p.y - y - h, h, { side: 'above', name, at: p.y - gap - h, guide: p.y });
		}
		if (overlap(y, y + h, p.y, p.y + p.h)) {
			const right = p.x + p.w;
			across = nearer(across, x - right, w, {
				side: 'right of',
				name,
				at: right + gap,
				guide: right
			});
			across = nearer(across, p.x - x - w, w, {
				side: 'left of',
				name,
				at: p.x - gap - w,
				guide: p.x
			});
		}
	}
	// Overlapping a corner is close both ways: only the shorter way out is meant.
	if (down && across && overlapsAny(rect, neighbours)) {
		if (down.off <= across.off) across = null;
		else down = null;
	}
	const lands = { x: across?.at ?? x, y: down?.at ?? y, w, h };
	// Between two that are too close for a gap on both sides, it goes where it is put.
	if (neighbours.some((n) => overlapsAny(lands, [n]) && !overlapsAny(rect, [n]))) {
		down = null;
		across = null;
	}
	const lined = snapRectToPeers(rect, [frame, ...neighbours.map((n) => n.rect)], threshold);
	const hit = down ?? across;
	return {
		rect: { x: across?.at ?? lined.rect.x, y: down?.at ?? lined.rect.y, w, h },
		guideXs: across ? [across.guide] : lined.guideXs,
		guideYs: down ? [down.guide] : lined.guideYs,
		beside: hit && { side: hit.side, name: hit.name, gap }
	};
}

function overlapsAny({ x, y, w, h }: Rect, neighbours: readonly Neighbour[]): boolean {
	return neighbours.some(
		({ rect: p }) => overlap(x, x + w, p.x, p.x + p.w) && overlap(y, y + h, p.y, p.y + p.h)
	);
}

/**
 * Snap only the edges a resize handle moves, so the opposite edges stay where they are. An edge never
 * snaps to within `min` px of the edge across from it.
 */
export function snapResizeToPeers(
	rect: Rect,
	handle: ResizeHandle,
	peers: Rect[],
	threshold: number,
	min = 16
): SnapResult {
	const nearest = (edge: number, ends: (p: Rect) => number[], allowed: (at: number) => boolean) => {
		let best: Best = null;
		for (const p of peers)
			for (const at of ends(p))
				if (Math.abs(at - edge) <= threshold && allowed(at)) best = consider(best, at, edge);
		return best;
	};
	const xs = (p: Rect) => [p.x, p.x + p.w / 2, p.x + p.w];
	const ys = (p: Rect) => [p.y, p.y + p.h / 2, p.y + p.h];
	let { x, y } = rect;
	let right = x + rect.w;
	let bottom = y + rect.h;
	const guideXs: number[] = [];
	const guideYs: number[] = [];
	const left = x;
	const top = y;
	if (handle.includes('w')) {
		const hit = nearest(x, xs, (at) => right - at >= min);
		if (hit) guideXs.push((x = hit.guide));
	} else if (handle.includes('e')) {
		const hit = nearest(right, xs, (at) => at - left >= min);
		if (hit) guideXs.push((right = hit.guide));
	}
	if (handle.includes('n')) {
		const hit = nearest(y, ys, (at) => bottom - at >= min);
		if (hit) guideYs.push((y = hit.guide));
	} else if (handle.includes('s')) {
		const hit = nearest(bottom, ys, (at) => at - top >= min);
		if (hit) guideYs.push((bottom = hit.guide));
	}
	return { rect: { x, y, w: right - x, h: bottom - y }, guideXs, guideYs };
}

/** The smallest rect that holds them all, or null for none. */
export function boundsOf(rects: Rect[]): Rect | null {
	if (!rects.length) return null;
	const x = Math.min(...rects.map((r) => r.x));
	const y = Math.min(...rects.map((r) => r.y));
	return {
		x,
		y,
		w: Math.max(...rects.map((r) => r.x + r.w)) - x,
		h: Math.max(...rects.map((r) => r.y + r.h)) - y
	};
}

// --- Align / distribute a set of floating widgets (the multi-select Inspector + context menu). ---

export type AlignEdge = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom';
export type DistributeAxis = 'horizontal' | 'vertical';
export type Placed = { id: string; rect: Rect };

/**
 * Move every rect so the chosen edge/centre lines up with the selection's bounding box (left/top =
 * the outermost left/top, right/bottom = the outermost right/bottom, centre/middle = the box's
 * midpoint). Sizes are preserved; the result only lists the rects that actually moved.
 */
export function alignRects(items: Placed[], edge: AlignEdge): Placed[] {
	if (items.length < 2) return [];
	const left = Math.min(...items.map((i) => i.rect.x));
	const right = Math.max(...items.map((i) => i.rect.x + i.rect.w));
	const top = Math.min(...items.map((i) => i.rect.y));
	const bottom = Math.max(...items.map((i) => i.rect.y + i.rect.h));
	const out: Placed[] = [];
	for (const it of items) {
		const r = it.rect;
		let x = r.x;
		let y = r.y;
		switch (edge) {
			case 'left':
				x = left;
				break;
			case 'centre':
				x = Math.round((left + right) / 2 - r.w / 2);
				break;
			case 'right':
				x = right - r.w;
				break;
			case 'top':
				y = top;
				break;
			case 'middle':
				y = Math.round((top + bottom) / 2 - r.h / 2);
				break;
			case 'bottom':
				y = bottom - r.h;
				break;
		}
		if (x !== r.x || y !== r.y) out.push({ id: it.id, rect: { ...r, x, y } });
	}
	return out;
}

/**
 * Space the rects evenly along one axis: the outermost two stay put and the ones between are
 * repositioned so every gap is equal (a negative gap when they overlap). Needs 3+ rects; sizes are
 * preserved and only moved rects are returned.
 */
export function distributeRects(items: Placed[], axis: DistributeAxis): Placed[] {
	if (items.length < 3) return [];
	const h = axis === 'horizontal';
	const pos = (r: Rect) => (h ? r.x : r.y);
	const size = (r: Rect) => (h ? r.w : r.h);
	const sorted = [...items].sort((a, b) => pos(a.rect) - pos(b.rect));
	const first = sorted[0].rect;
	const last = sorted[sorted.length - 1].rect;
	const span = pos(last) + size(last) - pos(first);
	const total = sorted.reduce((acc, it) => acc + size(it.rect), 0);
	const gap = (span - total) / (sorted.length - 1);
	const out: Placed[] = [];
	let cursor = pos(first) + size(first) + gap;
	for (const it of sorted.slice(1, -1)) {
		const next = Math.round(cursor);
		if (next !== pos(it.rect))
			out.push({ id: it.id, rect: h ? { ...it.rect, x: next } : { ...it.rect, y: next } });
		cursor += size(it.rect) + gap;
	}
	return out;
}
