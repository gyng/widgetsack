import { STALE_AFTER_MS, type TelemetryHub } from '../core/telemetry';

// Only live usage ids. Studio's wildcard also delivers cpu.core.N.freq in MHz.
export function threadHistories(hub: TelemetryHub) {
	const index = (id: string) => Number(id.slice('cpu.core.'.length));
	return hub
		.sensorIds({ freshWithinMs: STALE_AFTER_MS })
		.filter((id) => /^cpu\.core\.\d+$/.test(id))
		.sort((a, b) => index(a) - index(b))
		.map((id) => hub.sensor(id).getSnapshot().history);
}
