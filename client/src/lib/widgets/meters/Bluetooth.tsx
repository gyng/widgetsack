// The battery of each Bluetooth device (presentational, props-only). What is not connected keeps the
// level it had last, dimmed.
import type { CSSProperties } from 'react';
import { bluetoothDevices, LOW_BATTERY } from '../../core/bluetooth';
import type { SensorState } from '../../core/telemetry';
import './Bluetooth.css';

type Props = { sensors?: Record<string, SensorState>; showAll?: boolean; color?: string };

export default function Bluetooth({ sensors = {}, showAll = true, color }: Props) {
	const value = sensors.devices?.value;
	const all = bluetoothDevices(value?.kind === 'json' ? value.value : null);
	const devices = all?.filter((d) => showAll || d.connected);
	const vars = color ? ({ '--bt-accent': color } as CSSProperties) : undefined;
	return (
		<div className="bluetooth np-bluetooth" style={vars}>
			{!devices?.length ? (
				<div className="bt-empty" data-part="empty">
					{devices ? 'No Bluetooth device reports its battery' : 'Reading devices…'}
				</div>
			) : (
				devices.map((d, i) => (
					<div
						key={i}
						className="bt-row"
						data-level={d.battery <= LOW_BATTERY ? 'low' : undefined}
						data-off={!d.connected || undefined}
						title={d.connected ? d.name : `${d.name}: not connected`}
						style={{ '--bt-pct': `${d.battery}%` } as CSSProperties}
					>
						<span className="bt-name">{d.name}</span>
						<span className="bt-bar">
							<span className="bt-fill" />
						</span>
						<span className="bt-value">{d.battery}%</span>
					</div>
				))
			)}
		</div>
	);
}
