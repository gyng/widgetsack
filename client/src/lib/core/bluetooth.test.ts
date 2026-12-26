import { expect, it } from 'vitest';
import { bluetoothDevices } from './bluetooth';

it('reads the devices, and nothing else', () => {
	const mouse = { name: 'Mouse', battery: 40, connected: true };
	expect(bluetoothDevices([mouse, null, { name: 'x' }, { ...mouse, battery: '9' }])).toEqual([
		mouse
	]);
	expect(bluetoothDevices(undefined)).toBeNull();
});
