// Widgets, containers and groups in the properties column: which fields show, and the op each sends.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { container, group, leaf, type Container, type WidgetDef } from '../../core/layoutTree';
import { createWidget, type ConfigField } from '../../core/widget';
import { createTelemetryHub } from '../../core/telemetry';
import Inspector from '../../widgets/Inspector';
import { TelemetryHubContext } from '../../widgets/telemetryContext';
import { feed } from '../../widgets/testHub';

// CodeMirror never loads in happy-dom. This stand-in keeps the contract: the text arrives on blur.
vi.mock('../../widgets/CssEditor', () => ({
	default: (props: { value: string; ariaLabel: string; onBlur: (value: string) => void }) => (
		<textarea
			aria-label={props.ariaLabel}
			defaultValue={props.value}
			onBlur={(e) => props.onBlur(e.currentTarget.value)}
		/>
	)
}));

const onOp = vi.fn();
const last = () => onOp.mock.lastCall?.[0];
const Column = (props: React.ComponentProps<typeof Inspector>) => (
	<Inspector pane="configure" onOp={onOp} {...props} />
);
const type = (name: string | RegExp, value: string) =>
	fireEvent.input(screen.getByLabelText(name), { target: { value } });
const typeAndLeave = (name: string, value: string) => {
	const input = screen.getByLabelText(name);
	fireEvent.change(input, { target: { value } });
	fireEvent.blur(input);
};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const choose = (name: string) => {
	press('More');
	fireEvent.click(screen.getByRole('menuitem', { name }));
};
const pick = (name: string, option: string) => {
	fireEvent.click(screen.getByRole('combobox', { name }));
	fireEvent.click(screen.getByText(option, { selector: '.np-select-opt-label' }));
};
const dirty = (name: string) => !!screen.getByLabelText(name).closest('[data-dirty="true"]');

beforeEach(() => {
	onOp.mockReset();
	localStorage.clear();
	const open = ['Appearance', 'Visibility', 'Linked copies', 'Code'];
	localStorage.setItem(
		'widgetsack.studio.sections',
		JSON.stringify(Object.fromEntries(open.map((name) => [name, true])))
	);
});

const clock = { ...createWidget('clock', 'w1'), rect: { x: 1, y: 2, w: 160, h: 40 } };
const gauge = createWidget('gauge', 'w1');

