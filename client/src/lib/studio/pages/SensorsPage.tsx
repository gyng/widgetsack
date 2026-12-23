// Sensors page: every known sensor and its live value, grouped by where it comes from.
import type { ComponentProps } from 'react';
import SensorList from '../../widgets/SensorList';
import { Head } from '../kit';

export type SensorsPageProps = Pick<
	ComponentProps<typeof SensorList>,
	'hub' | 'ids' | 'groupFor' | 'activityFor'
>;

export default function SensorsPage(props: SensorsPageProps) {
	return (
		<>
			<Head title="Sensors" />
			<SensorList {...props} filter />
		</>
	);
}
