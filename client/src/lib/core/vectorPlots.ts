import { formatBytes, formatPercent } from './format';
import { LARGE_WIDTH, type Job, type Readings } from './vectorDisplay';
import { Pen, polar, tau } from './vectorStrokes';

const fraction = (v: number) => Math.min(1, Math.max(0, v / 100));
export const bearing = (pct: number) => (tau * Math.log1p(100 * fraction(pct))) / Math.log(101);
export const ringStep = (bytes: number) => 2 ** Math.max(0, Math.ceil(Math.log2(bytes / 4)));

type Box = { x: number; y: number; w: number; h: number };
const overlaps = (a: Box, b: Box) =>
	a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const cx = 379,
	cy = 400;
// Leave a wider band for readable bearings on a small tube.
export const radarRadius = (width: number) => (width < 400 ? 286 : width < LARGE_WIDTH ? 303 : 319);
export const shortName = (name: string, limit = 10) =>
	Array.from(name.replace(/\.exe$/i, ''))
		.slice(0, limit)
		.join('');

export const RADAR_LABEL_WIDTH = 520;
// Search outwards from each return. Reserve every blip before placing the first tag.
export function tracks(jobs: Job[], step: number, width = 1200) {
	const radius = radarRadius(width);
	const large = width >= LARGE_WIDTH;
	const labels = large ? 5 : width >= RADAR_LABEL_WIDTH ? 3 : 0;
	const size = large ? 18 : 26;
	const points = jobs.map((job) =>
		polar(cx, cy, (radius * job.bytes) / (4 * step), bearing(job.pct))
	);
	const taken: Box[] = [...points, [cx, cy]].map(([x, y]) => ({
		x: x - 18,
		y: y - 18,
		w: 36,
		h: 36
	}));
	return points.map(([x, y], i) => {
		const job = jobs[i],
			name = shortName(job.name, large ? 10 : 8);
		// Letters are narrower than they are tall, and a label is squeezed to its box.
		const w = size * Math.min(large ? 10 : 7, Math.max(6, Array.from(name).length)) + 12,
			h = size * 3.2;
		let tag: Box | undefined;
		for (let d = 64; i < labels && !tag && d < 610; d += 20) {
			for (let j = 0; j < 24; j++) {
				const [u, v] = polar(x, y, d, (j * tau) / 24);
				const box = { x: u - w / 2, y: v - h / 2, w, h };
				if (
					Math.hypot(Math.abs(u - cx) + w / 2, Math.abs(v - cy) + h / 2) > radius - 18 ||
					taken.some((b) => overlaps(b, box))
				)
					continue;
				tag = box;
				taken.push(box);
				break;
			}
		}
		return { x, y, name, pct: job.pct, tag, size };
	});
}

function ticks(p: Pen, x: number, y: number, r: number, n: number) {
	for (let i = 0; i < n; i++) {
		const a = (i * tau) / n;
		p.path(
			[...polar(x, y, r, a), ...polar(x, y, r - (i % 5 ? 7 : 15), a)],
			i % 5 ? 0.26 : 0.6,
			1.5
		);
	}
}
export function radar(p: Pen, trace: Pen, s: Readings, width: number) {
	const large = width >= LARGE_WIDTH,
		small = width < 400;
	const radius = radarRadius(width);
	const step = ringStep(Math.max(0, ...s.jobs.map((j) => j.bytes)));
	for (let i = 1; i <= 4; i++) p.arc(cx, cy, (radius * i) / 4, tau, i === 4 ? 0.56 : 0.26);
	p.arc(cx, cy, radius + 8, tau, 0.21);
	ticks(p, cx, cy, radius, large ? 120 : 40);
	const h = small ? Math.min(46, 12000 / width) : large ? 19 : 31;
	for (const pct of [1, 5, 10, 25, 50, 100]) {
		const a = bearing(pct);
		p.path([...polar(cx, cy, 14, a), ...polar(cx, cy, radius, a)], 0.22, 1.5);
		const [x, y] = polar(cx, cy, (radius + 381) / 2, a);
		p.label(
			pct === 100 ? '100%' : String(pct),
			x,
			y + h / 2,
			h,
			0.72,
			'center',
			pct === 100 ? 112 : 56
		);
	}
	p.path([368, 400, 390, 400]);
	p.path([379, 389, 379, 411]);
	for (const { x, y, name, pct, tag, size } of tracks(s.jobs, step, width)) {
		const q = large ? 9 : 14;
		trace.dot(x, y, q * 0.42);
		p.path([x, y - q, x + q, y, x, y + q, x - q, y, x, y - q], 1, 2.5);
		if (tag) {
			const u = Math.max(tag.x, Math.min(x, tag.x + tag.w));
			const v = Math.max(tag.y, Math.min(y, tag.y + tag.h));
			p.path([x, y, u, v], 0.55);
			p.label(name, tag.x + 6, tag.y + 1.3 * size, size, 1, 'left', tag.w - 12);
			p.label(formatPercent(pct, 1), tag.x + 6, tag.y + 2.8 * size, size, 0.83, 'left', tag.w - 12);
		}
	}
	return formatBytes(step, 0);
}