describe('widget', () => {
	it('puts looks in their section, a formula with the sensor, and the rest under the title', () => {
		const fields: ConfigField[] = [
			{ key: 'label', label: 'title', kind: 'text', group: 'Data' },
			{ key: 'color', label: 'colour', kind: 'color', group: 'Appearance' },
			{ key: 'value', label: 'value', kind: 'expr', result: 'number', group: 'Appearance' },
			{ key: 'x', label: 'hidden', kind: 'text', showWhen: () => false }
		];
		render(<Column widget={gauge} configFields={fields} />);
		const section = (name: string) => screen.getByRole('textbox', { name }).closest('.st-section');
		expect(section('title')).toBeNull();
		expect(section('colour')).toHaveTextContent(/^Appearance/);
		press('Formula for value');
		expect(section('value')).toBeNull();
		expect(screen.getByRole('button', { name: 'Formula for value' })).toHaveAttribute(
			'aria-expanded',
			'true'
		);
		expect(screen.queryByLabelText('hidden')).toBeNull();
	});

	it('moves and resizes a free widget', () => {
		render(<Column widget={clock} placement="floating" />);
		type('x', '50');
		expect(last()).toEqual({
			op: 'patchWidget',
			id: 'w1',
			patch: { rect: { x: 50, y: 2, w: 160, h: 40 } },
			coalesce: 'patchWidget:w1:rect.x'
		});
		expect(screen.queryByRole('combobox', { name: /size along/ })).toBeNull();
		expect(screen.queryByLabelText('Margin all sides')).toBeNull();
	});

	it('sizes, aligns and spaces a widget in a container', () => {
		const view = render(<Column widget={clock} placement="flow" node={leaf(clock)} />);
		expect(screen.queryByLabelText('x')).toBeNull();
		type('w', '0');
		expect(last().patch.rect.w).toBe(1); // never too small to see
		onOp.mockClear();
		type('w', '');
		expect(onOp).not.toHaveBeenCalled();
		type('w', '80');
		expect(last().patch.rect.w).toBe(80);
		const size = 'size along the row / column';
		pick(size, 'Fill');
		expect(last()).toEqual({ op: 'setBasis', id: 'w1', basis: { fr: 1 } });
		pick(size, 'Fit content');
		expect(last()).toEqual({ op: 'setBasis', id: 'w1', basis: 'content' });
		pick('horizontal align', 'Center');
		expect(last()).toEqual({ op: 'setLeafAlign', id: 'w1', halign: 'center', valign: 'fill' });
		pick('vertical align', 'Middle');
		expect(last()).toEqual({ op: 'setLeafAlign', id: 'w1', halign: 'fill', valign: 'middle' });
		type('Margin all sides', '8');
		expect(last()).toEqual({ op: 'setLeafBox', id: 'w1', field: 'margin', value: 8 });
		type('Padding all sides', '4');
		expect(last()).toEqual({ op: 'setLeafBox', id: 'w1', field: 'pad', value: 4 });
		view.rerender(<Column widget={clock} placement="flow" widgetBasis={{ fr: 1 }} />);
		expect(screen.getByRole('combobox', { name: size })).toHaveTextContent('Fill');
		pick(size, 'Fixed');
		expect(last()).toEqual({ op: 'setBasis', id: 'w1', basis: undefined });
		view.rerender(<Column widget={clock} placement="flow" widgetBasis="content" />);
		expect(screen.getByRole('combobox', { name: size })).toHaveTextContent('Fit content');
	});

	it('sends each action, with Move into main column or Place freely by placement', () => {
		const onArrange = vi.fn();
		const props = { widget: clock, node: leaf(clock), workspace: true, onArrange };
		const view = render(<Column {...props} placement="floating" />);
		for (const [name, op] of [
			['Save to My widgets', 'makeWidget'],
			['Move into main column', 'dock'],
			['Reset', 'resetWidget'],
			['Remove', 'remove']
		]) {
			choose(name);
			expect(last()).toEqual({ op, id: 'w1' });
			expect(screen.queryByRole('menu')).toBeNull();
		}
		choose('Duplicate');
		expect(last()).toEqual({ op: 'duplicate', ids: ['w1'] });
		choose('Arrange…');
		expect(onArrange).toHaveBeenCalledOnce();
		view.rerender(<Column {...props} placement="flow" />);
		choose('Place freely');
		expect(last()).toEqual({ op: 'float', id: 'w1' });
		view.rerender(<Column widget={clock} />);
		expect(screen.queryByRole('button', { name: 'Position' })).toBeNull();
		press('More');
		for (const name of ['Place freely', 'Move into main column', 'Arrange…'])
			expect(screen.queryByRole('menuitem', { name })).toBeNull();
	});

	it('shows what the sensor reads now, and says when there is no such sensor', () => {
		const hub = createTelemetryHub();
		const bound = { ...gauge, sensor: 'cpu.total' };
		const ui = (sensors: string[]) => (
			<TelemetryHubContext.Provider value={hub}>
				<Column widget={bound} sensors={sensors} />
			</TelemetryHubContext.Provider>
		);
		const view = render(ui(['cpu.total']));
		expect(screen.getByText('No reading yet')).toBeVisible();
		feed(hub, { 'cpu.total': 42 }, 1);
		expect(screen.getByText('Now 42%')).toBeVisible();
		view.rerender(ui(['mem.used']));
		expect(screen.getByRole('status')).toHaveTextContent('Unknown sensor');
	});

	it('writes theme overrides, CSS and a preset, and counts the overrides', () => {
		const widget = { ...clock, tokens: { '--np-fg': 'red' } };
		render(<Column widget={widget} />);
		expect(screen.getByRole('button', { name: 'Appearance 1 changed' })).toBeVisible();
		typeAndLeave('radius', '6px');
		expect(last()).toEqual({ op: 'setWidgetToken', id: 'w1', key: '--np-radius', value: '6px' });
		press('Clear 1 override');
		expect(last()).toEqual({ op: 'clearWidgetTokens', id: 'w1' });
		typeAndLeave('widget css', 'color: red;');
		expect(last()).toEqual({ op: 'patchWidget', id: 'w1', patch: { css: 'color: red;' } });
		typeAndLeave('widget css', '');
		expect(last().patch).toEqual({ css: undefined });
		press('Apply design preset');
		expect(last()).toMatchObject({
			op: 'applyWidgetDesign',
			ids: ['w1'],
			presentation: 'compact',
			tokens: { '--np-design-style': 'transparent' }
		});
	});

	it('marks what changed since the last save', () => {
		const saved = { ...gauge, sensor: 'a.b', rect: { ...gauge.rect, x: 99 } };
		const view = render(<Column widget={gauge} baseWidget={saved} placement="floating" />);
		expect(['sensor', 'x', 'y'].map(dirty)).toEqual([true, true, false]);
		view.rerender(<Column widget={gauge} baseWidget={gauge} placement="floating" />);
		expect(['sensor', 'x', 'y'].map(dirty)).toEqual([false, false, false]);
		view.rerender(<Column widget={gauge} baseWidget={gauge} nodeIsNew placement="floating" />);
		// All of a new widget is unsaved, so no single field stands out.
		expect(['sensor', 'x', 'y'].map(dirty)).toEqual([false, false, false]);
	});
});

