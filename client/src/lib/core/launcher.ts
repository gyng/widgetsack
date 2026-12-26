// The apps, folders and web pages of a Launcher widget. Pure; opening one is an `open` action (macro.ts).
import type { WidgetMeta } from './widget';

/** Mirrors `InstalledApp` in widgetsack/src/apps.rs. */
export type InstalledApp = { name: string; target: string };

export type LauncherItem = {
	id: string;
	/** What it is called; '' takes a name from the target. */
	name: string;
	/** An app, a file, a folder or a web address. */
	target: string;
};

export const MAX_LAUNCHER_ITEMS = 40;

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The items in a config, which can be hand-written. Every id is there once. */
export function launcherItems(value: unknown): LauncherItem[] {
	if (!Array.isArray(value)) return [];
	const ids = new Set<string>();
	const items: LauncherItem[] = [];
	for (const raw of value.slice(0, MAX_LAUNCHER_ITEMS)) {
		if (!raw || typeof raw !== 'object') continue;
		const { id, name, target } = raw as Record<string, unknown>;
		let own = textOf(id) || 'item';
		for (let n = 2; ids.has(own); n++) own = `${textOf(id) || 'item'}-${n}`;
		ids.add(own);
		items.push({ id: own, name: textOf(name), target: textOf(target) });
	}
	return items;
}

/** What is wrong with a list an agent wrote, or null. */
export function launcherProblem(value: unknown): string | null {
	const fits =
		Array.isArray(value) &&
		value.length <= MAX_LAUNCHER_ITEMS &&
		value.every((item) => textOf(item?.target).trim() !== '');
	return fits
		? null
		: `a list of at most ${MAX_LAUNCHER_ITEMS} items, each {"name": "Files", "target": "explorer"}`;
}

export const addItem = (items: readonly LauncherItem[], app: InstalledApp): LauncherItem[] =>
	launcherItems([...items, { id: 'item', ...app }]);

export const updateItem = (
	items: readonly LauncherItem[],
	id: string,
	patch: Partial<LauncherItem>
): LauncherItem[] => items.map((item) => (item.id === id ? { ...item, ...patch } : item));

export const isWebPage = (target: string): boolean => /^https?:\/\//i.test(target.trim());

/** The name under an icon: the given one, a web page's site, or the last part of a path. */
export function itemName({ name, target }: Pick<LauncherItem, 'name' | 'target'>): string {
	if (name.trim()) return name.trim();
	const path = target.trim();
	if (isWebPage(path)) return path.replace(/^https?:\/\/(www\.)?/i, '').split(/[/?#]/)[0];
	const last = path.split(/[\\/]/).filter(Boolean).at(-1) ?? '';
	return last.replace(/\.(exe|lnk|app)$/i, '');
}

/** Stands in for an icon. */
export const itemLetter = (name: string): string => [...name][0]?.toUpperCase() ?? '?';

/** For the picture in the Add list, where no app is chosen yet. */
export const SAMPLE_ITEMS: LauncherItem[] = ['Files', 'Music', 'Photos', 'Games'].map((name) => ({
	id: name,
	name,
	target: name
}));

export const LAUNCHER_META: WidgetMeta = {
	type: 'launcher',
	label: 'App Launcher',
	category: 'Controls',
	description: 'Your apps, folders and websites as a row or grid of icons. Click one to open it.',
	binds: 'none',
	interactive: true,
	defaultSize: { w: 320, h: 84 },
	defaultConfig: { items: [], size: 48, labels: true, cols: 0 },
	configFields: [
		{
			key: 'items',
			label: 'Items',
			kind: 'launcher',
			group: 'Data',
			help: 'what to show, in order'
		},
		{
			key: 'size',
			label: 'Icon size',
			kind: 'number',
			min: 16,
			max: 128,
			step: 4,
			group: 'Appearance',
			help: 'in pixels'
		},
		{
			key: 'cols',
			label: 'Icons per row',
			kind: 'number',
			min: 0,
			max: MAX_LAUNCHER_ITEMS,
			step: 1,
			group: 'Appearance',
			help: '0 = as many as fit'
		},
		{
			key: 'labels',
			label: 'Show names',
			kind: 'toggle',
			group: 'Appearance',
			help: 'under each icon'
		}
	]
};
