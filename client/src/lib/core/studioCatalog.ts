// What an agent can build with, in pieces small enough to read: an overview first, then the details of
// the widgets it picked, or a search. Pure; the caller supplies what is live.
import {
	askedFor,
	didYouMeanWidget,
	searchableWidget,
	wordsFound,
	type Searchable
} from './catalogSearch';
import { sensorName, sensorNeeds, sensorSubject, sensorWords } from './sensorNames';
import { builtinName, BUILTIN_THEMES } from './builtinThemes';
import { didYouMean } from './closest';
import type { Library } from './layoutTree';
import { MAX_LAUNCHER_ITEMS } from './launcher';
import { MAX_READINGS, READING_DISPLAYS, READING_FORMATS } from './readings';
import { displaySensorValue } from './sensorList';
import type { SensorValue } from './telemetry';
import { getTemplate, listTemplateGroups, type Template } from './templates';
import { CORE_FOR_AGENTS, groupWidgets, listedTemplates } from './catalogGroups';
import { getMeta, metaCategory, type ConfigField, type WidgetMeta } from './widget';

export type CatalogContext = {
	/** Widget types this computer can show. */
	types: string[];
	library?: Library;
	sensorIds: string[];
	readSensor(id: string): SensorValue | null;
	userThemes: string[];
	docs(topic: 'theming' | 'templating' | 'effects'): Promise<string>;
};
export type CatalogRequest = {
	query?: string;
	types?: string[];
	templates?: string[];
	topic?: string;
};

const LIMIT = 40;
const TOPICS = ['sensors', 'themes', 'theming', 'templating', 'effects'] as const;
const short = (value: string | undefined) => value?.split(/(?<=\.)\s/)[0] ?? '';

/** How to write the items of an App Launcher. `launcherProblem` checks them. */
const LAUNCHER_GUIDE = {
	most: MAX_LAUNCHER_ITEMS,
	target: 'an app by name or path, a file, a folder, or a web address',
	name: 'optional; named after the target',
	example: [
		{ name: 'Files', target: 'explorer' },
		{ name: 'News', target: 'https://example.com' }
	]
};

/** How to write the readings of a Readings widget. `readingProblems` checks them. */
const READING_GUIDE = {
	most: MAX_READINGS,
	show: `optional; picked to fit, or ${READING_DISPLAYS.join(', ')}. A graph needs a sensor; cores and threads chart every CPU core and read nothing else`,
	sensor: 'a sensor id, or use formula',
	formula: 'replaces sensor, e.g. "mem.total - mem.used.bytes"',
	label: 'optional; named after the sensor. Core charts have none',
	format: `optional; automatic, or ${READING_FORMATS.join(', ')}`,
	unit: 'optional text after the value',
	'min, max': 'optional ends of a bar or graph',
	'warn, alert': 'optional limits that change the color',
	below: 'true when low values are the problem',
	color: 'optional CSS color',
	id: 'optional; keeps a reading the same for CSS when readings move',
	example: [
		{ show: 'bar', sensor: 'cpu.total', warn: 80, alert: 95 },
		{ show: 'graph', sensor: 'net.down', label: 'Download' },
		{ show: 'number', formula: 'mem.total - mem.used.bytes', label: 'Free memory', format: 'bytes' }
	]
};

const field = (f: ConfigField, meta: WidgetMeta) => {
	const { showWhen: _hidden, needs: _needs, group: _group, details, ...rest } = f;
	const value = meta.defaultConfig?.[f.key] ?? f.default;
	return {
		...rest,
		...(value === undefined ? {} : { default: value }),
		// Filled when the widget runs, so an agent can't choose from it.
		...(f.kind === 'select' && f.catalog
			? { options: 'devices of this computer; leave it out for the usual one' }
			: {}),
		...(f.kind === 'readings' ? { rows: READING_GUIDE } : {}),
		...(f.kind === 'launcher' ? { items: LAUNCHER_GUIDE } : {}),
		...(details ? { help: [f.help, details].filter(Boolean).join(' ') } : {})
	};
};

/** Everything needed to use one widget type. */
export function describeWidget(meta: WidgetMeta) {
	const declared = new Set((meta.configFields ?? []).map((f) => f.key));
	const others = Object.entries(meta.defaultConfig ?? {}).filter(([key]) => !declared.has(key));
	return {
		type: meta.type,
		label: meta.label,
		about: meta.description,
		sensor:
			(meta.binds ?? 'scalar') === 'none'
				? 'finds its own data; do not set "sensor"'
				: `needs a ${meta.binds ?? 'scalar'} sensor`,
		defaultSensor: meta.defaultSensor,
		defaultSize: meta.defaultSize,
		sizesToContent: meta.intrinsic,
		config: (meta.configFields ?? []).map((f) => field(f, meta)),
		...(others.length ? { otherConfig: Object.fromEntries(others) } : {}),
		// The look of these widgets is their CSS: replacing it without this starts from nothing.
		...(meta.defaultCss ? { defaultCss: meta.defaultCss } : {})
	};
}

const describeTemplate = (t: Template) => ({
	id: t.id,
	name: t.name,
	about: t.description,
	size: t.size,
	...(t.params?.length
		? {
				options: Object.fromEntries(
					t.params.map((p) => [p.key, p.choices?.map((c) => c.value) ?? 'text'])
				)
			}
		: {})
});

