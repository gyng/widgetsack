import { useContext, useMemo } from 'react';
import { TelemetryHubContext } from './telemetryContext';
import { threadHistories } from './threadHistories';
import { readings, vectorHistory, type VectorConfig } from '../core/vectorDisplay';
import type { SensorStateMap } from './useSensorMap';
import VectorDisplay from './meters/VectorDisplay';

// The named map includes cpu.total, delivered in the same batch as all threads.
export default function VectorDisplayHost({
	sensors,
	...config
}: VectorConfig & { sensors: SensorStateMap }) {
	const hub = useContext(TelemetryHubContext);
	const data = useMemo(
		() =>
			readings(sensors, hub ? threadHistories(hub, vectorHistory) : [], hub?.lastSeen('proc.list')),
		[sensors, hub]
	);
	return <VectorDisplay {...config} data={data} />;
}
