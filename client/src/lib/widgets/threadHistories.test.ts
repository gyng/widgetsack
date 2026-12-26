import { expect, it } from 'vitest';
import { createTelemetryHub } from '../core/telemetry';
import { threadHistories } from './threadHistories';
import { readings, vectorHistory } from '../core/vectorDisplay';

it('starts a new terrain after a pause without shortening the CPU widget history', () => {
	const hub = createTelemetryHub();
	for (const ts_ms of [1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 68000, 69000])
		for (const sensor of ['cpu.core.0', 'mem.used.bytes', 'net.down'])
			hub.ingest({ sensor, ts_ms, value: { kind: 'scalar', value: ts_ms / 1000 } });
	const s = readings(
		{
			ram: hub.sensor('mem.used.bytes').getSnapshot(),
			down: hub.sensor('net.down').getSnapshot()
		},
		threadHistories(hub, vectorHistory)
	);
	expect(s.threads).toEqual([[68, 69]]);
	expect(s.pedestal).toEqual([68, 69]);
	expect(s.rx).toEqual([68, 69]);
	expect(threadHistories(hub)[0]).toHaveLength(10);
});

it('orders recent threads by index and leaves out clocks and retired threads', () => {
	const hub = createTelemetryHub();
	for (const [id, ts_ms, value] of [
		['10', 5000, 84],
		['2', 5000, 31],
		['2.freq', 5000, 4600],
		['1', 1, 9]
	] as const) {
		hub.ingest({ sensor: 'cpu.core.' + id, ts_ms, value: { kind: 'scalar', value } });
	}
	expect(threadHistories(hub)).toEqual([[31], [84]]);
	expect(hub.activeSensorIds()).toEqual([]);
});
