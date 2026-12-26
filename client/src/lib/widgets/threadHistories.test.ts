import { expect, it } from 'vitest';
import { createTelemetryHub } from '../core/telemetry';
import { threadHistories } from './threadHistories';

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
