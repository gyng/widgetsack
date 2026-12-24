// How widgets and templates are listed: by what they are about. The Add list, the widget guide and
// the MCP catalog all use these groups, in this order.
import {
	BUILTIN_TEMPLATE_GROUP,
	nameInSection,
	type Template,
	type TemplateGroup
} from './templates';

export const LEGACY_GROUP = 'Legacy';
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
	'Other',
	LEGACY_GROUP
];
const groupRank = (name: string): number => {
	const index = GROUPS.indexOf(name);
	return index < 0 ? GROUPS.indexOf('Basics') - 0.5 : index;
};

/** The order inside the groups, most useful first. Types not named here follow as registered. */
const TYPES = (
	'readings history gpu disks battery topproc procwatch recyclebin alerts ' +
	'clock analogclock calendar agenda countdown timer sunmoon checklist note ' +
	'nowplaying volume audioswitch audiomixer spectrum weather airquality rss ticker ' +
	'netconn ping wifi servicehealth aiusage aichat assistant transcribe ' +
	'button command monitorswitch keepawake ' +
	'text image gauge bar sparkline iframe customhtml zone spacer'
).split(' ');
const typeRank = (type: string): number => {
	const index = TYPES.indexOf(type);
	return index < 0 ? TYPES.length : index;
};

export type PaletteEntry = { type: string; label: string; category?: string };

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

/** What a template is called inside its group, which already says part of the name. */
export const templateLabel = (t: Template, group: string): string =>
	t.short ?? nameInSection(t.name, group);
