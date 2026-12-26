import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigField } from '../../core/widget';
import Inspector from '../../widgets/Inspector';

vi.mock('../../ddc/monitors', () => ({
	listMonitorInputs: vi.fn().mockResolvedValue([]),
	setMonitorInput: vi.fn().mockResolvedValue(true)
}));

vi.mock('../../widgets/plugins/weather-commands', () => ({
	findPlaces: async () => [
		{ name: 'Tokyo', area: 'Japan', latitude: 35.6895, longitude: 139.69171 }
	]
}));

vi.mock('../../widgets/menuBarImage', () => ({
	menuBarImage: async () => ({ image: 'data:image/png;base64,BB', tint: true })
}));

const onOp = vi.fn();
// oxlint-disable-next-line typescript/no-explicit-any -- the value's shape depends on the field
const patched = (): Record<string, any> => {
	const { key, value } = onOp.mock.lastCall![0];
	return { [key]: value };
};
const pick = (name: string, option: string) => {
	fireEvent.click(screen.getByRole('combobox', { name }));
	fireEvent.click(screen.getByText(option, { selector: '.np-select-opt-label' }));
};
type Extra = Partial<React.ComponentProps<typeof Inspector>>;
const ui = (
	field: ConfigField | ConfigField[],
	config: Record<string, unknown> = {},
	extra: Extra = {}
) => (
	<Inspector
		widget={{ id: 'w1', type: 'gauge', rect: { x: 0, y: 0, w: 1, h: 1 }, config }}
		configFields={[field].flat()}
		onOp={onOp}
		{...extra}
	/>
);
const show = (...args: Parameters<typeof ui>) => render(ui(...args));

beforeEach(() => {
	onOp.mockReset();
	localStorage.clear();
});

it('edits the readings of a Readings widget', () => {
	show({ key: 'rows', label: 'Rows', kind: 'readings' }, { rows: [{ id: 'a', show: 'cores' }] });
	fireEvent.click(screen.getByRole('button', { name: /^CPU cores/ }));
	fireEvent.click(screen.getByRole('button', { name: 'Remove reading' }));
	expect(patched()).toEqual({ rows: [] });
});

it('edits the items of an App Launcher', async () => {
	show(
		{ key: 'items', label: 'Items', kind: 'launcher' },
		{ items: [{ id: 'a', name: 'Files', target: 'explorer' }] }
	);
	fireEvent.click(screen.getByRole('button', { name: 'Files' }));
	fireEvent.click(screen.getByRole('button', { name: 'Remove item' }));
	expect(patched()).toEqual({ items: [] });
	expect(await screen.findByText(/could not be listed/)).toBeVisible();
});

it('shows the icon of a widget, takes a new one, and goes back to the usual one', async () => {
	const field: ConfigField = { key: 'iconOn', label: 'icon', kind: 'icon', default: '' };
	show(field, { iconOn: 'data:image/png;base64,AA' });
	expect(screen.getByRole('button', { name: 'Upload icon' })).toHaveTextContent('Change…');
	const file = new File(['x'], 'cup.png');
	fireEvent.change(screen.getByLabelText('icon: file'), { target: { files: [file] } });
	await vi.waitFor(() => expect(patched()).toEqual({ iconOn: 'data:image/png;base64,BB' }));
	fireEvent.click(screen.getByRole('button', { name: 'Reset icon' }));
	expect(patched()).toEqual({ iconOn: '' });
});

it('edits a list of sensors as the text it is stored as', () => {
	show(
		{ key: 'ids', label: 'sensors', kind: 'sensors', max: 8 },
		{ ids: 'cpu.total,gpu.util' },
		{ sensors: ['cpu.total'] }
	);
	fireEvent.click(screen.getByRole('button', { name: /^CPU/ }));
	fireEvent.click(screen.getByRole('button', { name: 'Remove sensor' }));
	expect(patched()).toEqual({ ids: 'gpu.util' });
});

