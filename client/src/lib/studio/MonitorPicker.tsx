// Which monitor a page is about, beside its title; on the canvas, above the open screen.
import Select from '../widgets/Select';
import type { MonitorOption } from '../widgets/canvas/types';

export default function MonitorPicker({
	value,
	monitors,
	onChange
}: {
	value: string;
	monitors: readonly MonitorOption[];
	onChange: (key: string) => void;
}) {
	if (monitors.length < 2) return null;
	return (
		<div className="st-monitor">
			<Select
				menuMinWidth={320}
				wrapOptions
				value={value}
				options={monitors.map((m) => ({ value: m.key, label: m.label }))}
				onChange={onChange}
				aria-label="Monitor"
			/>
		</div>
	);
}