const metasOf = (context: CatalogContext) =>
	context.types.flatMap((type) => getMeta(type) ?? []).filter((m) => m.type !== 'spacer');
const allTemplates = () => listTemplateGroups().flatMap((g) => listedTemplates(g.templates));
const allThemes = (context: CatalogContext) => [
	...BUILTIN_THEMES.map((t) => ({ theme: builtinName(t.id), name: t.name, group: t.group })),
	...context.userThemes.map((name) => ({ theme: name, name, group: 'yours' }))
];
const reading = (context: CatalogContext, id: string) => {
	const value = context.readSensor(id);
	if (value) return displaySensorValue(id, value);
	const needs = sensorNeeds(id);
	return needs ? `no value yet; ${needs}` : 'no value yet';
};
const readings = (context: CatalogContext, ids: string[]) =>
	Object.fromEntries(ids.map((id) => [id, reading(context, id)]));

function overview(context: CatalogContext) {
	const widgets: Record<string, Record<string, string>> = {};
	const listed = metasOf(context).map((meta) => ({
		type: meta.type,
		category: metaCategory(meta),
		about: meta.replacedBy
			? `Replaced by ${meta.replacedBy}; use that for new widgets.`
			: short(meta.description)
	}));
	for (const { name, items } of groupWidgets(listed))
		widgets[name] = Object.fromEntries(items.map(({ type, about }) => [type, about]));
	return {
		core: Object.fromEntries(
			Object.entries(CORE_FOR_AGENTS).filter(([type]) => listed.some((w) => w.type === type))
		),
		widgets,
		templates: Object.fromEntries(allTemplates().map((t) => [t.id, short(t.description)])),
		myWidgets: context.library?.defs.map((d) => d.name) ?? [],
		sensorGroups: [...new Set(context.sensorIds.map((id) => id.split('.')[0]))],
		topics: TOPICS,
		next: 'Build from "core" unless another widget or a template fits better. Pass "types" for the config of the widgets you picked, "templates" for template options, or "query" to search everything.'
	};
}

function search(context: CatalogContext, query: string) {
	const words = askedFor(query);
	const all = find(context, words, 'every');
	const any = words.length > 1 && all.count < 3;
	// Few things match "cpu temperature" as a whole; what matches a part of it is still a lead.
	return {
		...(any ? { note: 'Few exact matches; these match some of the words.' } : {}),
		...(any ? find(context, words, 'some') : all).found
	};
}

function find(context: CatalogContext, words: string[], how: 'every' | 'some') {
	const enough = how === 'every' ? words.length : 1;
	/** What the words find, those that match most of them first. */
	const matches = <T>(items: T[], as: (item: T) => Searchable): T[] =>
		items
			.map((item) => ({ item, found: wordsFound(words, as(item)) }))
			.filter(({ found }) => found >= enough)
			.sort((x, y) => y.found - x.found)
			.map(({ item }) => item);
	const widgets = matches(metasOf(context), (m) => searchableWidget(m.type, metaCategory(m)));
	const templates = matches(allTemplates(), (t) => ({
		name: t.name,
		id: t.id,
		about: [t.description, t.category]
	}));
	const sensors = matches([...context.sensorIds], (id) => ({
		name: sensorName(id) ?? id,
		about: [id, sensorSubject(id), sensorWords(id)]
	}));
	const themes = matches(allThemes(context), (t) => ({ name: t.name, about: [t.group] }));
	const saved = matches(context.library?.defs ?? [], (d) => ({ name: d.name }));
	const cut = <T>(items: T[]) => items.slice(0, LIMIT);
	const count = [widgets, templates, sensors, themes, saved].reduce((n, l) => n + l.length, 0);
	const found = {
		widgets: Object.fromEntries(cut(widgets).map((m) => [m.type, short(m.description)])),
		templates: cut(templates).map(describeTemplate),
		myWidgets: cut(saved).map((d) => d.name),
		sensors: readings(context, cut(sensors)),
		themes: cut(themes),
		...(sensors.length > LIMIT ? { more: `${sensors.length - LIMIT} more sensors match` } : {})
	};
	return { count, found };
}

/** Answer one catalog request. Unknown names are errors that suggest the right one. */
export async function studioCatalog(request: CatalogRequest, context: CatalogContext) {
	const { types, templates, topic, query } = request;
	if (types?.length || templates?.length) {
		const widgets = (types ?? []).map((type) => {
			const meta = context.types.includes(type) ? getMeta(type) : undefined;
			if (!meta)
				throw new Error(
					`There is no widget type "${type}" on this computer.${didYouMeanWidget(type, context.types)}`
				);
			return describeWidget(meta);
		});
		const found = (templates ?? []).map((id) => {
			const template = getTemplate(id);
			if (!template) {
				const ids = allTemplates().map((t) => t.id);
				throw new Error(`There is no template "${id}".${didYouMean(id, ids)}`);
			}
			return describeTemplate(template);
		});
		return { ...(types ? { widgets } : {}), ...(templates ? { templates: found } : {}) };
	}
	if (topic === 'sensors') return { sensors: readings(context, context.sensorIds) };
	if (topic === 'themes') return { themes: allThemes(context) };
	if (topic === 'theming' || topic === 'templating' || topic === 'effects')
		return { topic, text: await context.docs(topic) };
	if (topic) throw new Error(`There is no topic "${topic}". Topics: ${TOPICS.join(', ')}`);
	return query?.trim() ? search(context, query) : overview(context);
}
