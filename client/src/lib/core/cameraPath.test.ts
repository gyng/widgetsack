import { expect, it } from 'vitest';
import { coast, easeOut, viewBetween } from './cameraPath';

it('travels from one view to another about one fixed point', () => {
	const from = { panX: 0, panY: 0, zoom: 1 };
	const to = { panX: -300, panY: -100, zoom: 4 };
	expect(viewBetween(from, to, 0)).toEqual(from);
	expect(viewBetween(from, to, 1)).toBe(to);
	const half = viewBetween(from, to, 0.5);
	expect(half.zoom).toBeCloseTo(2); // the same factor in both halves
	expect(half.panX).toBeCloseTo(-100);
	expect(viewBetween(from, { ...from, panX: 80 }, 0.25)).toEqual({ panX: 20, panY: 0, zoom: 1 });
	expect([easeOut(0), easeOut(1)]).toEqual([0, 1]);
	expect(easeOut(0.25)).toBeGreaterThan(0.5);
});

it('coasts after a throw, not after a slow drag', () => {
	expect(coast(200)).toBe(0);
	expect(coast(1000)).toBeCloseTo(180);
	expect(coast(-1e6)).toBe(-900);
});