describe('sensor', () => {
	const sensor = () => screen.getByRole('combobox', { name: 'sensor' });

	it('is written once, on blur, and cleared to undefined', () => {
		const widget = { ...gauge, sensor: undefined };
		const view = render(<Column widget={widget} sensors={['gpu.util']} />);
		fireEvent.change(sensor(), { target: { value: 'gpu.u' } });
		fireEvent.change(sensor(), { target: { value: 'gpu.util' } });
		expect(onOp).not.toHaveBeenCalled();
		fireEvent.blur(sensor());
		expect(onOp.mock.calls).toEqual([
			[{ op: 'patchWidget', id: 'w1', patch: { sensor: 'gpu.util' } }]
		]);
		view.rerender(<Column widget={{ ...gauge, sensor: 'gpu.util' }} sensors={['gpu.util']} />);
		fireEvent.change(sensor(), { target: { value: '' } });
		fireEvent.blur(sensor());
		expect(last().patch).toEqual({ sensor: undefined });
	});

	it('names the widget after the sensor, unless it has a name of its own', () => {
		const sensors = ['ha.temp', 'mem.used', 'my.thing', 'gpu.util'];
		const sensorMeta = { 'ha.temp': { label: 'Temp' } };
		const named = (option: string, config = { label: 'CPU', unit: '%' }) => {
			const widget = { ...gauge, sensor: 'cpu.total', config };
			const view = render(<Column widget={widget} sensors={sensors} sensorMeta={sensorMeta} />);
			pick('sensor', option);
			view.unmount();
			return last().patch.config?.label;
		};
		expect(named('Temp')).toBe('Temp');
		expect(named('Memory')).toBe('Memory');
		expect(named('my.thing')).toBe('my.thing');
		expect(named('Temp', { label: 'Mine', unit: 'pts' })).toBeUndefined();
	});

	it('is absent for a widget with its own source', () => {
		render(<Column widget={clock} />);
		expect(screen.queryByRole('combobox', { name: 'sensor' })).toBeNull();
	});

	it('warns about an id that is not in a loaded catalog, and keeps it', () => {
		const widget = { ...gauge, sensor: 'no.such' };
		const view = render(<Column widget={widget} sensors={['gpu.util']} />);
		expect(screen.getByRole('status')).toHaveTextContent('Unknown sensor.');
		expect(sensor()).toHaveValue('no.such');
		view.rerender(<Column widget={widget} sensors={[]} />);
		expect(screen.queryByRole('status')).toBeNull();
	});

	it('lists friendly names with units, and the id as a hint', () => {
		const sensors = ['ha.temp', 'ha.room', 'cpu.total'];
		const sensorMeta = { 'ha.temp': { label: 'Temp', unit: '°C' }, 'ha.room': { label: 'Room' } };
		render(<Column widget={gauge} sensors={sensors} sensorMeta={sensorMeta} />);
		fireEvent.click(sensor());
		const text = (part: string) =>
			[...document.querySelectorAll(`.np-select-opt-${part}`)].map((el) => el.textContent);
		expect(text('label')).toEqual(['CPU', 'Temp (°C)', 'Room']);
		expect(text('hint')).toEqual(['ha.temp', 'ha.room']);
	});
});