describe('typed fields', () => {
	it.each([
		['text', { key: 'k', label: 'label', kind: 'text' }, 'CPU', 'CPU'],
		['multiline', { key: 'k', label: 'label', kind: 'text', multiline: true }, 'a\nb', 'a\nb'],
		['number', { key: 'k', label: 'label', kind: 'number' }, '42', 42]
	] as [string, ConfigField, string, unknown][])(
		'%s: writes each key press as one undo step, and clears to undefined',
		(_, field, typed, stored) => {
			show(field);
			const input = screen.getByLabelText('label');
			fireEvent.input(input, { target: { value: typed } });
			expect(onOp).toHaveBeenLastCalledWith({
				op: 'setConfig',
				id: 'w1',
				key: 'k',
				value: stored,
				coalesce: 'setConfig:w1:k'
			});
			fireEvent.input(input, { target: { value: '' } });
			expect(patched()).toEqual({ k: undefined });
		}
	);
});

it('writes a color on blur, from the swatch at once, and clears it', () => {
	show({ key: 'color', label: 'colour', kind: 'color' }, { color: '#f00' });
	const text = screen.getByRole('textbox', { name: 'colour' });
	fireEvent.change(text, { target: { value: 'gold' } });
	expect(onOp).not.toHaveBeenCalled();
	fireEvent.blur(text);
	expect(patched()).toEqual({ color: 'gold' });
	fireEvent.change(screen.getByLabelText('colour swatch'), { target: { value: '#0000ff' } });
	expect(patched()).toEqual({ color: '#0000ff' });
	fireEvent.click(screen.getByRole('button', { name: 'clear' }));
	expect(patched()).toEqual({ color: undefined });
});

it('writes a switch', () => {
	show({ key: 'fill', label: 'fill', kind: 'toggle' }, { fill: false });
	fireEvent.click(screen.getByRole('checkbox', { name: 'fill' }));
	expect(patched()).toEqual({ fill: true });
});

describe('choices', () => {
	it('shows the effective default until one is picked', () => {
		show({ key: 'v', label: 'volume', kind: 'select', options: ['off', 'system'], default: 'off' });
		expect(screen.getByRole('combobox', { name: 'volume' })).toHaveTextContent('(default)');
		pick('volume', 'System');
		expect(patched()).toEqual({ v: 'system' });
	});

	it.each([
		['audioOutputs', 'System default'],
		['microphones', 'System default'],
		['displayNames', 'Primary monitor']
	] as const)('lists the %s of this computer after "%s"', (catalog, none) => {
		show(
			{ key: 'd', label: 'device', kind: 'select', options: [], catalog },
			{},
			{ [catalog]: [{ id: 'one', name: 'First' }] }
		);
		fireEvent.click(screen.getByRole('combobox', { name: 'device' }));
		expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([none, 'First']);
		fireEvent.click(screen.getByText('First', { selector: '.np-select-opt-label' }));
		expect(patched()).toEqual({ d: 'one' });
	});

	it('reads the layout of an old AI Usage widget and writes an explicit one', () => {
		const widget = {
			id: 'w1',
			type: 'aiusage',
			rect: { x: 0, y: 0, w: 1, h: 1 },
			config: { minimal: true }
		};
		const options = ['detailed', 'compact', 'minimal'];
		show({ key: 'layout', label: 'layout', kind: 'select', options }, {}, { widget });
		expect(screen.getByRole('combobox', { name: 'layout' })).toHaveTextContent('Minimal');
		pick('layout', 'Detailed');
		expect(patched()).toEqual({ layout: 'detailed' });
	});
});

