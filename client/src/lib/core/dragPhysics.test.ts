import { describe, expect, it } from 'vitest';
import { atRest, leanAt, makeRoom, SPRING, stepLean, type Lean } from './dragPhysics';
import { container, leaf } from './layoutTree';
import { createWidget } from './widget';

const node = (id: string) => leaf(createWidget('text', id));

it('leans with the movement, never far, and less when wide', () => {
	expect(leanAt(0, 100)).toBe(0);
	expect(leanAt(-500, 100)).toBeCloseTo(-leanAt(500, 100));
	expect(leanAt(1e6, 100)).toBeLessThanOrEqual(3);
	expect(leanAt(500, 800)).toBeLessThan(leanAt(500, 100) / 2);
});

it('swings to its target and back to rest, even after dropped frames', () => {
	const run = (lean: Lean, target: number, dt: number) => {
		for (let i = 0; i < 200; i++) lean = stepLean(lean, target, dt);
		return lean;
	};
	const leaning = run({ angle: 0, speed: 0 }, 2, 1 / 60);
	expect(leaning.angle).toBeCloseTo(2, 2);
	expect(atRest(leaning)).toBe(false);
	expect(atRest(run(leaning, 0, 1))).toBe(true);
});

it('is a CSS easing that overshoots a little and ends in place', () => {
	const points = SPRING.slice('linear('.length, -1).split(', ').map(Number);
	expect([points[0], points.at(-1)]).toEqual([0, 1]);
	expect(Math.max(...points)).toBeGreaterThan(1);
	expect(Math.max(...points)).toBeLessThan(1.06);
});

describe('making room', () => {
	const inner = container('inner', 'row', [node('a'), node('b')]);
	const grid = container('grid', 'grid', [node('c')]);
	const root = container('root', 'col', [inner, grid, node('d')]);
	const room = (parentId: string, index: number, extra = {}, dragging = 'new') =>
		Object.fromEntries(makeRoom(root, { parentId, index, ...extra }, dragging, 6));

	it('moves what is before and after apart, along the container', () => {
		expect(room('inner', 1)).toEqual({ a: { x: -6, y: 0 }, b: { x: 6, y: 0 } });
		expect(room('root', 1, {}, 'd')).toEqual({ inner: { x: 0, y: -6 }, grid: { x: 0, y: 6 } });
	});

	it('leaves everything in place where no gap opens', () => {
		expect(makeRoom(root, null, 'new', 6).size).toBe(0);
		expect(room('grid', 0)).toEqual({});
		expect(room('grid', 0, { merge: 'c' })).toEqual({});
		expect(room('inner', 2, { into: true })).toEqual({});
		expect(room('gone', 0)).toEqual({});
	});
});