describe('container', () => {
	const box = (over: Partial<Container> = {}, kind: Container['kind'] = 'col') =>
		container('c1', kind, [], over);
	const patch = () => {
		expect(last()).toMatchObject({ op: 'patchContainer', id: 'c1' });
		return last().patch;
	};

	it('edits its kind, gap, alignment and overlap', () => {
		const view = render(<Column container={box({ align: 'stretch' })} />);
		pick('kind', 'Row');
		expect(patch()).toEqual({ kind: 'row' });
		type('Gap', '8');
		expect(patch()).toEqual({ gap: 8 });
		pick('Horizontal', 'Left');
		expect(patch()).toEqual({ align: 'start' });
		pick('Vertical', 'Middle');
		expect(patch()).toEqual({ justify: 'center' });
		fireEvent.click(screen.getByLabelText('Overlap children'));
		expect(patch()).toEqual({ overlap: true });
		view.rerender(<Column container={box({ overlap: true })} />);
		fireEvent.click(screen.getByLabelText('Overlap children'));
		expect(patch()).toEqual({ overlap: undefined });
	});

	it('caps the padding so that content still fits', () => {
		render(<Column container={box()} containerBox={{ x: 0, y: 0, w: 166, h: 98 }} />);
		type('Padding all sides', '111');
		expect(patch()).toEqual({ pad: 24 });
		type('Padding all sides', '8');
		expect(patch()).toEqual({ pad: 8 });
	});

	it('takes a share, its content or a fixed length of its parent', () => {
		const size = 'container size in parent';
		const view = render(<Column container={box()} />);
		pick(size, 'Fill');
		expect(patch()).toEqual({ basis: { fr: 1 } });
		view.rerender(<Column container={box({ basis: { fr: 1 } })} />);
		pick(size, 'Fixed');
		expect(patch()).toEqual({ basis: 100 });
		pick(size, 'Fit content');
		expect(patch()).toEqual({ basis: undefined });
		view.rerender(<Column container={box({ basis: 120 })} />);
		type('Length (px)', '200');
		expect(patch()).toEqual({ basis: 200 });
		onOp.mockClear();
		type('Length (px)', ''); // on the way to another number
		expect(onOp).not.toHaveBeenCalled();
		type('Margin all sides', '6');
		expect(patch()).toEqual({ margin: 6 });
	});

	it('edits the tracks of a grid, ignoring counts that would drop content', () => {
		const view = render(<Column container={box()} />);
		expect(screen.queryByLabelText('Columns')).toBeNull();
		view.rerender(<Column container={box({ colFr: [2, 1] }, 'grid')} />);
		expect(screen.getByLabelText('Columns')).toHaveValue(1);
		expect(screen.getByRole('combobox', { name: /cell/i })).toBeVisible();
		for (const name of ['Columns', 'Rows'])
			for (const value of ['', '0', '2.5', '1000000']) type(name, value);
		expect(onOp).not.toHaveBeenCalled();
		type('Columns', '3');
		expect(patch()).toEqual({ cols: 3 });
		type('Rows', '2');
		expect(patch()).toEqual({ rows: 2 });
		choose('Even out cells');
		expect(last()).toEqual({ op: 'distributeEvenly', containerId: 'c1' });
	});

	it('sizes a grid cell, and makes it flexible again when emptied', () => {
		const view = render(<Column container={box()} />);
		expect(screen.queryByLabelText('Cell width')).toBeNull();
		view.rerender(<Column isGridCell container={box({ cellW: 5, cellH: 6, aspect: 1.5 })} />);
		for (const [name, key] of [
			['Cell width', 'cellW'],
			['Cell height', 'cellH'],
			['Cell ratio', 'aspect']
		]) {
			type(name, '64');
			expect(patch()).toEqual({ [key]: 64 });
			type(name, '');
			expect(patch()).toEqual({ [key]: undefined });
		}
	});

	it('shows by a condition, and says so on the closed section', () => {
		const view = render(<Column container={box()} />);
		pick('condition type', 'When an app is open');
		expect(patch()).toEqual({ condition: { kind: 'appOpen' } });
		view.rerender(<Column container={box({ condition: { kind: 'appOpen' } })} />);
		expect(screen.getByRole('button', { name: 'Visibility conditional' })).toBeVisible();
	});

	it('saves and removes itself', () => {
		render(<Column container={box()} />);
		choose('Save to My widgets');
		expect(last()).toEqual({ op: 'makeWidget', id: 'c1' });
		choose('Remove');
		expect(last()).toEqual({ op: 'remove', id: 'c1' });
	});

	it('marks what changed since the last save', () => {
		const now = box({ gap: 4, cols: 2, cellW: 5 }, 'grid');
		render(
			<Column isGridCell container={now} baseContainer={box({ cols: 3, cellW: 5 }, 'grid')} />
		);
		expect(['kind', 'Gap', 'Columns', 'Cell width'].map(dirty)).toEqual([false, true, true, false]);
	});
});

