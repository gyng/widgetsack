import { STALE_AFTER_MS, type SensorState, type TelemetryHub } from '../core/telemetry';

// Only live usage ids. Studio's wildcard also delivers cpu.core.N.freq in MHz.
export function threadHistories(hub: TelemetryHub, select = (state: SensorState) => state.history) {
	const index = (id: string) => Number(id.slice('cpu.core.'.length));
	return hub
		.sensorIds({ freshWithinMs: STALE_AFTER_MS })
		.filter((id) => /^cpu\.core\.\d+$/.test(id))
		.sort((a, b) => index(a) - index(b))
		.map((id) => select(hub.sensor(id).getSnapshot()));
}
