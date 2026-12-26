import { expect, it } from 'vitest';
import { getMeta } from './widget';
import { decay, settings, readings, description } from './vectorDisplay';
import { createTelemetryHub } from './telemetry';

it('binds all four views to the same sources and keeps zero distinct from absent', () => {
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
