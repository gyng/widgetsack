import { describe, expect, it } from 'vitest';
import {
	addPanelWidget,
	DEFAULT_MENU_BAR_LOOK,
	isGlyph,
	MENU_BAR_WIDGETS,
	menuBarConfig,
	menuBarDraft,
	nameNewItems,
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
	],
	look: DEFAULT_MENU_BAR_LOOK
};

describe('menu bar icon', () => {
	const pixels = (...all: [number, number, number, number][]) => all.flat();
	const clear: [number, number, number, number] = [0, 0, 0, 0];

	it('knows a one-color shape from a picture', () => {
		expect(isGlyph(pixels(clear, [10, 10, 10, 255], [20, 12, 9, 255], [200, 0, 0, 90]))).toBe(true);
		expect(isGlyph(pixels(clear, [250, 0, 0, 255], [0, 0, 250, 255]))).toBe(false);
		// Without see-through parts it would be a solid square.
		expect(isGlyph(pixels([10, 10, 10, 255]))).toBe(false);
		expect(isGlyph(pixels(clear))).toBe(false);
	});
});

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

	it('offers nothing a Mac cannot show', () => {
		for (const type of MENU_BAR_WIDGETS) expect(MAC_UNSUPPORTED_WIDGETS.has(type)).toBe(false);
	});
});
