import { useContext } from 'react';
import { displaySensorValue } from '../../core/sensorList';
import { TelemetryHubContext } from '../../widgets/telemetryContext';
import { useSensor } from '../../widgets/useSensor';

/** What a sensor reads now, so a pick can be checked without looking at the canvas. */
export default function Reading({ sensor }: { sensor: string }) {
	const { value } = useSensor(useContext(TelemetryHubContext), sensor);
	return <>{value ? `Now ${displaySensorValue(sensor, value)}` : 'No reading yet'}</>;
}