describe('formulas', () => {
	const refs = () => document.querySelector('[data-refs]');
	const field = (result: 'number' | 'text'): ConfigField => ({
		key: 'k',
		label: 'value',
		kind: 'expr',
		result
	});
	const button = () => screen.getByRole('button', { name: 'Formula for value' });

	it('opens beside the setting it replaces, and writes each key press as one undo step', () => {
		const view = show(field('number'));
		expect(screen.queryByLabelText('value')).toBeNull();
		fireEvent.click(button());
		fireEvent.input(screen.getByLabelText('value'), { target: { value: 'a.b/2' } });
		expect(onOp).toHaveBeenLastCalledWith({
			op: 'setConfig',
			id: 'w1',
			key: 'k',
			value: 'a.b/2',
			coalesce: 'setConfig:w1:k'
		});
		fireEvent.input(screen.getByLabelText('value'), { target: { value: '' } });
		expect(patched()).toEqual({ k: undefined });
		fireEvent.click(button());
		expect(screen.queryByLabelText('value')).toBeNull();
		// One already in use is open, says it wins, and is removed by the same button.
		view.rerender(ui(field('number'), { k: '1 + 2' }));
		expect(screen.getByText('The formula below is used instead.')).toBeVisible();
		fireEvent.click(button());
		expect(patched()).toEqual({ k: undefined });
	});

	it('stands in for a plain setting too', () => {
		const min: ConfigField = { key: 'min', label: 'min', kind: 'number', min: 0, step: 5 };
		const expr: ConfigField = {
			key: 'minExpr',
			label: 'min (formula)',
			kind: 'expr',
			result: 'number',
			target: 'min'
		};
		show([min, expr]);
		expect(screen.getByLabelText('min')).toHaveAttribute('step', '5');
		fireEvent.click(screen.getByRole('button', { name: 'Formula for min' }));
		fireEvent.input(screen.getByLabelText('min (formula)'), { target: { value: '1' } });
		expect(patched()).toEqual({ minExpr: '1' });
	});

	it('names the sensors a formula reads and marks the unknown ones', () => {
		show(field('number'), { k: 'cpu.total + my.typo' }, { sensors: ['cpu.total'] });
		expect(refs()).toHaveTextContent('Reads cpu.total, my.typo (not found)');
		expect(refs()!.querySelector('[data-unknown]')).toHaveTextContent('my.typo');
		expect(screen.getByPlaceholderText('mem.used / 2')).toBeVisible();
	});

	it('reads the {parts} of a text template', () => {
		show(field('text'), { k: 'CPU {cpu.total}%' }, { sensors: ['cpu.total'] });
		expect(refs()).toHaveTextContent(/^Reads cpu\.total$/);
		expect(screen.getByPlaceholderText('CPU {round(cpu.total)}%')).toBeVisible();
	});

	it('says nothing without a sensor', () => {
		const view = show(field('number'));
		expect(refs()).toBeNull();
		view.rerender(ui(field('number'), { k: '1 + 2' }));
		expect(refs()).toBeNull();
	});
});

describe('editors with several controls', () => {
	it('edits an action list, offering only real Home Assistant entities', () => {
		show(
			{ key: 'actions', label: 'actions', kind: 'macro' },
			{},
			{ sensors: ['ha.light.desk', 'ha.light.desk.state', 'ha.status', 'cpu.total'] }
		);
		const editor = screen.getByRole('group', { name: 'actions' });
		expect(
			[...editor.querySelectorAll('#macro-entities option')].map((o) => o.getAttribute('value'))
		).toEqual(['light.desk']);
		fireEvent.click(within(editor).getByRole('button', { name: 'Home Assistant' }));
		expect(patched()).toEqual({ actions: [{ domain: '', service: '' }] });
	});

	it('edits AI Usage providers', () => {
		show({ key: 'providers', label: 'providers', kind: 'usageProviders' });
		fireEvent.click(screen.getByRole('button', { name: 'Codex' }));
		fireEvent.click(screen.getByRole('checkbox', { name: 'Enabled' }));
		expect(patched().providers[0]).toMatchObject({ label: 'Codex', enabled: false });
	});

	it('finds a place by name and keeps its position', async () => {
		const field: ConfigField = { key: 'place', label: 'place', kind: 'place', default: '' };
		const view = show(field);
		fireEvent.change(screen.getByRole('textbox', { name: 'Place' }), {
			target: { value: 'Tokyo' }
		});
		fireEvent.click(screen.getByRole('button', { name: 'Find' }));
		fireEvent.click(await screen.findByText('Tokyo'));
		expect(patched()).toEqual({ place: '35.69,139.69 Tokyo' });
		view.rerender(ui(field, { place: '35.69,139.69 Tokyo' }));
		expect(screen.getByRole('textbox', { name: 'Place' })).toHaveValue('Tokyo');
		// Something an older or hand-written layout holds is shown as it is.
		view.rerender(ui(field, { place: 'Oslo' }));
		expect(screen.getByRole('textbox', { name: 'Place' })).toHaveValue('Oslo');
		fireEvent.click(screen.getByRole('button', { name: 'Reset place' }));
		expect(patched()).toEqual({ place: '' });
	});

	it('edits monitor inputs, by hand when none is found, and clears an empty list', async () => {
		const field: ConfigField = { key: 'sources', label: 'sources', kind: 'monitorSources' };
		const view = show(field);
		const manual = await screen.findByPlaceholderText('0x11=Desktop, 0x12=Switch');
		fireEvent.change(manual, { target: { value: '0x11=Desktop' } });
		expect(patched()).toEqual({ sources: '0x11=Desktop' });
		view.rerender(ui(field, { sources: '0x11=A' }));
		await screen.findByText('1 input');
		fireEvent.click(screen.getByRole('checkbox'));
		expect(patched()).toEqual({ sources: undefined });
		await act(async () => undefined);
	});
});