const mix = (a: number, b: number, f: number) => a + (b - a) * f;
export function smooth(t: number) {
	const x = Math.max(0, Math.min(1, t));
	return x * x * (3 - 2 * x);
}
// Blend complete periodic harmonics so the loop stays closed even halfway through a change.
export function curve(cpu: number | undefined, gpu: number | undefined) {
	const points: number[] = [];
	const u = cpu ?? 0,
		v = gpu ?? 0;
	const wide = smooth((u - 28) / 40),
		tall = smooth((v - 32) / 40);
	const phase = mix(mix(Math.PI / 2, 0.52, wide), mix(0, 1.05, wide), tall);
	const rx = cpu == null ? 0 : 82 + 1.62 * u,
		ry = gpu == null ? 0 : 82 + 1.55 * v;
	for (let i = 0; i <= 160; i++) {
		const a = (i * tau) / 160;
		points.push(
			rx * mix(Math.sin(a + phase), Math.sin(2 * a + phase), tall),
			ry * mix(Math.sin(a), Math.sin(3 * a), wide)
		);
	}
	return points;
}
function gauge(p: Pen, alarm: Pen, x: number, y: number, r: number, pct: number | undefined) {
	if (pct == null) return;
	const end = tau * fraction(pct);
	p.arc(x, y, r, tau, 0.2);
	p.arc(x, y, r, end, 0.87, 3);
	const [u, v] = polar(x, y, r, end);
	p.dot(u, v, 4);
	if (pct >= 90) alarm.arc(x, y, r + 8, end, 1, 3);
}
export function scope(p: Pen, alarm: Pen, s: Readings, x: number) {
	for (let i = -10; i <= 10; i++) {
		const d = i * 25,
			r = i % 5 ? 4 : 9;
		p.path([x + d, 400 - r, x + d, 400 + r], 0.32);
		p.path([x - r, 400 + d, x + r, 400 + d], 0.32);
	}
	p.path([x - 256, 400, x + 256, 400], 0.2);
	p.path([x, 144, x, 656], 0.2);
	for (const dx of [-1, 1])
		for (const dy of [-1, 1]) {
			const u = x + dx * 256,
				v = 400 + dy * 256;
			p.path([u - dx * 25, v, u, v, u, v - dy * 25], 0.5);
		}
	gauge(p, alarm, x, 400, 265, s.memory);
}

export function turbine(p: Pen, trace: Pen, alarm: Pen, s: Readings, x: number, large: boolean) {
	ticks(p, x, 400, 281, large ? 100 : 50);
	gauge(p, alarm, x, 400, 264, s.gpu);
	gauge(p, alarm, x, 400, 97, s.memory);
	const pitch = tau / s.threads.length;
	s.threads.forEach((row, j) => {
		const load = fraction(row.at(-1)!);
		const blade = (f: number) => {
			const points = [];
			for (let i = 0; i <= 20; i++) {
				const q = i / 20;
				const r = 109 + q * (42 + load * 91 - f * 9);
				const twist = 0.98 * (1 - (1 - q) ** 1.55) * (0.58 + 0.42 * load);
				points.push(...polar(x, 400, r, j * pitch + twist - f * pitch * (0.81 - 0.66 * q * q)));
			}
			return points;
		};
		const a = blade(0);
		// Only the tips leave trails. The blades can stay with the fixed artwork.
		p.path(a, 0.88, 2.3);
		trace.dot(a[40], a[41], 2.7);
		if (large || pitch > 0.24) {
			const b = blade(1);
			p.path(b, 0.48);
			p.path([a[40], a[41], b[40], b[41]]);
			if (large && pitch > 0.24) for (const f of [0.25, 0.5, 0.75]) p.path(blade(f), 0.26, 1.4);
		}
	});
}

