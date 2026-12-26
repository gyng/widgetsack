// How widgets and templates are listed: by what they are about. The Add list, the widget guide and
// the MCP catalog all use these groups, in this order.
import { metaCategory, type WidgetMeta } from './widget';
import {
	BUILTIN_TEMPLATE_GROUP,
	nameInSection,
	type Template,
	type TemplateGroup
} from './templates';

export const LEGACY_GROUP = 'Legacy';
/** What few people need, so the other groups stay short. */
const EXTRAS_GROUP = 'Extras';
/** A plugin's own group goes before Basics; what names no group goes under Other. */
const GROUPS = [
	'System',
	'Time and tasks',
	'Sound and media',
	'Weather and news',
	'Network',
	'AI',
	'Controls',
	'Home Assistant',
	'Basics',
	EXTRAS_GROUP,
	'Other',
	LEGACY_GROUP
];
const groupRank = (name: string): number => {
	const index = GROUPS.indexOf(name);
	return index < 0 ? GROUPS.indexOf('Basics') - 0.5 : index;
};

/** The order inside the groups, most useful first. Types not named here follow as registered. */
const TYPES = (
	'readings history vectordisplay gpu disks battery bluetooth topproc procwatch recyclebin alerts ' +
	'clock analogclock calendar agenda countdown timer sunmoon checklist note ' +
	'nowplaying lyrics volume audioswitch audiomixer spectrum tempo pitch levels weather airquality rss ticker ' +
	'netconn ping wifi servicehealth aiusage aichat assistant transcribe ' +
	'launcher button command brightness monitorswitch keepawake ' +
	'text image gauge iframe customhtml zone spacer bar sparkline'
).split(' ');
const typeRank = (type: string): number => {
	const index = TYPES.indexOf(type);
	return index < 0 ? TYPES.length : index;
};

/** What most people start with: it says something at once, and at most asks where you are. */
export const CORE_FOR_PEOPLE = [
	'clock',
	'readings',
	'nowplaying',
	'weather',
	'calendar',
	'checklist',
	'timer',
	'volume'
];
/** What an agent can build most requests from, and when to pick each. General parts, unlike the list for
 *  people: any sensor fits the first four. */
export const CORE_FOR_AGENTS: Record<string, string> = {
	readings: 'several sensors in one block, as numbers, bars, graphs or core charts',
	gauge: 'one value as a dial',
	history: 'one or more sensors over time',
	text: 'one value or a line of text, with a formula and format',
	clock: 'time or date, in any format',
	nowplaying: 'music, with its cover',
	weather: 'weather now and the next days',
	calendar: 'a month',
	button: 'something to press',
	customhtml: 'last resort: what no other widget can show'
};

export type PaletteEntry = { type: string; label: string; category?: string; styleOf?: string };
export const paletteEntry = (m: WidgetMeta): PaletteEntry => ({
	type: m.type,
	label: m.label ?? m.type,
	category: metaCategory(m),
	...(m.styleOf ? { styleOf: m.styleOf } : {})
});

/** Widgets by group, both in list order. */
export function groupWidgets<T extends { type: string; category?: string }>(
	items: readonly T[]
): { name: string; items: T[] }[] {
	const groups = new Map<string, T[]>();
	for (const item of items) {
		const name = item.category ?? 'Other';
		groups.set(name, [...(groups.get(name) ?? []), item]);
	}
	return Array.from(groups, ([name, list]) => ({
		name,
		items: list.sort((a, b) => typeRank(a.type) - typeRank(b.type))
	})).sort((a, b) => groupRank(a.name) - groupRank(b.name));
}

/** The templates worth listing: one that only wraps a widget of the same name is found as that. */
export const listedTemplates = (templates: readonly Template[]): Template[] =>
	templates.filter((t) => !t.sameAs);

export type CatalogGroup = {
	id: string;
	name: string;
	/** A group of ready-made templates that was registered, by a plugin package or as Desktop. */
	own: boolean;
	types: PaletteEntry[];
	templates: Template[];
};

/** The Add list: registered template groups first, then widgets with the templates about the same. */
export function catalogGroups(
	types: readonly PaletteEntry[],
	templateGroups: readonly TemplateGroup[]
): CatalogGroup[] {
	const own: CatalogGroup[] = [];
	const subjects = new Map<string, CatalogGroup>();
	const subject = (name: string): CatalogGroup => {
		const group = subjects.get(name) ?? { id: name, name, own: false, types: [], templates: [] };
		subjects.set(name, group);
		return group;
	};
	for (const { name, items } of groupWidgets(types)) subject(name).types = items;
	for (const { group, templates } of templateGroups) {
		if (group === BUILTIN_TEMPLATE_GROUP)
			for (const t of listedTemplates(templates)) subject(t.category ?? 'Other').templates.push(t);
		else own.push({ id: `templates:${group}`, name: group, own: true, types: [], templates });
	}
	return [...own, ...[...subjects.values()].sort((a, b) => groupRank(a.name) - groupRank(b.name))];
}

/** One row of a group: a widget or a template, with its other styles under it. */
export type CatalogRow = { styles: CatalogRow[] } & (
	| { type: PaletteEntry; template?: undefined }
	| { template: Template; type?: undefined }
);

/** The rows of a group. `flat` gives each style a row of its own, as while searching; so does a
 * group that doesn't list what it is a style of. */
export function catalogRows({ name, types, templates }: CatalogGroup, flat = false): CatalogRow[] {
	const widgets = types.map((type): CatalogRow => ({ type, styles: [] }));
	const ready = templates.map((template): CatalogRow => ({ template, styles: [] }));
	const rows = name === LEGACY_GROUP ? [...widgets, ...ready] : [...ready, ...widgets];
	if (flat) return rows;
	const hosts = new Map(rows.map((row) => [row.type?.type ?? row.template!.id, row]));
	return rows.filter((row) => {
		const host = hosts.get((row.type ?? row.template!).styleOf ?? '');
		host?.styles.push(row);
		return !host;
	});
}

/** What a template is called inside its group, which already says part of the name. */
export const templateLabel = (t: Template, group: string): string =>
	t.short ?? nameInSection(t.name, group);
