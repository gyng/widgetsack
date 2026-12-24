import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ConditionEditor from './ConditionEditor';
import type { Condition } from '../core/condition';

const CPU = { value: 'cpu.total', label: 'CPU load' };
const pick = (name: string, option: string) => {
	fireEvent.click(screen.getByRole('combobox', { name }));
	fireEvent.click(screen.getByText(option, { selector: '.np-select-opt-label' }));
};

describe('ConditionEditor', () => {
	it('starts a condition with an app, and clears it with Always', () => {
		const onChange = vi.fn();
		const { rerender } = render(<ConditionEditor onChange={onChange} />);
		pick('condition type', 'When an app is open');
		expect(onChange).toHaveBeenCalledWith({ kind: 'appOpen' });

		onChange.mockClear();
		rerender(<ConditionEditor value={{ kind: 'appOpen' }} onChange={onChange} />);
		pick('condition type', 'Always');
		expect(onChange).toHaveBeenCalledWith(undefined);
	});

	it('commits an exe match on blur (not per keystroke)', () => {
		const onChange = vi.fn();
		render(<ConditionEditor value={{ kind: 'appOpen' }} onChange={onChange} />);
		const exe = screen.getByLabelText('App');
		fireEvent.blur(exe); // left as it was: no undo step
		fireEvent.change(exe, { target: { value: 'spotify.exe' } });
		expect(onChange).not.toHaveBeenCalled();
		fireEvent.blur(exe);
		expect(onChange).toHaveBeenCalledWith({ kind: 'appOpen', matchExe: 'spotify.exe' });
	});

	it('clears the exe match to undefined when blurred empty', () => {
		const onChange = vi.fn();
		render(<ConditionEditor value={{ kind: 'appOpen', matchExe: 'x.exe' }} onChange={onChange} />);
		const exe = screen.getByLabelText('App');
		fireEvent.change(exe, { target: { value: '   ' } });
		fireEvent.blur(exe);
		expect(onChange).toHaveBeenCalledWith({ kind: 'appOpen', matchExe: undefined });
	});

	it('switching to a sensor condition seeds a sensor shape, keeping negate', () => {
		const onChange = vi.fn();
		const value: Condition = { kind: 'appOpen', matchExe: 'a.exe', negate: true };
		render(<ConditionEditor value={value} sensors={[CPU]} onChange={onChange} />);
		pick('condition type', 'By a sensor value');
		expect(onChange).toHaveBeenCalledWith({
			kind: 'sensor',
			sensorId: 'cpu.total',
			op: '>',
			value: '',
			negate: true
		});
	});

	it('switches from a sensor back to an app, keeping negate', () => {
		const onChange = vi.fn();
		const value: Condition = {
			kind: 'sensor',
			sensorId: 'cpu.total',
			op: '>',
			value: '80',
			negate: true
		};
		render(<ConditionEditor value={value} sensors={[CPU]} onChange={onChange} />);
		pick('condition type', 'When an app is open');
		expect(onChange).toHaveBeenCalledWith({ kind: 'appOpen', negate: true });
	});

	it('renders sensor fields and commits the value on blur', () => {
		const onChange = vi.fn();
		const value: Condition = { kind: 'sensor', sensorId: 'cpu.total', op: '>', value: '' };
		render(<ConditionEditor value={value} sensors={[CPU]} onChange={onChange} />);
		const val = screen.getByLabelText('Value');
		fireEvent.change(val, { target: { value: '80' } });
		fireEvent.blur(val);
		expect(onChange).toHaveBeenCalledWith({
			kind: 'sensor',
			sensorId: 'cpu.total',
			op: '>',
			value: '80'
		});
	});

	it('offers a sensor condition only when there is a sensor for it', () => {
		render(<ConditionEditor onChange={() => undefined} />);
		fireEvent.click(screen.getByRole('combobox', { name: 'condition type' }));
		expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
			'Always',
			'When an app is open'
		]);
	});

	it('commits a window-title match on blur, and clears it to undefined when emptied', () => {
		const onChange = vi.fn();
		const { rerender } = render(
			<ConditionEditor value={{ kind: 'appOpen' }} onChange={onChange} />
		);
		const title = screen.getByLabelText(/window title/i);
		fireEvent.change(title, { target: { value: '  YouTube  ' } });
		fireEvent.blur(title);
		expect(onChange).toHaveBeenCalledWith({ kind: 'appOpen', matchTitle: 'YouTube' });

		onChange.mockClear();
		rerender(
			<ConditionEditor value={{ kind: 'appOpen', matchTitle: 'YouTube' }} onChange={onChange} />
		);
		const title2 = screen.getByLabelText(/window title/i);
		fireEvent.change(title2, { target: { value: '   ' } });
		fireEvent.blur(title2);
		expect(onChange).toHaveBeenCalledWith({ kind: 'appOpen', matchTitle: undefined });
	});

	it('commits a window-class match on blur', () => {
		const onChange = vi.fn();
		render(<ConditionEditor value={{ kind: 'appOpen' }} onChange={onChange} />);
		const cls = screen.getByLabelText(/window class/i);
		fireEvent.change(cls, { target: { value: 'Chrome_WidgetWin_1' } });
		fireEvent.blur(cls);
		expect(onChange).toHaveBeenCalledWith({ kind: 'appOpen', matchClass: 'Chrome_WidgetWin_1' });

		onChange.mockClear();
		fireEvent.change(cls, { target: { value: '  ' } });
		fireEvent.blur(cls);
		expect(onChange).toHaveBeenCalledWith({ kind: 'appOpen', matchClass: undefined });
	});

	it('picks a sensor id and an operator', () => {
		const onChange = vi.fn();
		const value: Condition = { kind: 'sensor', sensorId: 'cpu.total', op: '>', value: '' };
		render(
			<ConditionEditor
				value={value}
				sensors={[CPU, { value: 'gpu.total', label: 'GPU load' }]}
				onChange={onChange}
			/>
		);
		pick('condition sensor', 'GPU load');
		expect(onChange).toHaveBeenCalledWith({ ...value, sensorId: 'gpu.total' });

		onChange.mockClear();
		pick('condition operator', 'At least');
		expect(onChange).toHaveBeenCalledWith({ ...value, op: '>=' });
	});

	it('toggles negate on, then off (clearing it to undefined)', () => {
		const onChange = vi.fn();
		const { rerender } = render(
			<ConditionEditor value={{ kind: 'appOpen', matchExe: 'a.exe' }} onChange={onChange} />
		);
		fireEvent.click(screen.getByRole('checkbox', { name: 'Hide instead' }));
		expect(onChange).toHaveBeenCalledWith({ kind: 'appOpen', matchExe: 'a.exe', negate: true });

		onChange.mockClear();
		rerender(
			<ConditionEditor
				value={{ kind: 'appOpen', matchExe: 'a.exe', negate: true }}
				onChange={onChange}
			/>
		);
		fireEvent.click(screen.getByRole('checkbox', { name: 'Hide instead' }));
		expect(onChange).toHaveBeenCalledWith({
			kind: 'appOpen',
			matchExe: 'a.exe',
			negate: undefined
		});
	});

	it('marks an unsaved change', () => {
		const { container } = render(<ConditionEditor onChange={() => undefined} dirty />);
		expect(container.querySelector('[data-dirty="true"]')).toHaveTextContent('Show');
	});
});
