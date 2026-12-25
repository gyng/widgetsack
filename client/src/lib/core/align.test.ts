import { describe, expect, it } from 'vitest';
import {
	alignRects,
	distributeRects,
	snapPlacement,
	snapRectToPeers,
	boundsOf,
	snapResizeToPeers,
	usualGap
} from './align';

const peer = { x: 100, y: 100, w: 50, h: 50 }; // edges x:100,125,150 / y:100,125,150

describe('snapRectToPeers', () => {
	it('snaps a left edge to a peer left edge and reports a guide', () => {
		const r = snapRectToPeers({ x: 96, y: 200, w: 20, h: 20 }, [peer], 6);
		expect(r.rect.x).toBe(100);
		expect(r.guideXs).toEqual([100]);
		expect(r.rect.y).toBe(200); // nothing to snap vertically
		expect(r.guideYs).toEqual([]);
	});

	it('snaps centre-to-centre', () => {
		const r = snapRectToPeers({ x: 113, y: 200, w: 20, h: 20 }, [peer], 6);
		expect(r.rect.x + r.rect.w / 2).toBe(125); // centre aligns to peer centre
		expect(r.guideXs).toEqual([125]);
	});

	it('does not snap when every edge is outside the threshold', () => {
		const r = snapRectToPeers({ x: 160, y: 160, w: 20, h: 20 }, [peer], 6);
		expect(r.rect).toEqual({ x: 160, y: 160, w: 20, h: 20 });
		expect(r.guideXs).toEqual([]);
		expect(r.guideYs).toEqual([]);
	});

	it('picks the closest of several candidate edges', () => {
		// right edge (x+ w = 152) is 2px from peer right (150); left (148) is closer to nothing
		const r = snapRectToPeers({ x: 132, y: 96, w: 20, h: 20 }, [peer], 6);
		expect(r.rect.x + r.rect.w).toBe(150); // right edge snaps to peer right
		expect(r.guideXs).toEqual([150]);
		expect(r.rect.y).toBe(100); // top snaps to peer top
		expect(r.guideYs).toEqual([100]);
	});
});

describe('alignRects (multi-select align)', () => {
	const a = { id: 'a', rect: { x: 10, y: 10, w: 20, h: 10 } };
	const b = { id: 'b', rect: { x: 50, y: 40, w: 10, h: 30 } };
	const c = { id: 'c', rect: { x: 30, y: 20, w: 40, h: 20 } };

	it('lines edges up with the selection bounding box, keeping sizes', () => {
		expect(alignRects([a, b, c], 'left')).toEqual([
			{ id: 'b', rect: { x: 10, y: 40, w: 10, h: 30 } },
			{ id: 'c', rect: { x: 10, y: 20, w: 40, h: 20 } }
		]);
		// right edge = 70 (c's right); c already sits there → only a and b move
		expect(alignRects([a, b, c], 'right').map((p) => [p.id, p.rect.x])).toEqual([
			['a', 50],
			['b', 60]
		]);
		expect(alignRects([a, b, c], 'top').map((p) => [p.id, p.rect.y])).toEqual([
			['b', 10],
			['c', 10]
		]);
		expect(alignRects([a, b, c], 'bottom').map((p) => [p.id, p.rect.y])).toEqual([
			['a', 60],
			['c', 50]
		]);
	});

	it('centres on the bounding-box midpoint (rounded)', () => {
		// box x 10..70 → mid 40; y 10..70 → mid 40
		expect(alignRects([a, b, c], 'centre').map((p) => [p.id, p.rect.x])).toEqual([
			['a', 30],
			['b', 35],
			['c', 20]
		]);
		expect(alignRects([a, b, c], 'middle').map((p) => [p.id, p.rect.y])).toEqual([
			['a', 35],
			['b', 25],
			['c', 30]
		]);
	});

	it('is a no-op for fewer than two rects', () => {
		expect(alignRects([a], 'left')).toEqual([]);
		expect(alignRects([], 'top')).toEqual([]);
	});
});

