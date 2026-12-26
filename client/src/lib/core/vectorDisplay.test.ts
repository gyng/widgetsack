import { expect, it } from 'vitest';
import { getMeta } from './widget';
import { decay, settings, readings, description, vectorHistory } from './vectorDisplay';
import { createTelemetryHub } from './telemetry';
import { setMessages } from './i18n';
import fr from '../../locales/fr.json';

it('describes thread loads on terrain and turbine and memory as well as bearing on radar', () => {
	const idle = readings({}, [[0]]);
	const busy = readings(
		{},
		Array.from({ length: 128 }, (_, i) => [5, i % 2 ? 90 : 70])
	);
	for (const display of ['terrain', 'turbine'] as const) {
		expect(description(display, idle)).toContain('1 thread at 0%');
		expect(description(display, busy)).toContain('128 threads, average load 80%, highest load 90%');
	}
	const jobs = [{ name: 'web.exe', pct: 4.5, bytes: 1536 }];
	expect(description('radar', { ...idle, jobs })).toContain(
		'web.exe uses 4.5% CPU and 1.5 KiB of memory'
	);
	expect(description('scope', { ...idle, jobs })).toBe('Phase scope, web.exe 4.5%');
});

it('announces the network upload rate in French without asking to import a file', () => {
	try {
		setMessages('fr', fr);
		expect(description('scope', { ...readings({}, []), up: 1024 ** 2 })).toContain(
			'Envoi 1.0 MiB/s'
		);
	} finally {
		setMessages('en', {});
	}
});

it('keeps jobs for compact radar alone, including the default face', () => {
	const sensors = getMeta('vectordisplay')!.sensors!;
	for (const display of ['scope', 'terrain', 'turbine']) {
		expect(Object.values(sensors({ display }))).toEqual([
			'cpu.total',
			'gpu.util',
			'mem.used.bytes',
			'mem.total',
			'net.down',
			'net.up'
		]);
	}
	expect(sensors({ display: 'radar' }, { w: 250, h: 200 })).toHaveProperty('jobs', 'proc.list');
	expect(sensors({})).not.toHaveProperty('read');
});
it('keeps zero distinct from absent', () => {
	const meta = getMeta('vectordisplay')!;
	expect(meta.configFields!.map((f) => f.key)).toEqual([
		'display',
		'persistence',
		'phosphor',
		'lettering',
		'glass'
	]);
	const ids = meta.sensors!({});
	expect(ids).toMatchObject({
		jobs: 'proc.list',
		gpu: 'gpu.util',
		cpu: 'cpu.total',
		ram: 'mem.used.bytes',
		down: 'net.down'
	});
	const hub = createTelemetryHub();
	const job = { name: 'web', pct: 4.5, bytes: 124 };
	hub.ingestBatch([
		{ sensor: ids.cpu, ts_ms: 10, value: { kind: 'scalar', value: 0 } },
		{
			sensor: ids.jobs,
			ts_ms: 10,
			value: { kind: 'json', value: [job, null, {}, { ...job, pct: '4' }, { ...job, bytes: -1 }] }
		},
		{ sensor: ids.gpu, ts_ms: 10, value: { kind: 'scalar', value: NaN } }
	]);
	const data = readings(
		Object.fromEntries(Object.entries(ids).map(([key, id]) => [key, hub.sensor(id).getSnapshot()])),
		[]
	);
	expect(data.jobs).toEqual([job]);
	expect(description('radar', data)).toContain('CPU 0%');
	expect(description('radar', data)).not.toContain('GPU');
	expect(readings({}, []).jobs).toEqual([]);
});
it('gives only the scope pixel lettering unless overridden', () => {
	expect(
		['radar', 'scope', 'terrain', 'turbine'].map((display) => settings({ display }).lettering)
	).toEqual(['strokes', 'pixel', 'strokes', 'strokes']);
	expect(settings({ display: 'scope', lettering: 'strokes' }).lettering).toBe('strokes');
	expect(settings({ display: 'terrain', lettering: 'pixel' }).lettering).toBe('pixel');
});

it('describes the same quantities as the main readouts', () => {
	const state = (value: number) => ({
		value: { kind: 'scalar' as const, value },
		history: [value],
		historyTs: [1000]
	});
	const s = readings(
		{
			cpu: state(9),
			gpu: state(97),
			ram: state(1536),
			total: state(2048),
			down: state(1024),
			up: state(0)
		},
		[]
	);
	expect(description('scope', s)).toBe(
		'Phase scope, CPU 9%, GPU 97%, RAM 1.5 KiB, Download 1.0 KiB/s, Upload 0 B/s'
	);
	expect(s.memory).toBe(75);
	expect(s.clock).toMatch(/^\d\d:\d\d:\d\d$/);
	expect(description('terrain', readings({}, []))).toBe('Load terrain');
});

it('bounds vector history by both elapsed time and the number of slots', () => {
	const history = Array.from({ length: 10 }, (_, i) => i);
	const sampled = (period: number) =>
		vectorHistory({ value: null, history, historyTs: history.map((i) => i * period) });
	expect(sampled(900)).toEqual(history.slice(1));
	expect(sampled(1000)).toEqual(history.slice(1));
	expect(sampled(1100)).toEqual(history.slice(2));
	expect(sampled(3000)).toEqual(history.slice(7)); // a busy computer
	expect(sampled(4000)).toEqual([9]); // a pause
});

it('drops a disconnected GPU and ignores empty or invalid thread histories', () => {
	const cpu = { value: { kind: 'scalar' as const, value: 33 }, history: [33], historyTs: [6000] };
	const s = readings({ cpu, gpu: { ...cpu, historyTs: [1000] } }, [[], [NaN], [0]]);
	expect(s.gpu).toBeUndefined();
	expect(s.threads).toEqual([[0]]);
});

it('uses the tube defaults and cuts off the exposure completely', () => {
	expect(
		['radar', 'scope', 'terrain', 'turbine'].map((d) => settings({ display: d }).seconds)
	).toEqual([6, 1.5, 0.3, 0.65]);
	expect(settings({ persistence: '0', phosphor: 'P3' })).toMatchObject({
		seconds: 0,
		ink: '#ffc363'
	});
	expect(settings({ display: '?', persistence: -1, phosphor: '?' })).toEqual(settings({}));
	expect(decay(0, 0)).toBe(0);
	expect(decay(0.3, 0.3)).toBeCloseTo(0.05);
	expect(decay(11, 6)).toBe(0);
});
