import type { TelemetryHub } from '../core/telemetry';
import { Action } from '../studio/kit';
import { statusDotFrom } from './plugin';
import { useSensor } from './useSensor';
import './leftColumn.css';

export default function PalettePluginSetup({
	hub,
	id,
	name,
	sensor,
	onConfigure
}: {
	hub: TelemetryHub;
	id: string;
	name: string;
	sensor: string;
	onConfigure(id: string): void;
}) {
	const state = useSensor(hub, sensor);
	const raw = state.value?.kind === 'text' ? state.value.value : null;
	return (
		<div className="st-spread">
			<span className="st-mute" role="status">
				{raw ? statusDotFrom(raw).label : 'Setup status unknown'}
			</span>
			<Action aria-label={`Configure ${name}`} onClick={() => onConfigure(id)}>
				Configure
			</Action>
		</div>
	);
}
