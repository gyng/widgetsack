import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import WidgetCatalog, { groupPalette, type WidgetCatalogProps } from './WidgetCatalog';
import { registerTemplates, unregisterTemplates } from '../core/templates';
import { leaf, type WidgetDef } from '../core/layoutTree';
vi.mock('./WidgetPreview', () => ({ default: () => <span>Sample widget</span> }));
beforeEach(() => localStorage.clear());

const widgetTypes = [
	{ type: 'gauge', label: 'Gauge', category: 'Meters' },
	{ type: 'clock', label: 'Clock', category: 'Clocks' }
];
const clock = (id: string) =>
	leaf({ id, type: 'clock', rect: { x: 0, y: 0, w: 1, h: 1 }, config: {} });
const def = (id: string, name: string): WidgetDef => ({
	id,
	name,
	size: { w: 100, h: 40 },
	child: clock(`${id}-w`)
});
const show = (props: WidgetCatalogProps = {}) => {
	const onOp = vi.fn();
	const view = render(<WidgetCatalog widgetTypes={widgetTypes} onOp={onOp} {...props} />);
	return { onOp, view };
};
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const search = (value: string) =>
	fireEvent.change(screen.getByLabelText('Filter the add palette'), { target: { value } });

it('merges category aliases and puts uncategorized widgets last', () => {
	const groups = groupPalette([
		{ type: 'a', label: 'A' },
		{ type: 'b', label: 'B', category: 'Utility' },
		{ type: 'c', label: 'C', category: 'Utilities' },
		{ type: 'd', label: 'D', category: 'System' },
		{ type: 'gauge', label: 'Gauge', category: 'Meters' },
		{ type: 'readings', label: 'Readings', category: 'Meters' }
	]);
	expect(groups.map((g) => [g.category, g.items.length])).toEqual([
		['Tools', 3],
		['Meters', 2],
		['Other', 1]
	]);
	expect(groups[1].items[0].type).toBe('readings');
});

describe('built-in widgets', () => {
	it('adds a widget on click and carries its type when dragged', () => {
		const { onOp } = show();
		click(/^Gauge —/);
		expect(onOp).toHaveBeenCalledWith({ op: 'addWidget', widgetType: 'gauge' });
		const setData = vi.fn();
		const row = within(screen.getByRole('region', { name: 'Meters' })).getByRole('button', {
			name: /^Gauge —/
		});
		expect(row).toHaveAttribute('draggable', 'true');
		fireEvent.dragStart(row, { dataTransfer: { setData } });
		expect(setData).toHaveBeenCalledWith('text/x-catalog-item', '{"type":"gauge"}');
	});
	it('says where a click adds, and can clear a pinned target', () => {
		const onClearAddTarget = vi.fn();
		const { view } = show({ addDest: 'into this row', addInto: 'this row' });
		expect(screen.getByText('Adding into this row')).toBeVisible();
		expect(screen.getByRole('button', { name: /^Gauge —/ })).toHaveAccessibleDescription(
			/Click to add into this row/
		);
		view.rerender(<WidgetCatalog addTargetName="Side row" onClearAddTarget={onClearAddTarget} />);
		expect(screen.getByText('Adding into Side row')).toBeVisible();
		click('Clear add target');
		expect(onClearAddTarget).toHaveBeenCalledOnce();
	});
	it('keeps a plugin that needs setup closed, with its setup inside', () => {
		show({ paletteSetup: { Meters: <button type="button">Configure Meters</button> } });
		expect(screen.queryByRole('button', { name: /^Gauge —/ })).toBeNull();
		click('Meters section');
		expect(
			within(screen.getByRole('region', { name: 'Meters' })).getByRole('button', {
				name: 'Configure Meters'
			})
		).toBeVisible();
	});
	it('files replaced widgets and templates in one closed group, still found by search', () => {
		const { onOp } = show({
			widgetTypes: [...widgetTypes, { type: 'system', label: 'System monitor', category: 'Legacy' }]
		});
		expect(screen.getAllByRole('button', { name: /^Legacy section/ })).toHaveLength(1);
		expect(screen.queryByRole('button', { name: /^System monitor —/ })).toBeNull();
		search('system monitor');
		const legacy = within(screen.getByRole('region', { name: 'Legacy' }));
		expect(legacy.getAllByText(/^System monitor/).map((row) => row.textContent)).toEqual([
			'System monitor',
			'System monitor template',
			'System monitor · Inline template'
		]);
		fireEvent.click(legacy.getByRole('button', { name: /^System monitor —/ }));
		expect(onOp).toHaveBeenCalledWith({ op: 'addWidget', widgetType: 'system' });
	});
	it('starts a new widget from a built-in one in Build', () => {
		const onNewFromWidget = vi.fn();
		show({ context: 'build', onNewFromWidget });
		click(/^Clock —/);
		expect(onNewFromWidget).toHaveBeenCalledWith('clock');
	});
});