describe('distributeRects (multi-select distribute)', () => {
	it('spaces the middle rects evenly between the outer two (order-independent)', () => {
		const items = [
			{ id: 'c', rect: { x: 100, y: 0, w: 20, h: 10 } },
			{ id: 'a', rect: { x: 0, y: 0, w: 10, h: 10 } },
			{ id: 'b', rect: { x: 12, y: 0, w: 30, h: 10 } }
		];
		// span 0..120, widths 60 → 2 gaps of 30: b lands at 10+30 = 40
		expect(distributeRects(items, 'horizontal')).toEqual([
			{ id: 'b', rect: { x: 40, y: 0, w: 30, h: 10 } }
		]);
	});

	it('works vertically, rounds, and skips rects already in place', () => {
		const items = [
			{ id: 'a', rect: { x: 0, y: 0, w: 10, h: 10 } },
			{ id: 'b', rect: { x: 0, y: 15, w: 10, h: 10 } },
			{ id: 'c', rect: { x: 0, y: 30, w: 10, h: 10 } },
			{ id: 'd', rect: { x: 0, y: 41, w: 10, h: 10 } }
		];
		// span 0..51, heights 40 → gap 11/3 ≈ 3.67: b → 14, c → 27
		expect(distributeRects(items, 'vertical').map((p) => [p.id, p.rect.y])).toEqual([
			['b', 14],
			['c', 27]
		]);
		expect(
			distributeRects(
				[
					{ id: 'a', rect: { x: 0, y: 0, w: 10, h: 10 } },
					{ id: 'b', rect: { x: 0, y: 20, w: 10, h: 10 } },
					{ id: 'c', rect: { x: 0, y: 40, w: 10, h: 10 } }
				],
				'vertical'
			)
		).toEqual([]);
	});

	it('needs at least three rects', () => {
		expect(
			distributeRects(
				[
					{ id: 'a', rect: { x: 0, y: 0, w: 10, h: 10 } },
					{ id: 'b', rect: { x: 50, y: 0, w: 10, h: 10 } }
				],
				'horizontal'
			)
		).toEqual([]);
	});
});

describe('snapResizeToPeers', () => {
	const peers = [{ x: 100, y: 100, w: 100, h: 100 }];
	const near = { x: 97, y: 98, w: 106, h: 101 };
	it.each([
		['nw', { x: 100, y: 100, w: 103, h: 99 }, [100], [100]],
		['se', { x: 97, y: 98, w: 103, h: 102 }, [200], [200]],
		['s', { x: 97, y: 98, w: 106, h: 102 }, [], [200]],
		['e', { x: 97, y: 98, w: 103, h: 101 }, [200], []]
	] as const)('%s moves only its own edges', (handle, rect, guideXs, guideYs) => {
		expect(snapResizeToPeers(near, handle, peers, 5)).toEqual({ rect, guideXs, guideYs });
	});
	it('leaves an edge alone when nothing is near, or it would shrink to nothing', () => {
		const far = { x: 300, y: 300, w: 40, h: 40 };
		expect(snapResizeToPeers(far, 'se', peers, 5).rect).toEqual(far);
		const thin = { x: 95, y: 95, w: 10, h: 10 };
		for (const handle of ['nw', 'se'] as const)
			expect(snapResizeToPeers(thin, handle, peers, 6).rect).toEqual(thin);
	});
});

it('bounds a set of rects', () => {
	expect(boundsOf([])).toBeNull();
	expect(
		boundsOf([
			{ x: 10, y: 20, w: 10, h: 10 },
			{ x: 0, y: 25, w: 5, h: 50 }
		])
	).toEqual({ x: 0, y: 20, w: 20, h: 55 });
});

