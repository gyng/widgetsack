import { expect, it } from 'vitest';
import { bearing, ringStep, tracks, curve, radarRadius } from './vectorPlots';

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
it.each([520, 600, 750])(
	'keeps labels clear of each other, the rim and every mark at %i',
	(width) => {
		for (const bytes of [
			[256, 256, 256, 256, 256],
			[512, 511, 500, 316, 160],
			[0, 1, 2, 3, 512]
		]) {
			const jobs = bytes.map((bytes, i) => ({ name: 'longprocessname' + i, pct: 12, bytes }));
			const points = tracks(jobs, 128, width);
			const tags = points.flatMap(({ tag }) => (tag ? [tag] : []));
			expect(tags).toHaveLength(width < 750 ? 3 : 5);
			for (const [i, a] of tags.entries()) {
				for (const b of tags.slice(i + 1))
					expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(
						true
					);
				for (const { x, y } of [...points, { x: 379, y: 400 }])
					expect(Math.max(a.x - x, x - a.x - a.w, a.y - y, y - a.y - a.h)).toBeGreaterThanOrEqual(
						14
					);
				for (const x of [a.x, a.x + a.w])
					for (const y of [a.y, a.y + a.h])
						expect(Math.hypot(x - 379, y - 400)).toBeLessThan(radarRadius(width) - 15);
			}
		}
	}
);
it('fits three names among scattered returns when no side slot is free', () => {
	const jobs = [
		[19.9, 89],
		[5.82, 106],
		[0.132, 230],
		[0.065, 79],
		[0.049, 107]
	].map(([pct, bytes]) => ({ name: 'browser.exe', pct, bytes }));
	expect(tracks(jobs, 64, 520).filter((point) => point.tag)).toHaveLength(3);
});
it('morphs continuously through both old frequency switches', () => {
	const a = curve(47.99, 51.99),
		b = curve(48.01, 52.01);
	expect(Math.max(...a.map((x, i) => Math.abs(x - b[i])))).toBeLessThan(1);
});