describe('favourites', () => {
	it('repeats favourites in a group at the top, without adding anything', () => {
		const { onOp } = show({ defs: [def('d1', 'My Widget')] });
		expect(screen.queryByRole('region', { name: 'Favourites' })).toBeNull();
		click('Add Clock to favourites');
		click('Legacy section');
		click('More actions for My Widget');
		click('Add My Widget to favourites');
		expect(
			screen.getAllByRole('button', { name: 'Remove My Widget from favourites' })
		).toHaveLength(2);
		const template = screen.getByRole('button', {
			name: 'Add System monitor (legacy) to favourites'
		});
		fireEvent.click(template);
		expect(onOp).not.toHaveBeenCalled();
		const group = within(screen.getByRole('region', { name: 'Favourites' }));
		expect(group.getByRole('button', { name: /^Clock —/ })).toBeVisible();
		expect(group.getByRole('button', { name: 'Set up System monitor (legacy)' })).toBeVisible();
		expect(group.getByRole('button', { name: 'My Widget' })).toBeVisible();
		for (const name of ['Clock', 'System monitor (legacy)', 'My Widget'])
			fireEvent.click(group.getByRole('button', { name: `Remove ${name} from favourites` }));
		expect(screen.queryByRole('region', { name: 'Favourites' })).toBeNull();
	});
	it('lists each match once while searching', () => {
		show();
		click('Add Clock to favourites');
		search('clock');
		expect(screen.getAllByRole('button', { name: /^Clock —/ })).toHaveLength(1);
	});
});

describe('templates', () => {
	it('keeps templates folded until opened, then adds one', () => {
		const onPreviewTemplate = vi.fn();
		const { onOp } = show({ onPreviewTemplate });
		expect(screen.queryByRole('button', { name: /^Now playing/ })).toBeNull();
		expect(screen.getByRole('button', { name: 'Clock and media section' })).toHaveTextContent(
			'2 +'
		);
		click('Clock and media section');
		click(/^Now playing/);
		expect(onOp).toHaveBeenCalledWith({ op: 'insertTemplate', templateId: 'nowplaying' });
		// Its group already says it is a legacy template.
		click('Legacy section');
		click('More actions for System monitor template');
		click('Preview System monitor (legacy) in the widget builder');
		expect(onPreviewTemplate).toHaveBeenCalledWith('system');
	});
	it('asks for a template’s options before adding it', () => {
		const { onOp } = show();
		click('Clock and media section');
		click('Set up Clock (JP weekday)');
		const dialog = within(screen.getByRole('dialog', { name: 'Set up Clock (JP weekday)' }));
		fireEvent.click(dialog.getByLabelText('Clock (JP weekday) — Weekday'));
		fireEvent.click(screen.getByText('English', { selector: '.np-select-opt-label' }));
		fireEvent.click(dialog.getByRole('button', { name: 'Add to layout' }));
		expect(onOp).toHaveBeenCalledWith(
			expect.objectContaining({
				op: 'insertTemplate',
				templateId: 'clock-jp',
				options: expect.objectContaining({ weekdayLang: 'en' })
			})
		);
		expect(screen.queryByRole('dialog')).toBeNull();
	});
	it('keeps the draft on Cancel and Escape, and returns focus to the row', () => {
		const { onOp } = show();
		click('Tools section');
		const row = screen.getByRole('button', { name: 'Set up CLI Command' });
		fireEvent.click(row);
		const input = screen.getByLabelText('CLI Command — Shell command');
		expect(input).toHaveFocus();
		fireEvent.change(input, { target: { value: 'Get-Date' } });
		fireEvent.keyDown(input, { key: 'Tab' });
		click('Cancel');
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(row).toHaveFocus();
		fireEvent.click(row);
		expect(screen.getByLabelText('CLI Command — Shell command')).toHaveValue('Get-Date');
		// Escape that closed an open select must not close the dialog too.
		const handled = new KeyboardEvent('keydown', {
			key: 'Escape',
			bubbles: true,
			cancelable: true
		});
		handled.preventDefault();
		fireEvent(screen.getByRole('dialog'), handled);
		expect(screen.getByRole('dialog')).toBeVisible();
		fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(row).toHaveFocus();
		expect(onOp).not.toHaveBeenCalled();
	});
	it('names an option without a label by its key', () => {
		registerTemplates('Pack', [
			{
				id: 'pack-1',
				name: 'Packed',
				description: '',
				size: { w: 10, h: 10 },
				params: [{ key: 'city', target: 'unit.config.city' }],
				tree: () => clock('p')
			}
		]);
		try {
			const { view } = show();
			click('Pack section');
			click('Set up Packed');
			expect(screen.getByLabelText('Packed — city')).toBeVisible();
			view.unmount();
		} finally {
			unregisterTemplates('Pack');
		}
	});
});

