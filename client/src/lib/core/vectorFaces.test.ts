import { expect, it } from 'vitest';
import { face } from './vectorFaces';
import { displays, readings } from './vectorDisplay';
import { radarRadius } from './vectorPlots';

const full = {
	...readings(
		{},
		Array.from({ length: 16 }, (_, i) => [12, 55, 25 + i, 90])
	),
	cpu: 90,
	gpu: 100,
	ram: 9000,
	total: 10000,
	memory: 90,
	swap: 0,
	swapTotal: 1000,
	temp: 46,
	vram: 2290,
	videoTotal: 4096,
	rx: [0, 301, 90],
	tx: [5, 20],
	up: 20,
	down: 90,
	read: 9000,
	write: 802,
	pedestal: [3500, 6000, 9000],
	jobs: [
		{ name: 'web.exe', pct: 10, bytes: 500 },
		{ name: '应用', pct: 24, bytes: 800 }
	]
};
it.each(['terrain', 'turbine'] as const)(
	'breaks the %s network trace at invalid history and keeps the latest point',
	(display) => {
		const data = readings(
			{ down: { value: { kind: 'scalar', value: 48 }, history: [20, NaN, 48] } },
			[]
		);
		const { p } = face(display, data, 600);
		expect(p.strokes.every(({ points }) => points.every(Number.isFinite))).toBe(true);
		const [x, y] = display === 'terrain' ? [67, 459] : [1134, 278];
		expect(p.strokes.some(({ points }) => points[0] === x && points[1] === y)).toBe(true);
		expect(
			p.strokes.some(({ points }) => points[0] !== x && points.at(-2) === x && points.at(-1) === y)
		).toBe(false);
	}
);

it.each(displays)(
	'keeps $display in the tube at each detail level and alarms at 90%',
	({ display }) => {
		for (const width of [220, 420, 1200]) {
			const visible = face(display, full, width);
			expect(visible.alarm.strokes.length).toBeGreaterThanOrEqual(2);
			const empty = face(display, readings({}, []), width);
			expect(empty.alarm.strokes).toEqual([]);
			expect(empty.trace.strokes).toEqual([]);
			for (const layer of [visible.p, visible.trace, visible.alarm]) {
				const escaped = layer.strokes.flatMap((s) =>
					s.points.filter((n, i) => !Number.isFinite(n) || Math.abs(n) > (i % 2 ? 800 : 1200))
				);
				expect(escaped).toEqual([]);
			}
		}
	}
);
it.each([220, 260, 390, 420, 600, 1200])(
	'keeps the bearings between the ring and the glass at width %i',
	(width) => {
		const { p } = face('radar', readings({}, []), width);
		const labels = p.strokes.filter((s) => s.light === 0.72);
		expect(labels.length).toBeGreaterThan(6);
		for (const { points } of labels) {
			for (let i = 0; i < points.length; i += 2) {
				const r = Math.hypot(points[i] - 379, points[i + 1] - 400);
				expect(r).toBeGreaterThan(radarRadius(width) + 10);
				expect(r).toBeLessThan(371);
			}
		}
	}
);

it.each([519, 520, 600, 749, 750])('labels the busiest returns at readable size at %i', (width) => {
	const jobs = ['alpha.exe', 'bravo', 'charliehorse', 'delta', 'echo'].map((name) => ({
		name,
		pct: 12.3,
		bytes: 1024 ** 3
	}));
	const scale = width / 1200;
	const { p } = face('radar', { ...full, jobs }, width, {
		scale,
		width: (text, size) => text.length * size * 0.6
	});
	const labels = p.captions.filter((c) => c.x < 700 && c.light === 1);
	const count = width < 520 ? 0 : width < 750 ? 3 : 5;
	expect(labels.map((c) => c.text)).toEqual(
		['alpha', 'bravo', width < 750 ? 'charlieh' : 'charliehor', 'delta', 'echo'].slice(0, count)
	);
	const percentages = p.captions.filter((c) => c.light === 0.83);
	expect(percentages.map((c) => c.text).join('')).toBe('12.3%'.repeat(count));
	for (const c of [...labels, ...percentages]) expect(c.h * scale).toBeGreaterThanOrEqual(11);
	if (count) expect(p.captions.map((c) => c.text).join('')).toContain('256 MiB');
});

it.each([260, 390, 600])('keeps each terrain reading nearer its own caption at %i', (width) => {
	const { p } = face('terrain', { ...full, cpu: 81, gpu: 10, ram: 24 * 1024 ** 3 }, width);
	const header = p.strokes.filter((s) => s.points[1] < 150);
	const labels = header.filter((s) => s.light < 1);
	const values = header.filter((s) => s.light === 1);
	const xs = (strokes: typeof header) =>
		strokes.flatMap((s) => s.points.filter((_, i) => i % 2 === 0));
	for (const [start, end] of [
		[55, 394],
		[394, 737]
	]) {
		const own = xs(labels).filter((x) => x >= start && x < end);
		const number = xs(values).filter((x) => x >= start && x < end);
		expect(Math.min(...number) - Math.max(...own)).toBeLessThan(end - Math.max(...number));
	}
});
it('aligns all three large terrain readings and their details in rows', () => {
	const { p } = face('terrain', { ...full, ram: 21.4 * 1024 ** 3, total: 32 * 1024 ** 3 }, 1200);
	const rows = [
		[60, 240],
		[252, 520],
		[540, 865]
	].map(([start, end]) => {
		const cells = p.strokes.filter(
			(s) => s.points[0] >= start && s.points[0] < end && s.points[1] > 143 && s.points[1] < 255
		);
		const ys = (primary: boolean) =>
			cells
				.filter((s) => s.points[1] < 215 === primary)
				.flatMap((s) => s.points.filter((_, i) => i % 2 === 1));
		return [
			Math.min(...ys(true)),
			Math.max(...ys(true)),
			Math.min(...ys(false)),
			Math.max(...ys(false))
		];
	});
	expect(rows[0].every(Number.isFinite)).toBe(true);
	expect(rows[1]).toEqual(rows[0]);
	expect(rows[2]).toEqual(rows[0]);
});
it('keeps the network rails and all 64 tips on a small screen', () => {
	const data = { ...full, total: undefined, threads: Array.from({ length: 64 }, () => [0, 100]) };
	const tips = face('turbine', data, 420).trace.strokes.filter((s) => s.points.length === 4);
	expect(tips).toHaveLength(64);
	const terrain = face('terrain', data, 1200);
	expect(terrain.p.strokes.some((s) => s.points[0] === 67)).toBe(true);
	expect(
		face('radar', { ...data, videoTotal: undefined, swapTotal: undefined }, 1200).p.captions.length
	).toBeGreaterThan(0);
});
it('shows different front ridges even with every thread at the same extreme', () => {
	const ridge = (v: number) =>
		face(
			'terrain',
			readings(
				{},
				Array.from({ length: 64 }, () => [v, v])
			),
			1200
		).trace.strokes[0].points;
	expect(ridge(0)).toHaveLength(128);
	expect(ridge(0)[1] - ridge(100)[1]).toBeGreaterThan(100);
});