describe('group', () => {
	const size = { w: 120, h: 60 };
	const child = leaf(createWidget('clock', 'inner'));
	const def: WidgetDef = {
		id: 'd1',
		name: 'Shared clock',
		size,
		child,
		params: [
			{ key: 'tz', label: 'Timezone', target: 'unit.config.tz' },
			{
				key: 'hours',
				default: '24',
				choices: [
					{ value: '12', label: '12-hour' },
					{ value: '24', label: '24-hour' }
				]
			}
		]
	};
	const unit = group('g1', size, child, { name: 'Desk', params: { tz: 'UTC' } });
	const linked = { ...unit, def: 'd1' };

	it('places a free group, starting from the size of its content', () => {
		const view = render(<Column groupUnit={unit} placement="floating" />);
		expect(['x', 'y', 'w', 'h'].map((name) => screen.getByLabelText(name))).toEqual(
			[0, 0, 120, 60].map((value) => expect.objectContaining({ value: String(value) }))
		);
		type('x', '12');
		expect(last()).toEqual({ op: 'patchGroup', id: 'g1', patch: { config: { x: 12 } } });
		const moved = { ...unit, config: { x: 7, w: 200 } };
		view.rerender(<Column groupUnit={moved} placement="floating" />);
		expect(screen.getByLabelText('x')).toHaveValue(7);
		expect(screen.getByLabelText('w')).toHaveValue(200);
	});

	it('sizes a group in a container, fitting its content rather than an old size', () => {
		const view = render(<Column groupUnit={unit} placement="flow" node={leaf(unit)} />);
		pick('size in parent', 'Fill');
		expect(last()).toEqual({ op: 'setBasis', id: 'g1', basis: { fr: 1 } });
		pick('size in parent', 'Fixed');
		expect(last()).toEqual({ op: 'setBasis', id: 'g1', basis: 100 });
		view.rerender(<Column groupUnit={unit} placement="flow" widgetBasis={75} />);
		type('Length (px)', '80');
		expect(last()).toEqual({ op: 'setBasis', id: 'g1', basis: 80 });
		pick('size in parent', 'Fit content');
		expect(last()).toEqual({ op: 'setBasis', id: 'g1', basis: 'content' });
		pick('horizontal align', 'Center');
		expect(last()).toMatchObject({ op: 'setLeafAlign', id: 'g1', halign: 'center' });
	});

	it('edits the settings of a linked copy', () => {
		render(<Column groupUnit={linked} def={def} />);
		type('Timezone', 'Asia/Tokyo');
		expect(last().patch.params).toEqual({ tz: 'Asia/Tokyo' });
		expect(screen.getByRole('combobox', { name: 'param hours' })).toHaveTextContent('24-hour');
		pick('param hours', '12-hour');
		expect(last().patch.params).toEqual({ tz: 'UTC', hours: '12' });
		expect(screen.queryByText(/embedded pages/)).toBeNull();
	});

	it('shows unset settings as empty and explains imported ones', () => {
		const params: WidgetDef['params'] = [
			{ key: 'plain', imported: true },
			{ key: 'pick', choices: [{ value: 'x', label: 'X' }] }
		];
		const bare = { ...linked, params: undefined };
		render(<Column groupUnit={bare} def={{ ...def, params }} />);
		expect(screen.getByLabelText('plain')).toHaveValue('');
		expect(screen.getByRole('combobox', { name: 'param pick' })).toBeVisible();
		expect(screen.getByText(/keep embedded pages sandboxed/)).toBeVisible();
	});

	it('changes the shared widget from its own section', () => {
		const onRefreshUsage = vi.fn();
		const props = {
			groupUnit: linked,
			def,
			definitionUsageLabel: 'Used in 1 layout · 2 placements',
			definitionLocations: [{ key: 'Desk', count: 2 }]
		};
		const view = render(<Column {...props} onRefreshUsage={onRefreshUsage} />);
		expect(screen.getByText('Used in 1 layout · 2 placements')).toBeVisible();
		expect(screen.getByRole('listitem')).toHaveTextContent('Desk: 2');
		press('Refresh usage');
		expect(onRefreshUsage).toHaveBeenCalledOnce();
		press('Make independent copy');
		expect(last()).toEqual({ op: 'makeIndependentCopy', id: 'g1' });
		type('Shared name', 'Wall clock');
		expect(last()).toEqual({ op: 'renameDef', defId: 'd1', name: 'Wall clock' });
		const shared = within(screen.getByRole('group', { name: 'Shared size' }));
		fireEvent.input(shared.getByLabelText('w'), { target: { value: '200' } });
		expect(last()).toEqual({ op: 'setDefSize', defId: 'd1', w: 200, h: 60 });
		fireEvent.input(shared.getByLabelText('h'), { target: { value: '80' } });
		expect(last()).toEqual({ op: 'setDefSize', defId: 'd1', w: 120, h: 80 });
		onOp.mockClear();
		for (const side of ['w', 'h'])
			fireEvent.input(shared.getByLabelText(side), { target: { value: '' } });
		expect(onOp).not.toHaveBeenCalled();
		typeAndLeave('custom widget css', '.d {}');
		expect(last()).toEqual({ op: 'setDefCss', defId: 'd1', css: '.d {}' });
		view.rerender(<Column {...props} definitionLocations={[]} />);
		expect(screen.queryByRole('listitem')).toBeNull();
		expect(screen.queryByRole('button', { name: 'Refresh usage' })).toBeNull();
	});

	it('adds a setting to the shared widget, with an optional target', () => {
		render(<Column groupUnit={linked} def={def} />);
		press('Add setting');
		expect(onOp).not.toHaveBeenCalled();
		const key = screen.getByLabelText('Parameter key');
		fireEvent.change(key, { target: { value: 'fmt' } });
		fireEvent.change(screen.getByLabelText('Parameter target path'), {
			target: { value: 'unit.config.fmt' }
		});
		press('Add setting');
		expect(last()).toEqual({
			op: 'addDefParam',
			defId: 'd1',
			key: 'fmt',
			target: 'unit.config.fmt'
		});
		expect(key).toHaveValue('');
		fireEvent.change(key, { target: { value: 'k' } });
		press('Add setting');
		expect(last()).toEqual({ op: 'addDefParam', defId: 'd1', key: 'k', target: undefined });
	});

	it('smooths its charts as a separate copy, unless the shared widget has that setting', () => {
		const line = createWidget('sparkline', 'line');
		const net: WidgetDef = { id: 'net', name: 'Network', size, child: leaf(line) };
		const copy = group('g1', size, net.child, { def: 'net' });
		const view = render(<Column groupUnit={copy} def={net} defs={[net]} />);
		fireEvent.click(screen.getByRole('checkbox', { name: 'Smooth charts' }));
		expect(last()).toMatchObject({
			op: 'patchGroup',
			id: 'g1',
			patch: { child: { unit: { config: { smooth: true } } } }
		});
		expect(last().patch).toHaveProperty('def', undefined);
		expect(last().patch).toHaveProperty('params', undefined);
		const params = [{ key: 'smooth', choices: [{ value: 'true', label: 'On' }] }];
		view.rerender(<Column groupUnit={copy} def={{ ...net, params }} defs={[net]} />);
		expect(screen.queryByRole('checkbox', { name: 'Smooth charts' })).toBeNull();
	});

	it('writes its CSS and overrides, and marks what changed', () => {
		render(
			<Column
				groupUnit={{ ...linked, css: 'x' }}
				baseGroup={{ ...linked, name: 'Old', params: { tz: 'CET' } }}
				def={def}
			/>
		);
		typeAndLeave('group css', '');
		expect(last()).toEqual({ op: 'patchGroup', id: 'g1', patch: { css: undefined } });
		typeAndLeave('radius', '3px');
		expect(last()).toMatchObject({ op: 'setWidgetToken', id: 'g1', value: '3px' });
		expect(['Name', 'Timezone', 'group css', 'param hours'].map(dirty)).toEqual([
			true,
			true,
			true,
			false
		]);
	});

	it('edits the shared widget, or saves a group that has none', () => {
		const onEditDefinition = vi.fn();
		const view = render(
			<Column groupUnit={linked} def={def} onEditDefinition={onEditDefinition} />
		);
		choose('Edit shared widget');
		expect(onEditDefinition).toHaveBeenCalledWith('d1');
		view.rerender(<Column groupUnit={linked} def={def} />);
		choose('Edit shared widget');
		expect(last()).toEqual({ op: 'editDef', defId: 'd1' });
		choose('Unlink');
		expect(last()).toEqual({ op: 'unlink', id: 'g1' });
		view.rerender(<Column groupUnit={unit} />);
		for (const [name, op] of [
			['Save to My widgets', 'makeWidget'],
			['Ungroup', 'ungroup'],
			['Remove', 'remove']
		]) {
			choose(name);
			expect(last()).toEqual({ op, id: 'g1' });
		}
	});
});

