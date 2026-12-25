import { describe, expect, it } from 'vitest';
import {
	cellsOf,
	closestFree,
	fitAll,
	moveInCells,
	parseGridSpec,
	rectOf,
	resizeInCells,
	spanOf,
	usualGrid
} from './cells';

// 8 × 4 cells of 100 px with 20 px between and around them.
const area = { x: 0, y: 0, w: 980, h: 500 };
const cells = cellsOf({ cols: 8, gap: 20 }, area);
const at = (col: number, row: number, w = 1, h = 1) => rectOf({ col, row, w, h }, cells);

describe('the cells of a stage', () => {
	it('fills the area with near-square cells and an even gap', () => {
		expect(cells).toEqual({ cols: 8, rows: 4, gap: 20, x: 20, y: 20, w: 100, h: 100 });
		expect(at(7, 3)).toEqual({ x: 860, y: 380, w: 100, h: 100 });
		const wide = cellsOf(usualGrid({ x: 0, y: 40, w: 1920, h: 1040 }), {
			x: 0,
			y: 40,
			w: 1920,
			h: 1040
		});
		expect(wide).toMatchObject({ cols: 12, rows: 6, y: 64 });
		const last = rectOf({ col: 11, row: 5, w: 1, h: 1 }, wide);
		expect([last.x + last.w, last.y + last.h]).toEqual([1896, 1056]);
	});

	it('stays usable on a tiny stage', () => {
		const tiny = cellsOf({ cols: 48, gap: 100 }, { x: 0, y: 0, w: 60, h: 30 });
		expect(tiny.cols).toBeGreaterThan(0);
		expect(tiny.w).toBeGreaterThanOrEqual(8);
		expect(tiny.h).toBeGreaterThan(0);
	});

	it('reads only a usable grid', () => {
		expect(parseGridSpec({ cols: 12.4, gap: 8 })).toEqual({ cols: 12, gap: 8 });
		expect(parseGridSpec({ cols: 900, gap: -4 })).toEqual({ cols: 48, gap: 0 });
		expect(parseGridSpec({ cols: 6, gap: 'x' })).toEqual({ cols: 6, gap: 24 });
		for (const bad of [null, undefined, 'grid', {}, { cols: '4' }, { cols: Infinity }])
			expect(parseGridSpec(bad)).toBeUndefined();
	});
});

describe('fitting', () => {
	it('gives a widget the cells it needs, near where it is', () => {
		expect(spanOf({ x: 150, y: 130, w: 100, h: 108 }, cells)).toEqual({
			col: 1,
			row: 1,
			w: 1,
			h: 1
		});
		expect(spanOf({ x: 20, y: 20, w: 150, h: 240 }, cells)).toEqual({ col: 0, row: 0, w: 2, h: 3 });
		expect(spanOf({ x: 9999, y: -50, w: 5000, h: 10 }, cells)).toEqual({
			col: 0,
			row: 0,
			w: 8,
			h: 1
		});
	});

	it('finds the closest free cells, and stays put when there are none', () => {
		const wanted = { col: 0, row: 0, w: 1, h: 1 };
		expect(closestFree(wanted, [at(0, 0), at(1, 0)], cells)).toEqual({ ...wanted, row: 1 });
		expect(closestFree(wanted, [at(0, 0, 8, 4)], cells)).toEqual(wanted);
	});

	it('fits every widget without overlaps, from the top left on', () => {
		const items = [
			{ id: 'b', rect: { x: 60, y: 30, w: 100, h: 100 } },
			{ id: 'a', rect: { x: 10, y: 10, w: 100, h: 100 } },
			{ id: 'c', rect: { x: 30, y: 30, w: 100, h: 100 } }
		];
		expect(fitAll(items, [at(0, 1)], cells)).toEqual([
			{ id: 'a', rect: at(0, 0) },
			{ id: 'c', rect: at(1, 0) },
			{ id: 'b', rect: at(1, 1) }
		]);
	});
});

describe('moving', () => {
	const me = { id: 'me', rect: at(0, 0) };
	const drop = (
		rect = at(3, 1),
		others: { id: string; rect: typeof area }[] = [],
		fixed: (typeof area)[] = []
	) => moveInCells(me, { ...rect, x: rect.x + 30, y: rect.y - 20 }, others, fixed, cells);

	it('lands in the cells under it', () => {
		expect(drop()).toEqual({ moves: [{ id: 'me', rect: at(3, 1) }] });
		expect(moveInCells({ id: 'me', rect: at(0, 0, 2, 2) }, at(7, 3), [], [], cells)).toEqual({
			moves: [{ id: 'me', rect: at(6, 2, 2, 2) }]
		});
	});

	it('swaps with one of the same size', () => {
		expect(drop(at(3, 1), [{ id: 'you', rect: at(3, 1) }])).toEqual({
			moves: [
				{ id: 'me', rect: at(3, 1) },
				{ id: 'you', rect: at(0, 0) }
			],
			swaps: 'you'
		});
	});

	it('moves widgets of another size aside', () => {
		expect(drop(at(3, 1), [{ id: 'big', rect: at(3, 1, 2, 1) }]).moves).toEqual([
			{ id: 'me', rect: at(3, 1) },
			{ id: 'big', rect: at(3, 0, 2, 1) }
		]);
	});

	it('takes the closest free cells when what is there cannot make way', () => {
		expect(drop(at(3, 1), [{ id: 'all', rect: at(1, 0, 7, 4) }]).moves).toEqual([
			{ id: 'me', rect: at(0, 1) }
		]);
		expect(drop(at(3, 1), [], [at(3, 1)]).moves).toEqual([{ id: 'me', rect: at(3, 0) }]);
		expect(drop(at(3, 1), [{ id: 'you', rect: at(3, 1) }], [at(3, 1)]).moves).toHaveLength(1);
		// Two widgets in one place: there is nothing to swap, so the other makes way.
		expect(drop(at(0, 0), [{ id: 'you', rect: at(0, 0) }]).moves).toEqual([
			{ id: 'me', rect: at(0, 0) },
			{ id: 'you', rect: at(1, 0) }
		]);
	});
});

describe('resizing', () => {
	it('grows and shrinks by whole cells from the edge that is held', () => {
		const from = at(2, 1, 2, 2);
		const to = (rect: Partial<typeof area>, handle: 'e' | 'nw' | 'se' | 's') =>
			resizeInCells(from, { ...from, ...rect }, handle, [], cells);
		expect(to({ w: 330 }, 'e')).toEqual(at(2, 1, 3, 2));
		expect(to({ w: 5 }, 'e')).toEqual(at(2, 1, 1, 2));
		expect(to({ h: 9999 }, 's')).toEqual(at(2, 1, 2, 3));
		expect(to({ x: 20, y: 20, w: 460, h: 340 }, 'nw')).toEqual(at(0, 0, 4, 3));
		expect(to({ w: 100, h: 460 }, 'se')).toEqual(at(2, 1, 1, 3));
	});

	it('stops at a neighbour, on one side or both', () => {
		const from = at(0, 0);
		expect(resizeInCells(from, { ...from, w: 700 }, 'e', [at(3, 0)], cells)).toEqual(
			at(0, 0, 3, 1)
		);
		expect(resizeInCells(from, { ...from, w: 340, h: 340 }, 'se', [at(1, 1)], cells)).toEqual(
			at(0, 0, 1, 3)
		);
	});
});
