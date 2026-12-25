import type { Rect } from './layout';
import { describe, expect, it } from 'vitest';
import { atCorner, besideRect, CORNERS, firstFreeSpot, usualSpacing } from './placement';

const stage = { x: 0, y: 0, w: 1920, h: 1080 };
const size = { w: 120, h: 80 };

describe('firstFreeSpot', () => {
	it('lands at the margin origin on an empty stage', () => {
		expect(firstFreeSpot([], size, stage)).toEqual({ x: 24, y: 24 });
	});

	it('steps to the right of a widget already at the origin (with the gap)', () => {
		const at = firstFreeSpot([{ x: 24, y: 24, w: 120, h: 80 }], size, stage);
		expect(at).toEqual({ x: 152, y: 24 }); // 24 + 120 + 8
	});

	it('scans top-to-bottom before left-to-right (first free ROW wins)', () => {
		// A full-width band at the top: nothing fits beside it, so the next row down is the answer.
		const band = { x: 24, y: 24, w: 1872, h: 40 };
		expect(firstFreeSpot([band], size, stage)).toEqual({ x: 24, y: 72 }); // 24 + 40 + 8
	});

	it('never returns a spot that overlaps an existing rect', () => {
		const existing = [
			{ x: 24, y: 24, w: 300, h: 300 },
			{ x: 332, y: 24, w: 300, h: 300 },
			{ x: 24, y: 332, w: 300, h: 300 }
		];
		const at = firstFreeSpot(existing, size, stage);
		const cand = { ...at, ...size };
		for (const r of existing) {
			const hit =
				cand.x < r.x + r.w && cand.x + cand.w > r.x && cand.y < r.y + r.h && cand.y + cand.h > r.y;
			expect(hit).toBe(false);
		}
	});

	it('cascades +24px per existing widget when the stage has no free spot', () => {
		const small = { x: 0, y: 0, w: 400, h: 400 };
		const full = { x: 0, y: 0, w: 400, h: 400 }; // one widget covering the whole stage
		expect(firstFreeSpot([full], size, small)).toEqual({ x: 48, y: 48 });
		expect(firstFreeSpot([full, full], size, small)).toEqual({ x: 72, y: 72 });
	});

	it('cascade wraps so the box stays on the stage', () => {
		const small = { x: 0, y: 0, w: 200, h: 200 };
		const blocker = { x: 0, y: 0, w: 200, h: 200 };
		// x0=24, xMax=56 → 2 steps (24, 48) before wrapping.
		expect(firstFreeSpot([blocker], size, small)).toEqual({ x: 48, y: 48 });
		expect(firstFreeSpot([blocker, blocker], size, small)).toEqual({ x: 24, y: 24 });
		expect(firstFreeSpot([blocker, blocker, blocker], size, small)).toEqual({ x: 48, y: 48 });
	});

	it('a box bigger than the stage falls straight to the cascade origin', () => {
		expect(firstFreeSpot([], { w: 500, h: 500 }, { x: 0, y: 0, w: 300, h: 300 })).toEqual({
			x: 24,
			y: 24
		});
	});
});

describe('placing near something', () => {
	const own = { x: 200, y: 200, w: 120, h: 80 };
	const near = (taken: Rect[]) =>
		firstFreeSpot([own, ...taken], size, stage, { near: own, gap: 24, grid: 1 });

	it('goes below, else beside, whichever is closest and free', () => {
		expect(near([])).toEqual({ x: 200, y: 304 });
		expect(near([{ x: 200, y: 304, w: 120, h: 80 }])).toEqual({ x: 200, y: 96 });
	});

	it('takes the margin and gap the others keep', () => {
		expect(usualSpacing([], stage)).toEqual({ gap: 24, margin: 24 });
		const rects = [
			{ x: 48, y: 48, w: 100, h: 100 },
			{ x: 180, y: 48, w: 100, h: 100 }
		];
		expect(usualSpacing(rects, stage)).toEqual({ gap: 32, margin: 48 });
		expect(usualSpacing([{ x: 500, y: 500, w: 9, h: 9 }], stage).margin).toBe(24);
	});

	it('knows the corners, edges and sides', () => {
		expect(CORNERS.map((c) => atCorner(c, size, stage, 20)).map(({ x, y }) => [x, y])).toEqual([
			[20, 20],
			[900, 20],
			[1780, 20],
			[20, 500],
			[900, 500],
			[1780, 500],
			[20, 980],
			[900, 980],
			[1780, 980]
		]);
		const sides = (['above', 'below', 'left', 'right'] as const).map((side) =>
			besideRect(own, side, { w: 10, h: 20 }, 5)
		);
		expect(sides.map(({ x, y }) => [x, y])).toEqual([
			[200, 175],
			[200, 285],
			[185, 200],
			[325, 200]
		]);
	});
});