describe('saved widgets', () => {
	it('inserts a linked copy', () => {
		const { onOp } = show({ defs: [def('d1', 'My Widget')] });
		click('My Widget');
		expect(onOp).toHaveBeenCalledWith({ op: 'insertWidget', defId: 'd1' });
	});
	it('hides widgets that would make the one being designed contain itself', () => {
		const wrapper: WidgetDef = {
			...def('wrap', 'Wrapper'),
			child: {
				id: 'g',
				unit: { id: 'g', kind: 'group', def: 'self', size: { w: 1, h: 1 }, child: clock('x') }
			}
		};
		show({
			defs: [def('self', 'Designed'), wrapper, def('d1', 'My Widget')],
			editingDefId: 'self'
		});
		expect(screen.getByRole('button', { name: 'My Widget' })).toBeVisible();
		expect(screen.queryByRole('button', { name: 'Designed' })).toBeNull();
		expect(screen.queryByRole('button', { name: 'Wrapper' })).toBeNull();
	});
	it('deletes through the host’s handler, else as a plain op', () => {
		const onDeleteDef = vi.fn();
		const { onOp, view } = show({ defs: [def('d1', 'My Widget')], onDeleteDef });
		click('More actions for My Widget');
		click('Delete My Widget from My widgets');
		expect(onDeleteDef).toHaveBeenCalledWith('d1', 'My Widget');
		expect(onOp).not.toHaveBeenCalled();
		view.rerender(<WidgetCatalog defs={[def('d1', 'My Widget')]} onOp={onOp} />);
		click('Delete My Widget from My widgets');
		expect(onOp).toHaveBeenCalledWith({ op: 'deleteDef', defId: 'd1' });
	});
});

it('searches widgets, templates and saved widgets together', () => {
	show({ defs: [def('d1', 'My Clock')] });
	search('clock');
	expect(screen.getByRole('button', { name: /^Clock —/ })).toBeVisible();
	expect(screen.getByRole('button', { name: 'Set up Clock (JP weekday)' })).toBeVisible();
	expect(screen.getByRole('button', { name: 'My Clock' })).toBeVisible();
	expect(screen.queryByRole('button', { name: /^Gauge —/ })).toBeNull();
	search('zzz-nothing');
	expect(screen.getByRole('status')).toHaveTextContent('No matches for “zzz-nothing”.');
});

it('does nothing without handlers', () => {
	render(<WidgetCatalog widgetTypes={widgetTypes} addTargetName="Row" />);
	click(/^Gauge —/);
	click('Clear add target');
	expect(screen.getByText('Adding into Row')).toBeVisible();
});

describe('hover sample', () => {
	it('opens after a pause beside the row, on the side with room', () => {
		vi.useFakeTimers();
		try {
			show();
			const row = screen.getByRole('button', { name: /^Gauge —/ });
			fireEvent.mouseEnter(row);
			expect(screen.queryByRole('tooltip')).toBeNull();
			fireEvent.mouseEnter(screen.getByRole('button', { name: /^Clock —/ })); // replaces the first
			act(() => vi.advanceTimersByTime(300));
			const tip = screen.getByRole('tooltip');
			expect(tip).toHaveTextContent('Sample widget');
			expect(tip).toHaveTextContent('Click to add · drag to place');
			expect(tip.style.left).toBe('12px');
			fireEvent.mouseLeave(row);
			expect(screen.queryByRole('tooltip')).toBeNull();
			row.parentElement!.getBoundingClientRect = () =>
				({ left: 900, right: 1100, top: 100 }) as DOMRect;
			fireEvent.mouseEnter(row);
			act(() => vi.advanceTimersByTime(300));
			expect(screen.getByRole('tooltip').style.left).toBe('640px');
		} finally {
			vi.useRealTimers();
		}
	});
	it('leaves the description out when there is none, and drops a pending sample on unmount', () => {
		vi.useFakeTimers();
		try {
			const { view } = show({ defs: [def('d1', 'My Widget')] });
			const row = screen.getByRole('button', { name: 'My Widget' });
			fireEvent.mouseEnter(row);
			act(() => vi.advanceTimersByTime(300));
			expect(screen.getByRole('tooltip')).toHaveTextContent('My WidgetClick to add a linked copy');
			fireEvent.mouseEnter(row);
			view.unmount();
			act(() => vi.advanceTimersByTime(300));
			expect(screen.queryByRole('tooltip')).toBeNull();
		} finally {
			vi.useRealTimers();
		}
	});
});