describe('node as text', () => {
	const node = leaf(clock);
	const json = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Node JSON' });
	const edit = (value: string) => fireEvent.change(json(), { target: { value } });

	it('applies JSON to the same slot, whatever id it carries', () => {
		render(<Column widget={clock} node={node} />);
		expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
		edit(JSON.stringify({ ...node, id: 'other' }));
		press('Apply');
		expect(last()).toMatchObject({ op: 'replaceNode', id: 'w1', node: { id: 'w1' } });
		edit('{"kind":"row","children":[]}');
		press('Apply');
		expect(last().node).toEqual({ id: 'w1', kind: 'row', children: [] });
	});

	it.each([
		['{ not json', /JSON/],
		['[1, 2]', 'Expected a JSON object.'],
		['null', 'Expected a JSON object.'],
		['{"foo":1}', /Expected a widget .* or a container/],
		['{"kind":"row"}', 'A container needs a "children" list.'],
		['{"kind":"row","children":[{"kind":"col","children":[]}]}', /needs an "id"/],
		['{"kind":"row","children":[{"foo":1}]}', /Expected a widget/],
		['{"unit":{"id":"g","kind":"group","child":{"kind":"col","id":"c"}}}', /"children" list/]
	])('refuses %s and says why', (text, message) => {
		render(<Column widget={clock} node={node} />);
		edit(text);
		press('Apply');
		expect(screen.getByRole('alert')).toHaveTextContent(message);
		expect(onOp).not.toHaveBeenCalled();
		press('Revert');
		expect(screen.queryByRole('alert')).toBeNull();
		expect(JSON.parse(json().value)).toEqual(node);
	});

	it('refuses nesting that loading the layout would cut off', () => {
		render(<Column widget={clock} node={node} />);
		edit('{"kind":"row","id":"x","children":['.repeat(66) + ']}'.repeat(66));
		press('Apply');
		expect(screen.getByRole('alert')).toHaveTextContent('nested too deep');
		expect(onOp).not.toHaveBeenCalled();
	});

	it('follows the selection', () => {
		const view = render(<Column widget={clock} node={node} />);
		edit('draft');
		const next = { ...clock, id: 'w2' };
		view.rerender(<Column widget={next} node={leaf(next)} />);
		expect(JSON.parse(json().value).id).toBe('w2');
		view.rerender(<Column container={container('c', 'row', [])} />);
		expect(screen.queryByRole('button', { name: 'Code' })).toBeNull();
	});

	it('copies the format on show', () => {
		const onCopy = vi.fn();
		const view = render(<Column widget={clock} node={node} onCopy={onCopy} />);
		press('Copy');
		expect(onCopy).toHaveBeenLastCalledWith(JSON.stringify(node, null, 2));
		press('YAML');
		const yaml = screen.getByRole('textbox', { name: 'Node YAML (read-only)' });
		expect(yaml).toHaveAttribute('readonly');
		press('Copy');
		expect(onCopy).toHaveBeenLastCalledWith((yaml as HTMLTextAreaElement).value);
		view.rerender(<Column widget={clock} node={node} />);
		press('Copy');
		expect(onCopy).toHaveBeenCalledTimes(2);
	});
});

