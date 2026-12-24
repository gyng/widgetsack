// A short list of sensors, kept as the comma-separated text the widget has always stored. It is the
// readings editor with nothing but a sensor to choose.
import { useState } from 'react';
import { sensorList } from '../../core/sensorList';
import type { SelectOption } from '../../widgets/Select';
import ReadingsEditor from './ReadingsEditor';

export default function SensorsEditor({
	value,
	max,
	options,
	onChange
}: {
	value: string;
	max: number;
	options: SelectOption[];
	onChange: (value: string) => void;
}) {
	// The text has no ids. Remembering them keeps the open sensor open as it moves or changes.
	const [ids] = useState(() => new Map<string, string>());
	const sensors = sensorList(value, max);
	return (
		<ReadingsEditor
			only="sensor"
			max={max}
			value={sensors.map((sensor) => ({ id: ids.get(sensor), sensor, show: 'graph' }))}
			options={options}
			onChange={(rows) => {
				for (const { id, sensor } of rows) if (sensor) ids.set(sensor, id);
				onChange(rows.flatMap(({ sensor }) => sensor ?? []).join(','));
			}}
		/>
	);
}
