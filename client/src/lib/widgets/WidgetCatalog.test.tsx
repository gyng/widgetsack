import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import WidgetCatalog, { type WidgetCatalogProps } from './WidgetCatalog';
import { openCatalogGroups } from './openCatalogGroups';
import { registerTemplates, unregisterTemplates } from '../core/templates';
import { leaf, type WidgetDef } from '../core/layoutTree';
vi.mock('./WidgetPreview', () => ({ default: () => <span>Sample widget</span> }));
beforeEach(() => {
	localStorage.clear();
	openCatalogGroups();
});

const widgetTypes = [
	{ type: 'gauge', label: 'Gauge', category: 'Basics' },
	{ type: 'clock', label: 'Clock', category: 'Time and tasks' }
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

describe('built-in widgets', () => {
	it('adds a widget on click and carries its type when dragged', () => {
		const { onOp } = show();
		click(/^Gauge —/);
		expect(onOp).toHaveBeenCalledWith({ op: 'addWidget', widgetType: 'gauge' });
		const setData = vi.fn();
		const row = within(screen.getByRole('region', { name: 'Basics' })).getByRole('button', {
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
	it('starts with every group closed, except saved widgets and what most people start with', () => {
		localStorage.clear();
		show({ defs: [def('d1', 'My Widget')] });
		expect(screen.getByRole('button', { name: 'My Widget' })).toBeVisible();
		const groups = screen.getAllByRole('button', { name: / section$/ });
		expect(groups.filter((g) => g.getAttribute('aria-expanded') === 'true')).toHaveLength(2);
		const suggested = within(screen.getByRole('region', { name: 'Suggested' }));
		expect(suggested.getByRole('button', { name: /^Clock —/ })).toBeVisible();
		expect(screen.queryByRole('button', { name: /^Gauge —/ })).toBeNull();
		click('Basics section');
		expect(screen.getByRole('button', { name: /^Gauge —/ })).toBeVisible();
	});
	it('keeps the other styles of a widget under its row, each ready to add', () => {
		const types = [
			...widgetTypes,
			{ type: 'analogclock', label: 'Analog', category: 'Time and tasks', styleOf: 'clock' }
		];
		const { onOp } = show({ widgetTypes: types });
		expect(screen.queryByRole('button', { name: /^Analog —/ })).toBeNull();
		click('1 more like Clock');
		const styles = within(screen.getByRole('group', { name: 'More like Clock' }));
		fireEvent.click(styles.getByRole('button', { name: /^Analog —/ }));
		expect(onOp).toHaveBeenCalledWith({ op: 'addWidget', widgetType: 'analogclock' });
		// A search shows them as rows of their own.
		search('analog');
		expect(screen.getByRole('button', { name: /^Analog —/ })).toBeVisible();
		expect(screen.queryByRole('button', { name: /more like/ })).toBeNull();
	});
	it('shows a plugin’s setup in its group', () => {
		show({
			widgetTypes: [
				...widgetTypes,
				{ type: 'ha.light', label: 'HA Light', category: 'Home Assistant' }
			],
			paletteSetup: {
				'Home Assistant': <button type="button">Configure it</button>,
				Basics: <button type="button">Configure basics</button>
			}
		});
		expect(screen.queryByRole('button', { name: 'Configure it' })).toBeNull();
		click('Home Assistant section');
		const group = within(screen.getByRole('region', { name: 'Home Assistant' }));
		expect(group.getByRole('button', { name: 'Configure it' })).toBeVisible();
		expect(group.getByRole('button', { name: 'HA Light' })).toBeVisible();
		expect(screen.getByRole('button', { name: 'Configure basics' })).toBeVisible();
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
		const star = () => screen.getAllByRole('button', { name: /Clock (to|from) favourites/ })[0];
		expect(star().querySelector('svg')).toHaveAttribute('data-icon', 'star');
		fireEvent.click(star());
		expect(screen.queryByRole('region', { name: 'Suggested' })).toBeNull();
		expect(star().querySelector('svg')).toHaveAttribute('data-icon', 'star-on');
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
		fireEvent.click(screen.getAllByRole('button', { name: 'Add Clock to favourites' })[0]);
		search('clock');
		expect(screen.getAllByRole('button', { name: /^Clock —/ })).toHaveLength(1);
	});
});

describe('templates', () => {
	it('lists a template with the widgets about the same, and adds it', () => {
		const onPreviewTemplate = vi.fn();
		const { onOp } = show({ onPreviewTemplate });
		const group = within(screen.getByRole('region', { name: 'AI' }));
		const row = group.getByRole('button', { name: /^AI Usage · Compact quotas/ });
		expect(row).toHaveTextContent('Compact quotastemplate');
		fireEvent.click(row);
		expect(onOp).toHaveBeenCalledWith({ op: 'insertTemplate', templateId: 'ai-usage-compact' });
		// Its group already says it is a legacy template.
		click('Legacy section');
		click('More actions for System monitor template');
		click('Preview System monitor (legacy) in the widget builder');
		expect(onPreviewTemplate).toHaveBeenCalledWith('system');
	});
	it('lists a widget once, not also as a template of the same name', () => {
		show({ widgetTypes: [{ type: 'command', label: 'CLI Command', category: 'Controls' }] });
		expect(screen.getAllByRole('button', { name: /^(Set up )?CLI Command/ })).toHaveLength(1);
	});
	it('starts a registered group closed, with its number of templates', () => {
		registerTemplates('Pack', [
			{ id: 'p', name: 'Pack · One', description: '', size: { w: 1, h: 1 }, tree: () => clock('p') }
		]);
		try {
			const { view } = show();
			expect(screen.getByRole('button', { name: 'Pack section' })).toHaveTextContent('1 +');
			click('Pack section');
			expect(screen.getByRole('button', { name: 'Pack · One' })).toHaveTextContent(/^One$/);
			view.unmount();
		} finally {
			unregisterTemplates('Pack');
		}
	});
	it('selects the last search on the way back to it, so that typing replaces it', () => {
		show();
		const search = screen.getByLabelText<HTMLInputElement>('Filter the add palette');
		fireEvent.change(search, { target: { value: 'clock' } });
		search.setSelectionRange(5, 5);
		// The browser must not place the caret on the click that comes back; the next one may.
		expect(fireEvent.mouseDown(search)).toBe(false);
		expect(document.activeElement).toBe(search);
		expect([search.selectionStart, search.selectionEnd]).toEqual([0, 5]);
		expect(fireEvent.mouseDown(search)).toBe(true);
	});
	it('asks for a template’s options before adding it', () => {
		const { onOp } = show();
		click('Extras section');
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
		registerTemplates('Pack', [
			{
				id: 'pack-1',
				name: 'Packed',
				description: '',
				size: { w: 10, h: 10 },
				params: [{ key: 'command', label: 'Shell command', target: 'unit.config.command' }],
				tree: () => clock('p')
			}
		]);
		onTestFinished(() => unregisterTemplates('Pack'));
		const { onOp } = show();
		click('Pack section');
		const row = screen.getByRole('button', { name: 'Set up Packed' });
		fireEvent.click(row);
		const input = screen.getByLabelText('Packed — Shell command');
		expect(input).toHaveFocus();
		fireEvent.change(input, { target: { value: 'Get-Date' } });
		fireEvent.keyDown(input, { key: 'Tab' });
		click('Cancel');
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(row).toHaveFocus();
		fireEvent.click(row);
		expect(screen.getByLabelText('Packed — Shell command')).toHaveValue('Get-Date');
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
	// A group's name finds everything in it.
	search('basics');
	expect(screen.getByRole('button', { name: /^Gauge —/ })).toBeVisible();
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
			fireEvent.mouseEnter(screen.getAllByRole('button', { name: /^Clock —/ })[0]); // replaces the first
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
