import { describe, expect, it } from 'vitest';
import {
	circlePoints,
	handPoints,
	lightLeft,
	packSegments,
	parseLight,
	rectPoints,
	SEGMENT_FLOATS,
	shaderOf,
	sparkPaths,
	stepSparks,
	stillGlowing,
	type Spark,
	type TracePath
} from './traceScene';

describe('which shader a theme asks for', () => {
	it('takes the last known name outside comments', () => {
		expect(shaderOf(':root { --np-shader: scope; }')).toBe('scope');
		expect(shaderOf(':root{--np-shader:scope} :root{--np-shader:overdrive}')).toBe('overdrive');
		expect(shaderOf('/* --np-shader: scope; */')).toBeNull();
		expect(shaderOf(':root { --np-shader: from-the-future; }')).toBeNull();
		expect(shaderOf(':root { --np-shader: custom; }')).toBe('custom');
	});
});

describe('parseLight', () => {
	it('reads computed colors as light, dimmed by their alpha', () => {
		expect(parseLight('rgb(255, 0, 51)')).toEqual([1, 0, 0.2]);
		expect(parseLight('rgba(255, 255, 0, 0.5)')).toEqual([0.5, 0.5, 0]);
		expect(parseLight('color(srgb 1 0.5 0 / 0.5)')).toEqual([0.5, 0.25, 0]);
	});
	it('has nothing to draw for transparent or unreadable colors', () => {
		for (const css of ['rgba(0, 0, 0, 0)', 'none', 'url("#g") rgb(1, 2, 3)', 'rgb(1, 2)', ''])
			expect(parseLight(css)).toBeNull();
	});
});

describe('shapes', () => {
	it('closes boxes and circles, and starts circles at the top', () => {
		const box = rectPoints(1, 2, 10, 20);
		expect(box).toHaveLength(5);
		expect(box[0]).toEqual(box[4]);
		const circle = circlePoints(10, 10, 5, 4);
		expect(circle[0]).toEqual([10, 5]);
		expect(circle[1][0]).toBeCloseTo(15);
		expect(circle).toHaveLength(5);
	});
	it('points a clock hand clockwise from the top', () => {
		expect(handPoints(0, 0, 10, 0)[1]).toEqual([0, -10]);
		const three = handPoints(0, 0, 10, 90)[1];
		expect(three[0]).toBeCloseTo(10);
		expect(three[1]).toBeCloseTo(0);
	});
	it('packs one instance per segment and skips paths too short to draw', () => {
		const data = packSegments([
			{ kind: 'line', points: [], color: [1, 1, 1] },
			{
				kind: 'tint',
				points: [
					[1, 2],
					[3, 4],
					[5, 6]
				],
				color: [0.5, 0, 1]
			}
		]);
		expect(data).toHaveLength(2 * SEGMENT_FLOATS);
		expect(Array.from(data.subarray(SEGMENT_FLOATS))).toEqual([3, 4, 5, 6, 0.5, 0, 1, 2]);
	});
});

describe('persistence', () => {
	it('takes the light down to about 2% over the chosen time, whatever the frame rate', () => {
		expect(lightLeft(0.7, 0.7)).toBeCloseTo(0.02, 2);
		expect(lightLeft(0.1, 0.7) ** 7).toBeCloseTo(lightLeft(0.7, 0.7));
		expect(lightLeft(0.016, 0)).toBe(0); // off: nothing lingers
	});
	it('keeps drawing only until the trail is gone', () => {
		expect(stillGlowing(0.6, 0.7)).toBe(true);
		expect(stillGlowing(0.8, 0.7)).toBe(false);
		expect(stillGlowing(0.1, 0)).toBe(false);
	});
});

describe('sparks', () => {
	const trace: TracePath = {
		kind: 'line',
		points: [
			[10, 10],
			[20, 10]
		],
		color: [1, 0.5, 0]
	};
	const half = () => 0.5;

	it('streams from the traces, up to the count, and dies out', () => {
		let sparks: Spark[] = [];
		for (let i = 0; i < 100; i++) sparks = stepSparks(sparks, [trace], 30, 1 / 30, half);
		expect(sparks.length).toBeGreaterThan(10);
		expect(sparks.length).toBeLessThanOrEqual(30);
		expect(sparks[0].color).toEqual(trace.color);
		for (let i = 0; i < 100; i++) sparks = stepSparks(sparks, [], 30, 1 / 30, half);
		expect(sparks).toEqual([]);
	});
	it('never starts from the inside of a box', () => {
		expect(stepSparks([], [{ ...trace, kind: 'tint' }], 30, 0.1, half)).toEqual([]);
	});
	it('draws each as the streak of its last step, fading at the end', () => {
		const [path] = sparkPaths(
			[{ x: 10, y: 10, vx: 100, vy: 0, life: 0.5, color: [1, 0.5, 0] }],
			0.1
		);
		expect(path.points).toEqual([
			[0, 10],
			[10, 10]
		]);
		expect(path.color).toEqual([0.5, 0.25, 0]);
	});
});
