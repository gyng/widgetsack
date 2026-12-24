import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import SensorsEditor from './SensorsEditor';

const changed = vi.fn<(value: string) => void>();
const options = ['cpu.total', 'net.down', 'mem.used'].map((id) => ({ value: id, label: id }));

function Editor({ initial, max = 3 }: { initial: string; max?: number }) {
	const [value, setValue] = useState(initial);
	return (
		<SensorsEditor
			value={value}
			max={max}
			options={options}
			onChange={(next) => {
				changed(next);
				setValue(next);
			}}
		/>
	);
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const choices = () =>
	screen.getAllByRole('option').map((option) => option.textContent?.replace(/\s+/g, ''));

beforeEach(() => changed.mockClear());

it('edits the text a widget already has, one sensor at a time', () => {
	render(<Editor initial=" cpu.total , net.down " />);
	expect(screen.getByRole('list', { name: 'Sensors' })).toBeVisible();

	click(/^CPU —/);
	// Only the sensor: looks and limits belong to Readings.
	expect(screen.queryByLabelText('Show as')).toBeNull();
	expect(screen.queryByLabelText('Reading label')).toBeNull();
	click('Move sensor down');
	expect(changed).toHaveBeenLastCalledWith('net.down,cpu.total');
	expect(screen.getByRole('button', { name: /^CPU —/ })).toHaveAttribute('aria-expanded', 'true');

	// Any id can be typed, and the sensor stays open while it changes.
	const sensor = screen.getByRole('combobox', { name: 'Sensor' });
	fireEvent.change(sensor, { target: { value: 'ha.sensor.desk' } });
	fireEvent.blur(sensor);
	expect(changed).toHaveBeenLastCalledWith('net.down,ha.sensor.desk');
	expect(screen.getByRole('button', { name: 'Remove sensor' })).toBeVisible();
	click('Remove sensor');
	expect(changed).toHaveBeenLastCalledWith('net.down');
});

it('offers sensors that are not in the list yet, up to the most a widget draws', () => {
	render(<Editor initial="cpu.total" max={2} />);
	fireEvent.click(screen.getByRole('combobox', { name: 'Add a sensor' }));
	expect(choices().join()).not.toMatch(/cpu|Blank|threads/);
	fireEvent.click(screen.getByText('mem.used', { selector: '.np-select-opt-label' }));
	expect(changed).toHaveBeenLastCalledWith('cpu.total,mem.used');
	expect(screen.getByRole('combobox', { name: 'Add a sensor' })).toBeDisabled();
	expect(screen.getByPlaceholderText('At most 2 sensors')).toBeVisible();
});

it('drops a sensor that is cleared, and says when there are none', () => {
	render(<Editor initial="cpu.total" />);
	click(/^CPU —/);
	const sensor = screen.getByRole('combobox', { name: 'Sensor' });
	fireEvent.change(sensor, { target: { value: '' } });
	fireEvent.blur(sensor);
	expect(changed).toHaveBeenLastCalledWith('');
	expect(screen.getByText('No sensors yet. Add one below.')).toBeVisible();
});