describe('reset', () => {
	it.each([
		[{ key: 'k', label: 'style', kind: 'select', options: ['arc'], default: 'arc' }, 'x', 'arc'],
		[{ key: 'k', label: 'style', kind: 'toggle', default: false }, true, false],
		[{ key: 'k', label: 'style', kind: 'macro', default: [] }, [{ domain: 'a', service: 'b' }], []]
	] as [ConfigField, unknown, unknown][])('restores the default of %o', (field, value, initial) => {
		const view = show(field, { k: value });
		fireEvent.click(screen.getByRole('button', { name: 'Reset style' }));
		expect(patched()).toEqual({ k: initial });
		view.rerender(ui(field, { k: initial }));
		expect(screen.queryByRole('button', { name: 'Reset style' })).toBeNull();
	});

	it('uses the default of the widget type, and is absent when there is none', () => {
		const view = show({ key: 'max', label: 'max', kind: 'number' }, { max: 5 });
		fireEvent.click(screen.getByRole('button', { name: 'Reset max' }));
		expect(patched()).toEqual({ max: 100 });
		view.rerender(ui({ key: 'nothing', label: 'max', kind: 'text' }, { nothing: 'x' }));
		expect(screen.queryByRole('button', { name: 'Reset max' })).toBeNull();
	});
});

describe('explanations', () => {
	const toggle: ConfigField = {
		key: 'k',
		label: 'sandbox',
		kind: 'toggle',
		help: 'isolates the page',
		details: 'Turn off only for a trusted page.'
	};
	const text = 'Isolates the page Turn off only for a trusted page.';

	it('are a tooltip until asked for, and then stay on', () => {
		const view = show(toggle);
		expect(screen.getByTitle(text)).toBeVisible();
		expect(screen.queryByText(text)).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: 'More' }));
		fireEvent.click(screen.getByRole('menuitem', { name: 'Explain settings' }));
		expect(screen.getByText(text)).toBeVisible();
		view.unmount();
		show({ key: 'k', label: 'actions', kind: 'macro', help: 'runs on press' });
		expect(screen.getByText('Runs on press')).toBeVisible();
	});

	it('explain a formula too', () => {
		localStorage.setItem('widgetsack.studio.sections', '{"Help":true}');
		show(
			{ key: 'k', label: 'value', kind: 'expr', result: 'number', help: 'replaces the sensor' },
			{ k: '1' }
		);
		expect(screen.getByText('Replaces the sensor')).toBeVisible();
	});

	it('are not offered when no setting has one', () => {
		show({ key: 'k', label: 'plain', kind: 'text' });
		fireEvent.click(screen.getByRole('button', { name: 'More' }));
		expect(screen.queryByRole('menuitem', { name: 'Explain settings' })).toBeNull();
	});
});

it('marks a changed setting, whichever control it uses', () => {
	const saved = (field: ConfigField) =>
		ui(
			field,
			{ k: 'new' },
			{
				baseWidget: {
					id: 'w1',
					type: 'gauge',
					rect: { x: 0, y: 0, w: 1, h: 1 },
					config: { k: 'old' }
				}
			}
		);
	const view = render(saved({ key: 'k', label: 'label', kind: 'text' }));
	expect(screen.getByLabelText('label').closest('[data-dirty="true"]')).not.toBeNull();
	view.rerender(saved({ key: 'k', label: 'actions', kind: 'macro' }));
	expect(screen.getByRole('heading', { name: 'Actions •' })).toBeVisible();
});
