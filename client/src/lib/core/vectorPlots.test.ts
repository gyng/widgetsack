import { expect, it } from 'vitest';
import { bearing, ringStep, tracks, curve } from './vectorPlots';

it('draws just the available axis and does not invent the other reading', () => {
	const points = curve(50, undefined);
	expect(points.filter((_, i) => i % 2).every((n) => n === 0)).toBe(true);
	expect(
		curve(undefined, 60)
			.filter((_, i) => !(i % 2))
			.every((n) => n === 0)
	).toBe(true);
});
it('spreads small CPU shares and scales the range to fit memory', () => {
	expect(bearing(0)).toBe(0);
	expect(bearing(100)).toBeCloseTo(2 * Math.PI);
	expect(bearing(5)).toBeGreaterThan(bearing(50) / 4);
	expect(ringStep(7 * 1024 ** 3)).toBe(2 * 1024 ** 3);
});
it('keeps coincident targets labelled separately', () => {
	const jobs = Array.from({ length: 5 }, (_, i) => ({
		name: 'longprocessname' + i,
		pct: 12,
		bytes: 256
	}));
	const tags = tracks(jobs, 128).map((t) => t.tag!);
	for (const [i, a] of tags.entries())
		for (const b of tags.slice(i + 1))
			expect(Math.abs(a.x - b.x) >= a.w || Math.abs(a.y - b.y) >= a.h).toBe(true);
});
it('morphs continuously through both old frequency switches', () => {
	const a = curve(47.99, 51.99),
		b = curve(48.01, 52.01);
	expect(Math.max(...a.map((x, i) => Math.abs(x - b[i])))).toBeLessThan(1);
});