describe('usualGap', () => {
	const at = (x: number, y: number, w = 100, h = 40) => ({ x, y, w, h });
	it('is the one most neighbours have, the smaller of two as common, or a default', () => {
		expect(usualGap([at(0, 0), at(0, 72), at(0, 144), at(0, 194)])).toBe(32);
		expect(usualGap([at(0, 0), at(0, 60), at(120, 0), at(130, 60)])).toBe(20);
		expect(usualGap([at(0, 0), at(0, 50), at(0, 110)])).toBe(10);
		expect(usualGap([])).toBe(24);
		// Too far apart, overlapping, or not beside each other at all.
		expect(usualGap([at(0, 0), at(0, 500)])).toBe(24);
		expect(usualGap([at(0, 0), at(20, 20)])).toBe(24);
	});
});

describe('snapPlacement', () => {
	const frame = { x: 0, y: 0, w: 1000, h: 1000 };
	const cpu = { rect: { x: 100, y: 100, w: 200, h: 100 }, name: 'CPU' };
	const place = (x: number, y: number, near = [cpu]) =>
		snapPlacement({ x, y, w: 200, h: 100 }, near, frame, 32, 6);

	it.each([
		['below', [103, 240], [100, 232]],
		['above', [98, -40], [100, -32]],
		['right of', [330, 104], [332, 100]],
		['left of', [-125, 97], [-132, 100]]
	] as const)('leaves the gap %s a neighbour, and lines up the other way', (side, [x, y], to) => {
		const placed = place(x, y);
		expect([placed.rect.x, placed.rect.y]).toEqual(to);
		expect(placed.beside).toEqual({ side, name: 'CPU', gap: 32 });
	});

	it('comes out from under a neighbour it overlaps a little, the shorter way', () => {
		expect(place(100, 190).rect).toMatchObject({ x: 100, y: 232 });
		expect(place(295, 185)).toMatchObject({ rect: { x: 332 }, beside: { side: 'right of' } });
		expect(place(285, 195)).toMatchObject({ rect: { y: 232 }, beside: { side: 'below' } });
		// Well inside it, which is where it is meant to be.
		expect(place(150, 130)).toMatchObject({ rect: { x: 150, y: 130 }, beside: null });
	});

	it('takes the nearest neighbour, and a gap both ways in a corner between two', () => {
		const gpu = { rect: { x: 340, y: 240, w: 200, h: 100 }, name: 'GPU' };
		expect(place(105, 238, [cpu, gpu])).toMatchObject({
			rect: { x: 108, y: 232 },
			beside: { side: 'below', name: 'CPU' }
		});
		const far = { rect: { x: 100, y: 90, w: 200, h: 100 }, name: 'Far' };
		expect(place(100, 230, [cpu, far]).beside!.name).toBe('CPU');
	});

	it('leaves a small widget where it is put on a panel, also near its edge', () => {
		const label = (y: number, h = 20) =>
			snapPlacement({ x: 150, y, w: 60, h }, [cpu], frame, 24, 20).rect.y;
		expect(label(176)).toBe(180); // lines up with the panel's own edge
		expect(label(130, 40)).toBe(130);
		expect(label(175, 40)).toBe(180); // more than a miss over the edge: not pushed out
	});

	it('goes between two that are too close for a gap on both sides', () => {
		const low = { rect: { x: 100, y: 340, w: 200, h: 100 }, name: 'Low' };
		expect(place(100, 236, [cpu, low])).toMatchObject({ rect: { y: 232 } });
		const close = { rect: { x: 100, y: 325, w: 200, h: 100 }, name: 'Close' };
		const between = snapPlacement({ x: 100, y: 222, w: 200, h: 100 }, [cpu, close], frame, 32, 6);
		expect(between).toMatchObject({ beside: null, rect: { x: 100 } });
		expect(between.rect.y).toBeLessThan(230);
	});

	it('lines up with the frame where nothing is near', () => {
		const placed = place(796, 700);
		expect(placed).toEqual({
			rect: { x: 800, y: 700, w: 200, h: 100 },
			guideXs: [1000],
			guideYs: [],
			beside: null
		});
	});
});