describe('raw config', () => {
	const at = (id: string, label: string) => ({ ...gauge, id, config: { label } });
	const area = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Config (JSON)' });
	const edit = (value: string) => fireEvent.change(area(), { target: { value } });

	it('is written on blur, once, and only when it parses', () => {
		render(<Column widget={at('w1', 'A')} />);
		fireEvent.blur(area());
		for (const text of ['{ not json', 'null', '[1]', '3']) {
			edit(text);
			fireEvent.blur(area());
			expect(area()).toHaveAttribute('aria-invalid', 'true');
		}
		expect(onOp).not.toHaveBeenCalled();
		edit('{ "label": "RAM" }');
		fireEvent.blur(area());
		fireEvent.blur(area());
		expect(onOp.mock.calls).toEqual([
			[{ op: 'patchWidget', id: 'w1', patch: { config: { label: 'RAM' } } }]
		]);
		expect(area()).toHaveAttribute('aria-invalid', 'false');
	});

	it('follows edits made in the fields', () => {
		const view = render(<Column widget={at('w1', 'A')} />);
		view.rerender(<Column widget={at('w1', 'B')} />);
		expect(JSON.parse(area().value)).toEqual({ label: 'B' });
	});

	it('goes to the widget it was typed for when the selection moves first', () => {
		const view = render(<Column widget={at('w1', 'A')} />);
		edit('{ "label": "edited" }');
		view.rerender(<Column widget={at('w2', 'B')} />);
		expect(JSON.parse(area().value)).toEqual({ label: 'B' });
		fireEvent.blur(area());
		expect(onOp.mock.calls).toEqual([
			[{ op: 'patchWidget', id: 'w1', patch: { config: { label: 'edited' } } }]
		]);
	});

	it('is kept when the selection clears, unless it does not parse', () => {
		const view = render(<Column widget={at('w1', 'A')} />);
		edit('{ "label": "kept" }');
		view.rerender(<Column />);
		expect(last().patch.config).toEqual({ label: 'kept' });
		onOp.mockReset();
		view.rerender(<Column widget={at('w1', 'A')} />);
		edit('{ broken');
		view.rerender(<Column />);
		expect(onOp).not.toHaveBeenCalled();
	});
});
