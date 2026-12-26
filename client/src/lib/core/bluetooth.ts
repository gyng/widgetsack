// The Bluetooth devices whose battery the computer knows. Mirrors `BluetoothDevice` in
// crates/telemetry/src/bluetooth.rs.

export type BluetoothDevice = { name: string; battery: number; connected: boolean };

export const LOW_BATTERY = 20;

/** The devices in a `bluetooth.devices` reading; null until one has come. */
export function bluetoothDevices(value: unknown): BluetoothDevice[] | null {
	if (!Array.isArray(value)) return null;
	return value.filter(
		(d): d is BluetoothDevice =>
			!!d && typeof d.name === 'string' && typeof d.battery === 'number' && 'connected' in d
	);
}
