import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { SensorState } from '../../core/telemetry';
import Bluetooth from './Bluetooth';

const devices = (value: unknown): Record<string, SensorState> => ({
	devices: { value: { kind: 'json', value }, history: [] }
});
const list = devices([
	{ name: 'Mouse', battery: 15, connected: true },
	{ name: 'Buds', battery: 87, connected: false }
]);

it('shows each device, warns about an empty one and dims one that is off', () => {
	const { container } = render(<Bluetooth sensors={list} color="red" />);
	const rows = [...container.querySelectorAll('.bt-row')];
	expect(rows.map((r) => r.textContent)).toEqual(['Mouse15%', 'Buds87%']);
	expect(rows.map((r) => r.getAttribute('data-level'))).toEqual(['low', null]);
	expect(rows.map((r) => r.hasAttribute('data-off'))).toEqual([false, true]);
	expect(rows[1].getAttribute('title')).toBe('Buds: not connected');
});

it('can leave out what is not connected', () => {
	const { container } = render(<Bluetooth sensors={list} showAll={false} />);
	expect(container.textContent).toBe('Mouse15%');
});

it('says why it is empty', () => {
	const { container, rerender } = render(<Bluetooth />);
	expect(container.textContent).toBe('Reading devices…');
	rerender(<Bluetooth sensors={devices([])} />);
	expect(container.textContent).toBe('No Bluetooth device reports its battery');
});
