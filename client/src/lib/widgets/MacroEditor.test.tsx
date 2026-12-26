import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import MacroEditor from './MacroEditor';
import type { Macro } from '../core/macro';

describe('MacroEditor', () => {
	it('shows an empty hint and adds an action of each kind', () => {
		const onChange = vi.fn();
		const { getByText } = render(<MacroEditor value={[]} onChange={onChange} />);
		expect(() => getByText(/does nothing until you add one/)).not.toThrow();
		fireEvent.click(getByText('Home Assistant'));
		expect(onChange).toHaveBeenLastCalledWith([{ domain: '', service: '' }]);
		fireEvent.click(getByText('Open something'));
		expect(onChange).toHaveBeenLastCalledWith([{ domain: 'open', service: 'target' }]);
		fireEvent.click(getByText('Control media'));
		expect(onChange).toHaveBeenLastCalledWith([{ domain: 'media', service: 'playpause' }]);
	});

	it('asks only what to open', () => {
		const onChange = vi.fn();
		const { getByLabelText, queryByLabelText } = render(
			<MacroEditor value={[{ domain: 'open', service: 'target' }]} onChange={onChange} />
		);
		expect(queryByLabelText('Service')).toBeNull();
		fireEvent.change(getByLabelText('Open'), { target: { value: 'notepad' } });
		expect(onChange).toHaveBeenCalledWith([
			{ domain: 'open', service: 'target', data: { target: 'notepad' } }
		]);
	});

	it('offers what media can do', () => {
		const onChange = vi.fn();
		const { getByLabelText, getByText } = render(
			<MacroEditor value={[{ domain: 'media', service: 'playpause' }]} onChange={onChange} />
		);
		fireEvent.click(getByLabelText('Media'));
		fireEvent.click(getByText('Next track'));
		expect(onChange).toHaveBeenCalledWith([{ domain: 'media', service: 'next' }]);
	});

	it('edits the domain and service of a row', () => {
		const onChange = vi.fn();
		const value: Macro = [{ domain: 'light', service: 'toggle' }];
		const { getByPlaceholderText } = render(<MacroEditor value={value} onChange={onChange} />);
		fireEvent.change(getByPlaceholderText('domain'), { target: { value: 'switch' } });
		expect(onChange).toHaveBeenLastCalledWith([{ domain: 'switch', service: 'toggle' }]);
		fireEvent.change(getByPlaceholderText('service'), { target: { value: 'turn_on' } });
		expect(onChange).toHaveBeenLastCalledWith([{ domain: 'light', service: 'turn_on' }]);
	});

	it('commits a JSON data object on blur', () => {
		const onChange = vi.fn();
		const value: Macro = [{ domain: 'light', service: 'toggle' }];
		const { getByLabelText } = render(<MacroEditor value={value} onChange={onChange} />);
		const data = getByLabelText('Extra data (JSON)');
		fireEvent.change(data, { target: { value: '{"entity_id":"light.kitchen"}' } });
		fireEvent.blur(data);
		expect(onChange).toHaveBeenCalledWith([
			{ domain: 'light', service: 'toggle', data: { entity_id: 'light.kitchen' } }
		]);
	});

	it('flags invalid JSON data and does not commit it', () => {
		const onChange = vi.fn();
		const value: Macro = [{ domain: 'light', service: 'toggle' }];
		const { getByLabelText } = render(<MacroEditor value={value} onChange={onChange} />);
		const data = getByLabelText('Extra data (JSON)');
		fireEvent.change(data, { target: { value: '{not json' } });
		fireEvent.blur(data);
		expect(onChange).not.toHaveBeenCalled();
		expect(data).toHaveAttribute('aria-invalid', 'true');
	});

	it('clears data when the JSON field is emptied (committing undefined)', () => {
		const onChange = vi.fn();
		const value: Macro = [{ domain: 'light', service: 'toggle', data: { brightness_pct: 60 } }];
		const { getByLabelText } = render(<MacroEditor value={value} onChange={onChange} />);
		const data = getByLabelText('Extra data (JSON)') as HTMLInputElement;
		// Seeds from props, then user clears it.
		expect(data.value).toBe('{"brightness_pct":60}');
		fireEvent.change(data, { target: { value: '   ' } });
		fireEvent.blur(data);
		expect(onChange).toHaveBeenCalledWith([
			{ domain: 'light', service: 'toggle', data: undefined }
		]);
		expect(data).toHaveAttribute('aria-invalid', 'false');
	});

	it('flags valid JSON that is not a plain object (array) and does not commit it', () => {
		const onChange = vi.fn();
		const value: Macro = [{ domain: 'light', service: 'toggle' }];
		const { getByLabelText } = render(<MacroEditor value={value} onChange={onChange} />);
		const data = getByLabelText('Extra data (JSON)');
		fireEvent.change(data, { target: { value: '[1,2,3]' } });
		fireEvent.blur(data);
		expect(onChange).not.toHaveBeenCalled();
		expect(data).toHaveAttribute('aria-invalid', 'true');
	});

	it('flags valid JSON that is a non-object scalar (number) and does not commit it', () => {
		const onChange = vi.fn();
		const value: Macro = [{ domain: 'light', service: 'toggle' }];
		const { getByLabelText } = render(<MacroEditor value={value} onChange={onChange} />);
		const data = getByLabelText('Extra data (JSON)');
		fireEvent.change(data, { target: { value: '42' } });
		fireEvent.blur(data);
		expect(onChange).not.toHaveBeenCalled();
		expect(data).toHaveAttribute('aria-invalid', 'true');
	});

	it('tolerates a null value (treated as an empty macro)', () => {
		// `value ?? []` guard — defensive for a config field that was never set.
		const onChange = vi.fn();
		const { getByText, queryByText } = render(
			<MacroEditor value={null as unknown as Macro} onChange={onChange} />
		);
		expect(queryByText(/does nothing until you add one/)).not.toBeNull();
		fireEvent.click(getByText('Home Assistant'));
		expect(onChange).toHaveBeenCalledWith([{ domain: '', service: '' }]);
	});

	it('removes a row', () => {
		const onChange = vi.fn();
		const value: Macro = [
			{ domain: 'light', service: 'toggle' },
			{ domain: 'media', service: 'pause' }
		];
		const { getAllByLabelText } = render(<MacroEditor value={value} onChange={onChange} />);
		fireEvent.click(getAllByLabelText('Remove action')[0]);
		expect(onChange).toHaveBeenCalledWith([{ domain: 'media', service: 'pause' }]);
	});

	it('reorders rows (move down), with the ends disabled', () => {
		const onChange = vi.fn();
		const value: Macro = [
			{ domain: 'light', service: 'toggle' },
			{ domain: 'media', service: 'pause' }
		];
		const { getAllByTitle } = render(<MacroEditor value={value} onChange={onChange} />);
		const up = getAllByTitle('Move up') as HTMLButtonElement[];
		const down = getAllByTitle('Move down') as HTMLButtonElement[];
		expect(up[0].disabled).toBe(true); // first row can't move up
		expect(down[1].disabled).toBe(true); // last row can't move down
		fireEvent.click(down[0]);
		expect(onChange).toHaveBeenCalledWith([
			{ domain: 'media', service: 'pause' },
			{ domain: 'light', service: 'toggle' }
		]);
	});

	it('reorders rows (move up) from the second row', () => {
		const onChange = vi.fn();
		const value: Macro = [
			{ domain: 'light', service: 'toggle' },
			{ domain: 'media', service: 'pause' }
		];
		const { getAllByTitle } = render(<MacroEditor value={value} onChange={onChange} />);
		const up = getAllByTitle('Move up') as HTMLButtonElement[];
		expect(up[1].disabled).toBe(false); // second row CAN move up
		fireEvent.click(up[1]);
		expect(onChange).toHaveBeenCalledWith([
			{ domain: 'media', service: 'pause' },
			{ domain: 'light', service: 'toggle' }
		]);
	});

	it('commits the entity picker into data.entity_id on blur', () => {
		const onChange = vi.fn();
		const value: Macro = [{ domain: 'light', service: 'toggle' }];
		const { getByLabelText } = render(
			<MacroEditor value={value} onChange={onChange} entities={['light.kitchen', 'light.lounge']} />
		);
		const entity = getByLabelText('Entity');
		fireEvent.change(entity, { target: { value: 'light.kitchen' } });
		fireEvent.blur(entity);
		expect(onChange).toHaveBeenCalledWith([
			{ domain: 'light', service: 'toggle', data: { entity_id: 'light.kitchen' } }
		]);
	});

	it('wires domain/service/entity datalists (autocomplete)', () => {
		const value: Macro = [{ domain: '', service: '' }];
		const { container, getByPlaceholderText } = render(
			<MacroEditor value={value} onChange={vi.fn()} entities={['light.kitchen']} />
		);
		expect(getByPlaceholderText('domain').getAttribute('list')).toBe('macro-domains');
		expect(getByPlaceholderText('service').getAttribute('list')).toBe('macro-services');
		expect(container.querySelector('#macro-entities option')?.getAttribute('value')).toBe(
			'light.kitchen'
		);
	});
});

it('commits only what changed, and follows data changed elsewhere', () => {
	const onChange = vi.fn();
	const at = (entity_id: string): Macro => [
		{ domain: 'light', service: 'toggle', data: { entity_id } }
	];
	const view = render(<MacroEditor value={at('light.a')} onChange={onChange} />);
	const [entity, data] = [/entity/i, 'Extra data (JSON)'].map((name) => view.getByLabelText(name));
	fireEvent.blur(entity);
	fireEvent.blur(data);
	expect(onChange).not.toHaveBeenCalled();
	view.rerender(<MacroEditor value={at('light.b')} onChange={onChange} />);
	expect(entity).toHaveValue('light.b');
	expect(data).toHaveValue('{"entity_id":"light.b"}');
});
