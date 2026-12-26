import { expect, it } from 'vitest';
import { Pen, measure } from './vectorStrokes';

// The real face has proportional figures. Its widest digit is 4 (684 units per em).
const metrics = {
	scale: 2,
	width: (text: string, size: number) =>
		size *
		Array.from(text, (c) => (c === '1' ? 0.494 : c === '4' ? 0.684 : 0.57)).reduce(
			(a, b) => a + b,
			0
		)
};
it('keeps the same clock and unit positions as the digits change', () => {
	const label = (text: string, max: number) => {
		const pen = new Pen(1, metrics);
		pen.label(text, 180, 30, 19, 1, 'right', max);
		return pen.captions;
	};
	for (const max of [200, 70]) {
		const narrow = label('11:11%', max);
		const wide = label('44:44%', max);
		expect(narrow.map((c) => c.x)).toEqual(wide.map((c) => c.x));
		expect(narrow[0].x).toBeGreaterThanOrEqual(180 - max);
		expect(narrow.at(-1)!.x + narrow.at(-1)!.w).toBeCloseTo(180);
		expect(narrow.every((c) => c.y === 30)).toBe(true);
	}
});
it('keeps vertical arrows as strokes and uses the font for degree signs and names', () => {
	const pen = new Pen(1, metrics);
	pen.label('↑ 67°C', 100, 40, 19, 1, 'center');
	expect(pen.strokes.length).toBeGreaterThan(0);
	expect(pen.captions.map((c) => c.text).join('')).toBe(' 67°C');
	pen.label('日本語', 0, 0, 12);
	expect(pen.captions.at(-1)!.text).toBe('日本語');
});
it.each([
	[220, 52, 358],
	[390, 46, 320],
	[600, 38, 225],
	[750, 16, 175],
	[1200, 21, 180]
])('keeps the decimal clear of both digits at width %i', (width, height, max) => {
	const scale = width / 1200;
	for (const text of ['9.4%', '118.1', '88.8 GiB']) {
		const pen = new Pen(scale);
		pen.label(text, 0, height, height, 1, 'left', max);
		const dot = pen.strokes.find(
			(s) =>
				s.points.length === 4 &&
				Math.abs(s.points[0] - s.points[2]) < 0.02 &&
				s.points[1] === s.points[3]
		)!;
		expect(dot).toBeDefined();
		expect(dot.width * scale).toBeGreaterThanOrEqual(1.5);
		for (const s of pen.strokes) {
			if (s === dot) continue;
			const xs = s.points.filter((_, i) => i % 2 === 0);
			const gap = Math.max(Math.min(...xs) - dot.points[2], dot.points[0] - Math.max(...xs));
			expect(dot.width).toBeGreaterThanOrEqual(s.width);
			expect(gap).toBeGreaterThan((dot.width + Math.max(s.width, 1 / scale)) / 2);
		}
	}
});
it('gives the sample clock two distinct dots per colon', () => {
	const clock = new Pen(260 / 1200);
	clock.label('18:11:19', 0, 46, 46, 1, 'left', 358);
	const dots = clock.strokes.filter(
		({ points }) => points.length === 4 && points[1] === points[3] && points[2] - points[0] < 0.02
	);
	expect(dots).toHaveLength(4);
	expect(dots[0].points[0]).toEqual(dots[1].points[0]);
	expect(dots[1].points[1] - dots[0].points[1]).toBeGreaterThan(dots[0].width);
});
it('leaves a gap after the degree symbol', () => {
	const pen = new Pen();
	pen.label('°C', 0, 17, 17);
	const [degree, c] = pen.strokes;
	expect(Math.min(...c.points.filter((_, i) => i % 2 === 0)) - degree.points[2]).toBeGreaterThan(
		degree.width + 2
	);
});
it('puts the units on the baseline', () => {
	expect(measure('21.4', 24) - measure('214', 24)).toBeCloseTo(
		(measure('11', 24) - measure('1', 24)) / 2
	);
	const pen = new Pen();
	pen.label('21.4 GiB', 100, 80, 24, 1, 'center');
	const points = pen.strokes.flatMap((s) => s.points);
	expect(Math.max(...points.filter((_, i) => i % 2))).toBe(80);
	expect(Math.min(...points.filter((_, i) => !(i % 2)))).toBeCloseTo(
		100 - measure('21.4 GiB', 24) / 2
	);
});
