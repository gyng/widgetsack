import { describe, expect, it } from 'vitest';
import {
	addPanelWidget,
	MENU_BAR_WIDGETS,
	menuBarConfig,
	menuBarDraft,
	nameNewItems,
	panelConfig,
	panelFit,
	updatePanelWidget,
	type MenuBarConfig
} from './menuBar';
import { MAC_UNSUPPORTED_WIDGETS } from './platform';
import { readingsHeight } from './readings';
import { getMeta } from './widget';

const config: MenuBarConfig = {
	enabled: true,
	items: [
		{ sensor: 'cpu.total', label: 'CPU' },
		{ sensor: 'mem.used', label: '' }
	],
	widgets: [
		{ type: 'readings', height: 94, config: {} },
		{ type: 'gauge', height: 90, config: { label: 'Load' }, sensor: 'cpu.total' }
	]
};

describe('menu bar', () => {
	it('gives the file ids for editing, and saves it back unchanged', () => {
		const draft = menuBarDraft(config);
		expect(draft.items[1]).toEqual({ id: 'row2', sensor: 'mem.used', show: 'number' });
		expect(menuBarConfig(draft)).toEqual(config);
		// A reading without a sensor has nothing to show.
		expect(menuBarConfig({ ...draft, items: [{ id: 'x', show: 'number' }] }).items).toEqual([]);
	});

	it('names a reading once, so its label can then be cleared', () => {
		const { items } = menuBarDraft(config);
		const added = nameNewItems(items, [...items, { id: 'n', sensor: 'gpu.util', show: 'bar' }]);
		expect(added.map(({ label }) => label)).toEqual(['CPU', undefined, 'GPU']);
		expect(nameNewItems(added, [{ ...added[2], label: undefined }])[0].label).toBeUndefined();
	});

	it('adds a widget at a height that shows all of it', () => {
		const one = addPanelWidget([], 'readings');
		expect(one).toEqual([
			{ id: 'widget1', type: 'readings', config: {}, height: getMeta('readings')!.defaultSize!.h }
		]);
		const two = addPanelWidget([{ ...one[0], id: 'widget2' }], 'gauge');
		expect(two[1]).toMatchObject({ id: 'widget3', type: 'gauge', sensor: 'cpu.total' });
		expect(addPanelWidget([], 'sparkline')[0].sensor).toBe('cpu.total');
		expect(addPanelWidget([], 'clock')[0].sensor).toBeUndefined();
		expect(addPanelWidget([], 'from-a-plugin')[0].height).toBe(60);
	});

	it('follows the content of a widget that fits it, and keeps your height for others', () => {
		const { widgets } = menuBarDraft(config);
		const rows = [{ id: 'a', show: 'number', sensor: 'cpu.total' }];
		const [readings] = updatePanelWidget(widgets, 'widget1', { config: { rows } });
		expect(readings.height).toBe(readingsHeight({ rows }));
		expect(readings.height).toBeLessThan(94);
		expect(updatePanelWidget(widgets, 'widget2', { height: 120 })[1].height).toBe(120);
		expect(panelFit(widgets[1])).toBeNull();
	});

	it('fills in the settings a file leaves out', () => {
		expect(panelConfig(config.widgets[0])).toEqual(getMeta('readings')!.defaultConfig);
		expect(panelConfig(config.widgets[1])).toMatchObject({ label: 'Load' });
	});

	it('offers nothing a Mac cannot show', () => {
		for (const type of MENU_BAR_WIDGETS) expect(MAC_UNSUPPORTED_WIDGETS.has(type)).toBe(false);
	});
});
