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
	action = 'Configure',
	onConfigure
}: {
	hub: TelemetryHub;
	id: string;
	name: string;
	sensor: string;
	/** The button's text, where the group's name doesn't say what this sets up. */
	action?: string;
	onConfigure(id: string): void;
}) {
	const state = useSensor(hub, sensor);
	const raw = state.value?.kind === 'text' ? state.value.value : null;
	return (
		<div className="st-spread">
			<span className="st-mute" role="status">
				{raw ? statusDotFrom(raw).label : 'Setup status unknown'}
			</span>
			<Action
				title={`Configure ${name}`}
				aria-label={action === 'Configure' ? `Configure ${name}` : undefined}
				onClick={() => onConfigure(id)}
			>
				{action}
			</Action>
		</div>
	);
}
