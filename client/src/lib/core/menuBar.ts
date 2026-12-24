// The macOS menu bar: the readings beside the icon and the widgets in the panel under it. Pure: how the
// file (widgetsack/src/menubar.rs) maps to what Studio edits. The backend draws the text.
import { readingLabel, type ReadingRow } from './readings';
import { getMeta, type ReadSensor } from './widget';

/** Mirrors `Config` in widgetsack/src/menubar.rs. */
export type MenuBarConfig = {
	enabled: boolean;
	items: { sensor: string; label: string }[];
	widgets: MenuBarWidget[];
};
export type MenuBarWidget = {
	type: string;
	height: number;
	config: Record<string, unknown>;
	sensor?: string;
};

export const MAX_MENU_BAR_ITEMS = 8;
export const MAX_MENU_BAR_WIDGETS = 12;

/** Widgets that work in the panel: they show something, and need nothing from a layout. */
export const MENU_BAR_WIDGETS: ReadonlySet<string> = new Set([
	'readings',
	'clock',
	'calendar',
	'nowplaying',
	'volume',
	'keepawake',
	'battery',
	'wifi',
	'netconn',
	'ping',
	'disks',
	'topproc',
	'history',
	'sparkline',
	'gauge',
	'bar',
	'weather',
	'aiusage'
]);

/** The same with ids, so an open item stays open as the list changes. */
export type MenuBarDraft = {
	enabled: boolean;
	items: ReadingRow[];
	widgets: (MenuBarWidget & { id: string })[];
};

export const menuBarDraft = ({ enabled, items, widgets }: MenuBarConfig): MenuBarDraft => ({
	enabled,
	items: items.map(({ sensor, label }, i) => ({
		id: `row${i + 1}`,
		sensor,
		show: 'number',
		...(label ? { label } : {})
	})),
	widgets: widgets.map((widget, i) => ({ ...widget, id: `widget${i + 1}` }))
});

export const menuBarConfig = ({ enabled, items, widgets }: MenuBarDraft): MenuBarConfig => ({
	enabled,
	items: items.flatMap(({ sensor, label = '' }) => (sensor ? [{ sensor, label }] : [])),
	widgets: widgets.map(({ id: _id, ...widget }) => widget)
});

/** Name a reading when it is added. After that an empty label means none: the menu bar is narrow. */
export const nameNewItems = (before: ReadingRow[], after: ReadingRow[]): ReadingRow[] =>
	after.map((row) =>
		before.some(({ id }) => id === row.id) ? row : { ...row, label: readingLabel(row) }
	);

/** A panel widget's settings over the defaults of its type. */
export const panelConfig = ({ type, config }: MenuBarWidget): Record<string, unknown> => ({
	...getMeta(type)?.defaultConfig,
	...config
});

/** The height a widget's content needs, or null when the height is yours to choose. */
export const panelFit = (widget: MenuBarWidget, read?: ReadSensor): number | null =>
	getMeta(widget.type)?.fitHeight?.(panelConfig(widget), read) ?? null;

export function addPanelWidget(
	widgets: MenuBarDraft['widgets'],
	type: string,
	read?: ReadSensor
): MenuBarDraft['widgets'] {
	let n = widgets.length + 1;
	while (widgets.some(({ id }) => id === `widget${n}`)) n++;
	const meta = getMeta(type);
	const widget: MenuBarWidget = { type, height: meta?.defaultSize?.h ?? 60, config: {} };
	if (['scalar', 'series'].includes(meta?.binds ?? 'scalar')) widget.sensor = 'cpu.total';
	return [
		...widgets,
		{ ...widget, height: panelFit(widget, read) ?? widget.height, id: `widget${n}` }
	];
}

/** Change one widget. A widget that fits its content follows it. */
export const updatePanelWidget = (
	widgets: MenuBarDraft['widgets'],
	id: string,
	patch: Partial<MenuBarWidget>,
	read?: ReadSensor
): MenuBarDraft['widgets'] =>
	widgets.map((widget) => {
		if (widget.id !== id) return widget;
		const next = { ...widget, ...patch };
		return { ...next, height: panelFit(next, read) ?? next.height };
	});