// Preserve each sample's time slot. A missing rate breaks the line without poisoning its scale.
function networkTrace(
	p: Pen,
	values: number[],
	point: (age: number, fraction: number) => number[],
	rail = false
) {
	const max = Math.max(1, ...values.filter(Number.isFinite));
	let points: number[] = [];
	for (const [i, value] of values.entries()) {
		if (!Number.isFinite(value)) continue;
		const [x, y] = point(values.length - 1 - i, value / max);
		points.push(x, y);
		if (!Number.isFinite(values[i + 1])) {
			if (points.length > 2) p.path(points, rail ? 0.9 : 0.8, rail ? 2.5 : 1.8);
			p.dot(x, y, rail ? 5 : 3);
			points = [];
		}
	}
}

export function flow(p: Pen, values: number[], x: number, y: number, w: number, h: number) {
	if (!values.length) return;
	p.path([x, y, x + w, y], 0.23);
	networkTrace(p, values, (age, load) => [x + w * (1 - age / 8), y - h * load]);
}

// The front edge is independent of the mesh. The dotted scale at the sides stays fixed
// even when the whole ridge lies flat on the pedestal or against the ceiling.
export function terrain(p: Pen, trace: Pen, s: Readings, width: number) {
	const n = s.threads.length;
	const dx = 705 / Math.max(1, n - 1);
	const base = (z: number) =>
		s.total && s.pedestal.length > z ? (60 * s.pedestal.at(-1 - z)!) / s.total : 0;
	const point = (i: number, z: number, lift: number) => [
		174 + i * dx + 17 * z,
		570 + i * dx * 0.075 - 14 * z - lift
	];
	if (n) {
		const depth = Math.min(8, ...s.threads.map((h) => h.length - 1));
		const ridge = (i: number, z: number) => point(i, z, base(z) + 1.36 * s.threads[i].at(-1 - z)!);
		for (let z = depth; z >= 0; z--) {
			const row = s.threads.flatMap((_, i) => ridge(i, z));
			if (z) p.path(row, 0.48 - z * 0.042, 1.6);
			else trace.path(row, 1, 3);
		}
		for (const i of [0, n - 1]) {
			p.path([...point(i, 0, 0), ...point(i, depth, 0), ...point(i, depth, base(depth))], 0.33);
			for (let j = 0; j <= 4; j++) {
				const [x, y] = point(i, 0, base(0) + j * 34);
				p.path([x - 7, y, x + 7, y], 0.55);
			}
		}
		p.path([...point(0, 0, 0), ...point(n - 1, 0, 0)], 0.54);
		p.path([...point(0, 0, base(0)), ...point(n - 1, 0, base(0))], 0.68);
		const skip = Math.ceil(46 / dx);
		for (let i = 0; i < n; i++) {
			const [x, y] = ridge(i, 0);
			p.dot(x, y, n > 32 ? 2 : 3.5);
			p.path([...point(i, 0, 0), ...point(i, 0, base(0)), x, y], 0.31, 1.4);
			if (depth && i % Math.ceil(12 / dx) === 0)
				p.path(Array.from({ length: depth + 1 }, (_, z) => ridge(i, z)).flat(), 0.26, 1.35);
			if (width >= LARGE_WIDTH && i % skip === 0)
				p.label(
					String(Math.round(s.threads[i].at(-1)!)),
					x,
					point(i, 0, -34)[1],
					16,
					0.9,
					'center'
				);
		}
	}
	for (const [side, rates] of [s.rx, s.tx].entries()) {
		if (!rates.length) continue;
		const x = side ? 964 : 67;
		networkTrace(p, rates, (age, load) => [x + age * 17, 590 - age * 14 - load * 131], true);
		p.label(side ? '↑' : '↓', x, 639, width >= LARGE_WIDTH ? 24 : 50, 0.9, 'center');
	}
}
