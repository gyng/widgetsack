// The edits an agent can make over MCP. `decodeStudioOps` checks a batch against one table of fields
// and says exactly what is wrong; `applyStudioOps` applies it to a copy of the layout. Both are pure.
// The table must match the schema agents see (widgetsack/src/mcp/tools.json; tested).
import { didYouMeanWidget } from './catalogSearch';
import { didYouMean } from './closest';
import { definitionReaches } from './groupReferences';
import { parseCondition } from './condition';
import { scanCssThreats } from './cssThreats';
import {
	applyDesignPreset,
	DESIGN_DENSITIES,
	DESIGN_STYLES,
	type DesignDensity,
	type DesignStyle
} from './designPresets';
import { findNode, findParent } from './layoutEdit';
import { LAYOUT_MODES, type LayoutMode } from './layoutTree';
import {
	container,
	emptyRoot,
	group,
	isContainer,
	isGroup,
	isLeaf,
	leaf,
	type Container,
	type Group,
	type LayoutNode,
	type Leaf,
	type Library,
	type WidgetDef,
	type MonitorLayout,
	withUnit,
	type Rect,
	type WidgetInstance
} from './layoutTree';
import { agentUnitRefusal, sanitizeAssistantConfig } from './llm';
import { withDisplays } from './readings';
import { parseBackgroundSpec } from './background';
import { MAX_CELL_GAP, MAX_COLS, parseGridSpec, rectOf, sameRect, usualGrid } from './cells';
import { cellsFor, floatingBox, isZone, keepInMode, placed } from './layoutMode';
import {
	atCorner,
	besideRect,
	CORNERS,
	firstFreeSpot,
	usualSpacing,
	type Corner,
	type Side,
	type Size
} from './placement';
import { relabel } from './sensorNames';
import { intrinsicSize, resolveGroup } from './solve';
import { readNode } from './studioOutline';
import { cssBraceImbalance } from './style';
import { freshIds, getTemplate, instantiateTemplate, listTemplateGroups } from './templates';
import { safeTokenEntry, type Tokens } from './tokens';
import { configureWidget, createWidget, getMeta, listMetas, type ReadSensor } from './widget';

type Data = Record<string, unknown>;
/** Everything that places a node: containers and widgets take the parts that apply to them. */
export type LayoutPatch = Partial<
	Omit<Container, 'id' | 'kind' | 'children' | 'bounds' | 'condition'> & Omit<Leaf, 'id' | 'unit'>
> & { w?: number; h?: number };

/** A widget, or a container with widgets in it, described in one piece. */
export type NodeSpec = LayoutPatch & {
	ref?: string;
	kind?: Container['kind'];
	children?: NodeSpec[];
	condition?: unknown;
	type?: string;
	sensor?: string;
	config?: Data;
	css?: string;
	tokens?: Tokens;
	template?: string;
	options?: Record<string, string>;
	widget?: string;
	params?: Data;
};

/** A free place in words: an edge, corner or the middle, or a side of another node. */
export type At = Corner | { side: Side; of: string } | CellAt;
/** In grid mode, counted from 1. Without a size it keeps its own. */
type CellAt = { col: number; row: number; w?: number; h?: number };
/** Where everything is on screen, to find free places. Without it, what is added goes in `root`. */
export type Stage = { area: Rect; boxes: ReadonlyMap<string, Rect> };

export type StudioOp =
	| {
			op: 'insert';
			parent?: string;
			index?: number;
			node: NodeSpec;
			rect?: Rect;
			at?: At;
			size?: Size;
	  }
	| { op: 'remove'; id: string }
	| { op: 'move'; id: string; parent?: string; index?: number }
	| { op: 'place'; id: string; rect?: Rect; at?: At }
	| { op: 'duplicate'; id: string; ref?: string; at?: At }
	| { op: 'saveWidget'; id: string; name: string }
	| { op: 'setBackground'; background: Data | null }
	| { op: 'setMode'; mode: LayoutMode; grid?: Data }
	| { op: 'setConfig'; id: string; config: Data }
	| { op: 'setSensor'; id: string; sensor: string }
	| { op: 'setStyle'; id: string; css: string }
	| { op: 'setTokens'; id: string; tokens: Tokens }
	| { op: 'setLayout'; id: string; layout: LayoutPatch }
	| { op: 'setCondition'; id: string; condition: unknown }
	| {
			op: 'applyDesignPreset';
			id: string;
			style: DesignStyle;
			density: DesignDensity;
			replace?: boolean;
	  }
	| { op: 'clear' };

export type StudioOpsResult = {
	monitor: MonitorLayout;
	applied: number;
	/** Every node that was added, in order; `refs` maps the names the batch gave them to their ids. */
	addedIds: string[];
	refs: Record<string, string>;
	errors: string[];
	/** The saved widgets, when the batch added one. */
	library?: Library;
};

export const MAX_OPS = 64;
const MAX_NODES = 200;
const MAX_DEPTH = 16;

const record = (value: unknown): value is Data =>
	!!value && typeof value === 'object' && !Array.isArray(value);
const number = (value: unknown, low: number, high: number): value is number =>
	typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;

/** Returns what is wrong with a value, or null. */
type Check = (value: unknown) => string | null;
const want = (text: string, ok: (value: unknown) => boolean): Check => {
	return (value) =>
		ok(value) ? null : `must be ${text}, not ${JSON.stringify(value) ?? 'missing'}`;
};
const oneOf = (values: readonly string[]): Check =>
	want(`one of ${values.join(', ')}`, (v) => typeof v === 'string' && values.includes(v));
const text: Check = want(
	'text of 1 to 8192 characters',
	(v) => typeof v === 'string' && v.length > 0 && v.length <= 8192
);
const flag = want('true or false', (v) => typeof v === 'boolean');
const object = want('an object', record);
const between = (low: number, high: number) =>
	want(`a number from ${low} to ${high}`, (v) => number(v, low, high));
const inset = want(
	'a number, or {t,r,b,l}',
	(v) =>
		number(v, 0, 1000) ||
		(record(v) &&
			Object.keys(v).length === 4 &&
			['t', 'r', 'b', 'l'].every((side) => number(v[side], -1000, 1000)))
);
const tracks = want(
	'a list of positive numbers',
	(v) => Array.isArray(v) && v.length <= 24 && v.every((n) => number(n, 0.01, 1000))
);
/** What is wrong with a stylesheet from an agent, or null. */
export const cssProblem: Check = (value) => {
	if (typeof value !== 'string' || value.length > 32_768)
		return 'must be text of up to 32768 characters';
	if (cssBraceImbalance(value)) return 'has unbalanced braces';
	const threats = scanCssThreats(value);
	return threats.length
		? `is refused: ${threats.map((t) => t.detail).join('; ')}. Styles cannot load anything from outside the app or cover the screen`
		: null;
};
/** What is wrong with a set of CSS variables, or null. '' as a value clears one. */
export const tokenProblem: Check = (value) => {
	if (!record(value)) return 'must be an object of CSS variables';
	for (const [key, v] of Object.entries(value)) {
		if (!safeTokenEntry(key, v))
			return `has a bad entry ${key}; use names like --np-accent and one CSS value as text`;
		const problem = cssProblem(`a { ${key}: ${String(v)}; }`);
		if (problem) return `value of ${key} ${problem}`;
	}
	return null;
};
const rect: Check = want(
	'{x,y,w,h} with w and h from 1 to 10000',
	(v) =>
		record(v) &&
		number(v.x, -100_000, 100_000) &&
		number(v.y, -100_000, 100_000) &&
		number(v.w, 1, 10_000) &&
		number(v.h, 1, 10_000)
);

type Fields = Record<string, Check>;
const LEAF_LAYOUT: Fields = {
	basis: want(
		'a number of pixels, "auto", "content" or {"fr":1}',
		(v) =>
			v === 'auto' ||
			v === 'content' ||
			number(v, 0, 10_000) ||
			(record(v) && number(v.fr, 0.01, 1000))
	),
	margin: inset,
	pad: inset,
	halign: oneOf(['left', 'center', 'right', 'fill']),
	valign: oneOf(['top', 'middle', 'bottom', 'fill']),
	w: between(1, 10_000),
	h: between(1, 10_000)
};
const BOX_LAYOUT: Fields = {
	basis: LEAF_LAYOUT.basis,
	margin: inset,
	pad: inset,
	gap: between(0, 1000),
	align: oneOf(['start', 'center', 'end', 'stretch']),
	justify: oneOf(['start', 'center', 'end', 'between', 'around']),
	overlap: flag,
	cols: between(1, 24),
	rows: between(1, 24),
	colFr: tracks,
	rowFr: tracks,
	cellW: between(1, 10_000),
	cellH: between(1, 10_000),
	aspect: between(0.01, 100)
};
const condition: Check = want(
	'{"kind":"sensor","sensorId":…,"op":">","value":…}, {"kind":"appOpen","matchExe":…} or null',
	(v) => v === null || parseCondition(v) !== undefined
);
const ref = want(
	'letters, digits, - or _',
	(v) => typeof v === 'string' && /^[\w-]{1,64}$/.test(v)
);
const SIDES = ['above', 'below', 'left', 'right'];
const cell = (v: unknown) => Number.isInteger(v) && number(v, 1, MAX_COLS);
const inCells = (v: Data) =>
	cell(v.col) &&
	cell(v.row) &&
	Object.entries(v).every(([key, n]) => ['col', 'row', 'w', 'h'].includes(key) && cell(n));
const grid = want(
	`{"cols":1 to ${MAX_COLS},"gap":0 to ${MAX_CELL_GAP}}, either of which can be left out`,
	(v) =>
		record(v) &&
		Object.keys(v).every((key) => key === 'cols' || key === 'gap') &&
		(v.cols === undefined || cell(v.cols)) &&
		(v.gap === undefined || number(v.gap, 0, MAX_CELL_GAP))
);
const at = want(
	`one of ${CORNERS.join(', ')}, {"side":"below","of":"<id>"} with a side of ${SIDES.join(', ')}, or in grid mode {"col":1,"row":1} with an optional w and h in cells`,
	(v) =>
		typeof v === 'string'
			? CORNERS.includes(v as Corner)
			: record(v) &&
				(inCells(v) ||
					(Object.keys(v).length === 2 &&
						SIDES.includes(v.side as string) &&
						typeof v.of === 'string' &&
						v.of !== ''))
);
const size = want(
	'{w,h} from 1 to 10000',
	(v) => record(v) && number(v.w, 1, 10_000) && number(v.h, 1, 10_000)
);
const widgetName = want(
	'a name of 1 to 64 characters',
	(v) => typeof v === 'string' && v.trim() !== '' && v.length <= 64
);
/** Agents choose colors and files the user already has, never something from the network. */
const background = want(
	'null, {"kind":"color","src":"#101418"} or {"kind":"image","src":"<file in the wallpapers folder>"}, with optional fit, opacity, dim, mute and loop',
	(v) => {
		if (v === null) return true;
		const spec = parseBackgroundSpec(v);
		if (!spec || !record(v) || Object.keys(v).some((key) => !Object.hasOwn(spec, key)))
			return false;
		if (spec.kind === 'color')
			return /^(#[\da-f]{3,8}|[a-z]+|(rgb|hsl|oklch)a?\([\d\s.,%/-]+\))$/i.test(spec.src!);
		return spec.kind !== 'web' && !/[\\/:]/.test(spec.src!);
	}
);
const index = want('a whole number from 0', (v) => Number.isInteger(v) && (v as number) >= 0);
const kind = oneOf(['row', 'col', 'grid']);
const list = want('a list', Array.isArray);

const NODES: Record<'kind' | 'type' | 'template' | 'widget', Fields> = {
	kind: { kind, ref, children: list, condition, ...BOX_LAYOUT },
	type: {
		type: text,
		ref,
		sensor: text,
		config: object,
		css: cssProblem,
		tokens: tokenProblem,
		...LEAF_LAYOUT
	},
	template: {
		template: text,
		ref,
		options: object,
		css: cssProblem,
		tokens: tokenProblem,
		...LEAF_LAYOUT
	},
	widget: {
		widget: text,
		ref,
		params: object,
		css: cssProblem,
		tokens: tokenProblem,
		...LEAF_LAYOUT
	}
};

/** Fields each edit needs, then the ones it may have. */
export const OP_FIELDS: Record<StudioOp['op'], [need: Fields, may: Fields]> = {
	insert: [{ node: object }, { parent: text, index, rect, at, size }],
	remove: [{ id: text }, {}],
	move: [{ id: text }, { parent: text, index }],
	place: [{ id: text }, { rect, at }],
	duplicate: [{ id: text }, { ref, at }],
	saveWidget: [{ id: text, name: widgetName }, {}],
	setBackground: [{ background }, {}],
	setMode: [{ mode: oneOf([...LAYOUT_MODES]) }, { grid }],
	setConfig: [{ id: text, config: object }, {}],
	setSensor: [{ id: text, sensor: text }, {}],
	setStyle: [{ id: text, css: cssProblem }, {}],
	setTokens: [{ id: text, tokens: tokenProblem }, {}],
	setLayout: [{ id: text, layout: object }, {}],
	setCondition: [{ id: text, condition }, {}],
	applyDesignPreset: [
		{
			id: text,
			style: oneOf(DESIGN_STYLES.map((p) => p.id)),
			density: oneOf(DESIGN_DENSITIES.map((p) => p.id))
		},
		{ replace: flag }
	],
	clear: [{}, {}]
};
export const NODE_FIELDS = [...new Set(Object.values(NODES).flatMap((f) => Object.keys(f)))];
export const LAYOUT_FIELDS = [...new Set(Object.keys({ ...LEAF_LAYOUT, ...BOX_LAYOUT }))];

function checkFields(value: Data, need: Fields, may: Fields, at: string, errors: string[]): void {
	for (const [key, check] of Object.entries(need)) {
		const problem = check(value[key]);
		if (problem) errors.push(`${at}.${key} ${problem}`);
	}
	const known = { ...need, ...may };
	for (const key of Object.keys(value)) {
		if (!Object.hasOwn(known, key)) {
			const names = Object.keys(known);
			errors.push(
				`${at} has no field "${key}".${didYouMean(key, names)} Fields: ${names.join(', ')}`
			);
		} else if (Object.hasOwn(may, key)) {
			const problem = may[key](value[key]);
			if (problem) errors.push(`${at}.${key} ${problem}`);
		}
	}
}

function checkNode(
	value: unknown,
	at: string,
	errors: string[],
	seen: { count: number },
	depth = 0
) {
	if (!record(value)) return void errors.push(`${at} must be an object`);
	if (++seen.count > MAX_NODES || depth > MAX_DEPTH)
		return void errors.push(`${at}: too many nodes; use at most ${MAX_NODES}, ${MAX_DEPTH} deep`);
	const kinds = (Object.keys(NODES) as (keyof typeof NODES)[]).filter((key) => key in value);
	if (kinds.length !== 1)
		return void errors.push(
			`${at} needs exactly one of "kind" (a container), "type" (a widget), "template" or "widget" (one of My widgets)`
		);
	const { [kinds[0]]: first, ...rest } = NODES[kinds[0]];
	checkFields(value, { [kinds[0]]: first }, rest, at, errors);
	if (Array.isArray(value.children))
		value.children.forEach((child, i) =>
			checkNode(child, `${at}.children[${i}]`, errors, seen, depth + 1)
		);
}

/** Whether a group has a place of its own on the monitor, which `config` holds. */
const isPlaced = ({ config }: Group) =>
	typeof config?.x === 'number' || typeof config?.w === 'number';

/** Check a whole batch. Throws with every problem found, so nothing half-valid reaches the editor. */
export function decodeStudioOps(value: unknown): StudioOp[] {
	if (!Array.isArray(value) || value.length === 0 || value.length > MAX_OPS)
		throw new Error(`"ops" must be a list of 1 to ${MAX_OPS} edits.`);
	const errors: string[] = [];
	const seen = { count: 0 };
	value.forEach((item, i) => {
		const at = `ops[${i}]`;
		if (!record(item) || typeof item.op !== 'string' || !Object.hasOwn(OP_FIELDS, item.op)) {
			const name = record(item) ? String(item.op) : '';
			const names = Object.keys(OP_FIELDS);
			errors.push(`${at}.op must be one of ${names.join(', ')}.${didYouMean(name, names)}`);
			return;
		}
		const { op, ...rest } = item;
		const [need, may] = OP_FIELDS[op as StudioOp['op']];
		checkFields(rest, need, may, at, errors);
		if (op === 'insert' && record(rest.node)) checkNode(rest.node, `${at}.node`, errors, seen);
		if (op === 'setLayout' && record(rest.layout))
			checkFields(rest.layout, {}, { ...LEAF_LAYOUT, ...BOX_LAYOUT }, `${at}.layout`, errors);
	});
	if (errors.length) throw new Error(errors.join('\n'));
	return value as StudioOp[];
}

const pick = (source: Data, fields: Fields): Data =>
	Object.fromEntries(Object.keys(fields).flatMap((k) => (k in source ? [[k, source[k]]] : [])));

/** Every widget in a tree by its full id, with saved widgets and their options filled in. */
function widgetsIn(node: LayoutNode, library?: Library, prefix = ''): Map<string, WidgetInstance> {
	if (isContainer(node))
		return new Map(node.children.flatMap((child) => [...widgetsIn(child, library, prefix)]));
	const { unit } = node;
	return isGroup(unit)
		? widgetsIn(resolveGroup(unit, library).child, library, `${prefix}${node.id}/`)
		: new Map([[prefix + node.id, unit]]);
}

/** The styles in a tree, by rendered id: its widgets' and its groups'. */
function stylesIn(
	node: LayoutNode,
	library?: Library,
	prefix = ''
): Map<string, Pick<WidgetInstance, 'css' | 'tokens'>> {
	if (isContainer(node))
		return new Map(node.children.flatMap((child) => [...stylesIn(child, library, prefix)]));
	const { unit } = node;
	const inside = isGroup(unit)
		? stylesIn(resolveGroup(unit, library).child, library, `${prefix}${node.id}/`)
		: [];
	return new Map([[prefix + node.id, unit], ...inside]);
}

/** The ids in a tree that share its prefix: not those inside its groups. */
const ownIds = (node: LayoutNode): string[] => [
	node.id,
	...(isContainer(node) ? node.children.flatMap(ownIds) : [])
];

const renamed = (node: LayoutNode, names: Map<string, string>): LayoutNode => {
	const id = names.get(node.id)!;
	return isContainer(node)
		? { ...node, id, children: node.children.map((child) => renamed(child, names)) }
		: { ...node, id, unit: { ...node.unit, id } };
};

/** A change to one node, given the kind of container it is in; null takes it out. */
type Change = (node: LayoutNode, within?: Container['kind']) => LayoutNode | null;

/** Set variables; an empty value goes back to the theme's. */
const mergeTokens = (tokens: Tokens | undefined, changes: Tokens): Tokens =>
	Object.fromEntries(Object.entries({ ...tokens, ...changes }).filter(([, value]) => value !== ''));

/** Where a free node is, and how large. */
const ownSize = (node: LayoutNode, library?: Library): Size => {
	const { w, h } = isContainer(node) ? intrinsicSize(node, library) : floatingBox(node, library);
	return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
};

/** Whether widgets of this type show a sensor; the rest find their own data. */
const showsSensor = (type: string) => (getMeta(type)?.binds ?? 'scalar') !== 'none';

/** Show another sensor. A label or unit that came with the old one follows. */
const rebound = (unit: WidgetInstance, sensor: string): WidgetInstance => {
	const meta = getMeta(unit.type);
	const from = { sensor: meta?.defaultSensor, config: meta?.defaultConfig };
	return { ...unit, sensor, config: { ...unit.config, ...relabel(unit, sensor, from) } };
};

/** Apply a checked batch to a copy of `monitor`. Every edit is tried so that all problems are reported
 * at once; the caller keeps the result only when `errors` is empty. `editing` is the saved widget being
 * edited, if any: it must not contain itself. With `docksOnly` nothing has a free placement. */
export function applyStudioOps(
	monitor: MonitorLayout,
	ops: StudioOp[],
	makeId: (type: string) => string,
	saved?: Library,
	read?: ReadSensor,
	editing?: string,
	docksOnly = !!editing,
	stage?: Stage
): StudioOpsResult {
	let current = monitor;
	let library = saved;
	const result: StudioOpsResult = { monitor, applied: 0, addedIds: [], refs: {}, errors: [] };
	const resolve = (id: string): string =>
		id.startsWith('$') ? (result.refs[id.slice(1)] ?? id) : id;

	const configured = (unit: WidgetInstance, given: Data, fail: (why: string) => void) => {
		const lists = getMeta(unit.type)?.configFields?.filter((f) => f.kind === 'readings') ?? [];
		const filled = lists.flatMap(({ key }) =>
			key in given ? [[key, withDisplays(given[key])]] : []
		);
		const config = { ...given, ...Object.fromEntries(filled) };
		const safe = sanitizeAssistantConfig(unit.type, config);
		safe.errors.forEach(fail);
		return configureWidget(unit, { ...unit.config, ...safe.config }, read);
	};

	const build = (spec: NodeSpec, fail: (why: string) => void): LayoutNode | null => {
		const name = (id: string) => {
			result.addedIds.push(id);
			if (spec.ref) {
				if (Object.hasOwn(result.refs, spec.ref)) fail(`ref "${spec.ref}" is used twice`);
				result.refs[spec.ref] = id;
			}
			return id;
		};
		const place = (node: Leaf): Leaf => {
			const { w: _w, h: _h, ...layout } = pick(spec, LEAF_LAYOUT);
			return { ...node, ...layout };
		};
		if (spec.kind) {
			const id = name(makeId(spec.kind));
			const children = (spec.children ?? []).flatMap((child) => build(child, fail) ?? []);
			const shown = parseCondition(spec.condition);
			return container(id, spec.kind, children, {
				...(spec.kind === 'grid' ? { cols: 2, rows: 1 } : {}),
				align: 'stretch',
				...pick(spec, BOX_LAYOUT),
				...(shown ? { condition: shown } : {})
			});
		}
		const look = {
			...(spec.css === undefined ? {} : { css: spec.css }),
			...(spec.tokens ? { tokens: mergeTokens(undefined, spec.tokens) } : {})
		};
		if (spec.type) {
			if (!getMeta(spec.type)) {
				const types = listMetas().map((m) => m.type);
				fail(`there is no widget type "${spec.type}".${didYouMeanWidget(spec.type, types)}`);
				return null;
			}
			let unit = createWidget(spec.type, name(makeId(spec.type)));
			if (spec.sensor && showsSensor(spec.type)) unit = rebound(unit, spec.sensor);
			unit = { ...configured(unit, spec.config ?? {}, fail), ...look };
			unit.rect = { ...unit.rect, w: spec.w ?? unit.rect.w, h: spec.h ?? unit.rect.h };
			if (spec.sensor && !showsSensor(spec.type))
				fail(`"${spec.type}" finds its own data; leave out "sensor"`);
			const refusal = agentUnitRefusal(unit);
			if (refusal) fail(refusal);
			return place(leaf(unit));
		}
		let made: Group;
		if (spec.template) {
			const template = getTemplate(spec.template);
			if (!template) {
				const ids = listTemplateGroups().flatMap((g) => g.templates.map((t) => t.id));
				fail(`there is no template "${spec.template}".${didYouMean(spec.template, ids)}`);
				return null;
			}
			for (const [key, value] of Object.entries(spec.options ?? {})) {
				const param = template.params?.find((p) => p.key === key);
				const values = param?.choices?.map((c) => c.value);
				if (!param) fail(`template "${template.id}" has no option "${key}"`);
				else if (values && !values.includes(value))
					fail(`option "${key}" must be one of ${values.join(', ')}`);
			}
			const tree = freshIds(instantiateTemplate(template, spec.options));
			made = group(name(makeId('grp')), template.size, tree, { name: template.name });
		} else {
			const defs = library?.defs ?? [];
			const def = defs.find((d) => d.id === spec.widget || d.name === spec.widget);
			if (!def) {
				const names = defs.map((d) => d.name);
				fail(`My widgets has no "${spec.widget}".${didYouMean(String(spec.widget), names)}`);
				return null;
			}
			if (editing && definitionReaches(library, def.id, editing)) {
				fail(`"${def.name}" is or contains the widget being edited`);
				return null;
			}
			made = group(name(makeId('grp')), def.size, def.child, {
				name: def.name,
				def: def.id,
				...(spec.params ? { params: spec.params } : {})
			});
		}
		const reject = (problem: string | null) => problem && fail(`an option ${problem}`);
		// What the user saved stays; options must not add to it.
		const original = leaf({ ...made, params: undefined });
		const before = made.def ? widgetsIn(original, library) : new Map();
		for (const [id, unit] of widgetsIn(leaf(made), library)) {
			const refusal = agentUnitRefusal(unit, before.get(id));
			if (refusal) fail(refusal);
		}
		const styles = made.def ? stylesIn(original, library) : new Map();
		for (const [id, unit] of stylesIn(leaf(made), library)) {
			const { css, tokens } = styles.get(id) ?? {};
			if (unit.css && unit.css !== css) reject(cssProblem(unit.css));
			if (unit.tokens && JSON.stringify(unit.tokens) !== JSON.stringify(tokens))
				reject(tokenProblem(unit.tokens));
		}
		const size = { w: spec.w ?? made.size.w, h: spec.h ?? made.size.h };
		return place(leaf({ ...made, ...look, size }));
	};

	// Change the node with this rendered id, also inside groups; null takes it out. A library instance becomes a copy of
	// its own only when something inside it changes; its siblings and the shared widget stay as they are.
	const edit = (
		node: LayoutNode,
		id: string,
		prefix: string,
		change: Change,
		within?: Container['kind']
	): LayoutNode | null => {
		const fullId = prefix + node.id;
		if (fullId === id) return change(node, within);
		if (isContainer(node)) {
			const children = node.children.map((child) => edit(child, id, prefix, change, node.kind));
			return children.some((child, i) => child !== node.children[i])
				? { ...node, children: children.filter((child) => child !== null) }
				: node;
		}
		if (isGroup(node.unit) && id.startsWith(fullId + '/')) {
			const child = resolveGroup(node.unit, library).child;
			const changed = edit(child, id, fullId + '/', change);
			if (changed && changed !== child) {
				const defId = node.unit.def;
				const def = library?.defs.find((d) => d.id === defId);
				const unit = {
					...node.unit,
					// A placed copy shows at the shared size, not at the one it was made with.
					...(isPlaced(node.unit) && { size: resolveGroup(node.unit, library).size }),
					child: changed,
					css: [def?.css, node.unit.css].filter(Boolean).join('\n')
				};
				delete unit.def;
				delete unit.params;
				return { ...node, unit };
			}
		}
		return node;
	};

	/** Resize a widget. A placed one keeps its position; a group is sized as a whole. */
	const sized = (node: Leaf, w?: number, h?: number): Leaf => {
		if (w === undefined && h === undefined) return node;
		const { unit } = node;
		if (!isGroup(unit))
			return {
				...node,
				unit: { ...unit, rect: { ...unit.rect, w: w ?? unit.rect.w, h: h ?? unit.rect.h } }
			};
		const now = isPlaced(unit) ? resolveGroup(unit, library).size : unit.size;
		const size = { w: w ?? now.w, h: h ?? now.h };
		// Where it is placed includes its size.
		const box = isPlaced(unit) ? { config: { ...unit.config, ...size } } : {};
		return { ...node, unit: { ...unit, size, ...box } };
	};
	const change = (
		op: Extract<StudioOp, { id: string }>,
		node: LayoutNode,
		fail: (why: string) => void,
		within?: Container['kind']
	): LayoutNode => {
		if (op.op === 'setLayout') {
			// A placed container is a group around it: its container fields are meant for the content.
			const inner = isLeaf(node) && isGroup(node.unit) ? node.unit.child : null;
			const holds = inner && isContainer(inner) && !(node as Leaf & { unit: Group }).unit.def;
			const allowed = isContainer(node)
				? BOX_LAYOUT
				: holds
					? { ...BOX_LAYOUT, ...LEAF_LAYOUT }
					: LEAF_LAYOUT;
			const wrong = Object.keys(op.layout).filter((key) => !Object.hasOwn(allowed, key));
			if (wrong.length)
				fail(
					`${wrong.join(', ')} does not apply to a ${isContainer(node) ? 'container' : 'widget'}; use ${Object.keys(allowed).join(', ')}`
				);
			if (isContainer(node)) return { ...node, ...pick(op.layout, BOX_LAYOUT) };
			// Nothing pads a placed container from outside, so that goes to its content.
			const free = holds && current.floating.includes(node);
			const { pad: _outer, ...unpadded } = LEAF_LAYOUT;
			const { w, h, ...layout } = pick(op.layout, free ? unpadded : LEAF_LAYOUT) as LayoutPatch;
			const next = sized({ ...node, ...layout }, w, h);
			if (!holds) return next;
			const { basis: _basis, margin: _margin, pad, ...boxFields } = BOX_LAYOUT;
			const child = { ...inner, ...pick(op.layout, free ? { ...boxFields, pad } : boxFields) };
			return { ...next, unit: { ...(next.unit as Group), child } };
		}
		if (op.op === 'setCondition') {
			if (isContainer(node)) return { ...node, condition: parseCondition(op.condition) };
			fail('only a container can be shown or hidden; put the widget in one');
			return node;
		}
		if (!isLeaf(node)) {
			fail(`"${op.id}" is a container`);
			return node;
		}
		const { unit } = node;
		switch (op.op) {
			case 'setStyle':
				return { ...node, unit: { ...unit, css: op.css } };
			case 'setTokens':
				return { ...node, unit: { ...unit, tokens: mergeTokens(unit.tokens, op.tokens) } };
			case 'applyDesignPreset': {
				const next = applyDesignPreset(unit.tokens ?? {}, op.style, op.density, op.replace);
				return { ...node, unit: { ...unit, tokens: next } };
			}
		}
		if (isGroup(unit)) {
			fail(`"${op.id}" is a group; edit a widget inside it by its full id, like "${op.id}/…"`);
			return node;
		}
		if (op.op === 'setSensor') {
			if (!showsSensor(unit.type)) fail(`"${unit.type}" finds its own data and shows no sensor`);
			return { ...node, unit: rebound(unit, op.sensor) };
		}
		/* v8 ignore next -- every other edit of one node is handled above; this narrows the type. */
		if (op.op !== 'setConfig') return node;
		const next = configured(unit, op.config, fail);
		const refusal = agentUnitRefusal(next, unit);
		if (refusal) {
			fail(refusal);
			return node;
		}
		return withUnit(node, next, within);
	};

	/** Change one node wherever it is; false when there is no such node. */
	const update = (id: string, how: Change): boolean => {
		let found = false;
		const visit: Change = (node, within) => {
			found = true;
			return how(node, within);
		};
		current = {
			...current,
			root: edit(current.root, id, '', visit) as Container,
			floating: current.floating.flatMap((node) => (edit(node, id, '', visit) as Leaf | null) ?? [])
		};
		return found;
	};
	const locate = (id: string): LayoutNode | null => {
		for (const top of [current.root, ...current.floating]) {
			const node = readNode(top, id, library);
			if (node) return node;
		}
		return null;
	};
	/** What holds a group's content cannot be taken out: the group goes instead. */
	const removable = (id: string) => {
		const outer = locate(id.slice(0, Math.max(0, id.lastIndexOf('/'))));
		const isContent =
			outer && isLeaf(outer) && isGroup(outer.unit)
				? id.endsWith(`/${resolveGroup(outer.unit, library).child.id}`)
				: false;
		return id !== current.root.id && !isContent && locate(id) !== null;
	};
	/** Ids inside a group start with the group's own id. */
	const prefixOf = (id: string) => id.slice(0, id.lastIndexOf('/') + 1);
	const addTo = (parent: string, node: LayoutNode, index?: number) =>
		update(parent, (box) => {
			const children = [...(box as Container).children];
			children.splice(index ?? children.length, 0, node);
			return { ...(box as Container), children };
		});
	/** Build a node whose rendered id, and those of everything in it, start with `prefix`. */
	const buildIn = (spec: NodeSpec, fail: (why: string) => void, prefix: string) => {
		const [ids, refs] = [result.addedIds, result.refs];
		result.addedIds = [];
		result.refs = { ...refs };
		const node = build(spec, fail);
		result.addedIds = [...ids, ...result.addedIds.map((id) => prefix + id)];
		for (const [ref, id] of Object.entries(result.refs))
			if (!Object.hasOwn(refs, ref)) result.refs[ref] = prefix + id;
		return node;
	};

	/** What takes up space: free nodes where they are now, and the widgets of the layout where they were. */
	const taken = (area: Stage, except?: string): Rect[] => {
		const flow = (node: LayoutNode): Rect[] =>
			isContainer(node) ? node.children.flatMap(flow) : [area.boxes.get(node.id) ?? []].flat();
		return [
			...flow(current.root),
			...current.floating
				.filter((node) => node.id !== except && !isZone(node))
				.map((node) => {
					// What it shows can be larger than its own box.
					const [own, shown] = [floatingBox(node, library), area.boxes.get(node.id)];
					const was = monitor.floating.find(({ id }) => id === node.id);
					// Measured before this batch: only what has not moved or changed size since still fits.
					return shown && was && sameRect(floatingBox(was, library), own) ? shown : own;
				})
		];
	};
	/** The place meant by `at`, or a free one. */
	const spot = (
		{ w, h }: Size,
		where: At | undefined,
		fail: (why: string) => void,
		own?: string
	): Rect => {
		const box = { w, h };
		/* v8 ignore next -- callers check for a stage first. */
		if (!stage) return { x: 0, y: 0, ...box };
		const { area } = stage;
		const others = taken(stage, own);
		const spacing = usualSpacing(others, area);
		let near: Rect | undefined;
		if (typeof where === 'object' && 'col' in where) {
			const cells = cellsFor(current, area);
			if (!cells) {
				fail('cells need grid mode; turn it on with setMode');
				return { x: 0, y: 0, ...box };
			}
			const one = rectOf({ col: 0, row: 0, w: 1, h: 1 }, cells);
			const span = {
				col: where.col - 1,
				row: where.row - 1,
				w: where.w ?? Math.ceil((w + cells.gap) / (one.w + cells.gap) - 0.1),
				h: where.h ?? Math.ceil((h + cells.gap) / (one.h + cells.gap) - 0.1)
			};
			if (span.col + span.w > cells.cols || span.row + span.h > cells.rows)
				fail(`it does not fit there: the grid is ${cells.cols} × ${cells.rows} cells`);
			return rectOf(span, cells);
		}
		if (typeof where === 'string') near = atCorner(where, box, area, spacing.margin);
		else if (where) {
			const id = resolve(where.of);
			const free = current.floating.find((node) => node.id === id);
			const beside = free ? floatingBox(free, library) : stage.boxes.get(id);
			if (beside) near = besideRect(beside, where.side, box, spacing.gap);
			else fail(`there is nothing on screen called "${where.of}"`);
		}
		return { ...firstFreeSpot(others, box, area, { ...spacing, grid: 1, near }), w, h };
	};
	/** Put a node right after the one with this id. */
	const addAfter = (id: string, node: LayoutNode) => {
		const prefix = prefixOf(id);
		const holder = prefix && (locate(prefix.slice(0, -1)) as Leaf | null);
		const tree = holder ? resolveGroup(holder.unit as Group, library).child : current.root;
		const parent = isContainer(tree) && findParent(tree, id.slice(prefix.length));
		if (!parent) return false;
		const at = parent.children.findIndex((child) => prefix + child.id === id);
		return addTo(prefix + parent.id, node, at + 1);
	};
	const keepAsWidget = (id: string, name: string, fail: (why: string) => void) => {
		const node = locate(id);
		const defs = library?.defs ?? [];
		if (docksOnly) return fail('go back to the layout first, with studio_open {}');
		if (!node || id.includes('/') || !removable(id))
			return fail(`"${id}" cannot be saved; choose a widget, group or container of the layout`);
		if (defs.some((d) => d.name.toLowerCase() === name.toLowerCase()))
			return fail(`My widgets already has "${name}"; choose another name`);
		const unit = isLeaf(node) ? node.unit : null;
		if (unit && isGroup(unit) && defs.some((d) => d.id === unit.def))
			return fail(`"${id}" is already a copy of a saved widget`);
		const defId = makeId('def');
		const free = current.floating.some((own) => own.id === id);
		const natural = free
			? floatingBox(node as Leaf, library)
			: (stage?.boxes.get(id) ?? intrinsicSize(node, library));
		const size = { w: Math.max(1, Math.round(natural.w)), h: Math.max(1, Math.round(natural.h)) };
		const def: WidgetDef =
			unit && isGroup(unit)
				? {
						id: defId,
						name,
						size: unit.size,
						child: unit.child,
						...(unit.css && { css: unit.css })
					}
				: { id: defId, name, size, child: node };
		library = { version: library?.version ?? 1, defs: [...defs, def] };
		result.library = library;
		if (unit && isGroup(unit)) {
			update(id, (own) => {
				const { css: _css, ...rest } = (own as Leaf).unit as Group;
				return { ...(own as Leaf), unit: { ...rest, def: defId, name } };
			});
			return;
		}
		const copyId = makeId('grp');
		const at = free ? { config: { x: unit!.rect.x, y: unit!.rect.y } } : {};
		update(id, () => leaf(group(copyId, size, freshIds(node), { def: defId, name, ...at })));
		// What was in it has new ids too.
		const gone = new Set(ownIds(node));
		result.addedIds = [...result.addedIds.filter((added) => !gone.has(added)), copyId];
		for (const [ref, was] of Object.entries(result.refs)) {
			if (was === id) result.refs[ref] = copyId;
			else if (gone.has(was)) delete result.refs[ref];
		}
	};

	ops.forEach((raw, i) => {
		const op = { ...raw };
		if ('id' in op) op.id = resolve(op.id);
		if ('parent' in op && op.parent) op.parent = resolve(op.parent);
		const before = result.errors.length;
		const start = current;
		const fail = (why: string) => void result.errors.push(`ops[${i}] ${op.op}: ${why}`);
		const unset = [op.op !== 'clear' && 'id' in op ? op.id : '', 'parent' in op ? op.parent : ''];
		const lost = unset.find((id) => id?.startsWith('$'));
		if (lost) return fail(`"${lost}" names nothing; its insert failed or comes later`);
		/** The container a node goes in. A group stands for the container it holds. */
		const parentOf = (parent?: string): string | null => {
			if (!parent || parent === 'root') return current.root.id;
			const node = locate(parent);
			if (node && isContainer(node)) return parent;
			const inner =
				node && isLeaf(node) && isGroup(node.unit) ? resolveGroup(node.unit, library).child : null;
			if (inner && isContainer(inner)) return `${parent}/${inner.id}`;
			fail(node ? `"${parent}" is not a container` : `there is no container "${parent}"`);
			return null;
		};

		const placing = 'at' in op && op.at !== undefined;
		if (docksOnly && (op.op === 'place' || placing || (op.op === 'insert' && op.rect)))
			return fail(
				'there is no free placement in a widget or group that is open; put this in one of its containers'
			);

		switch (op.op) {
			case 'clear':
				current = { ...current, root: emptyRoot(), floating: [] };
				break;
			case 'insert': {
				const { node: spec } = op;
				if ([op.rect, op.at, op.parent].filter((given) => given !== undefined).length > 1)
					return fail('use one of "rect", "at" and "parent"');
				if (op.at && !stage) return fail('nothing is measured yet; use "rect"');
				// With nothing said it is free, like a widget the user adds.
				const loose = !op.parent && op.index === undefined && !docksOnly;
				const isFree = !!op.rect || (!!stage && (loose || !!op.at));
				const boxFor = (node: LayoutNode) =>
					op.rect ?? spot(op.size ?? ownSize(node, library), op.at, fail);
				if (isFree && spec.kind) {
					// Only one unit can be placed, so a placed container goes in a group. Its ref means the group.
					const id = makeId('grp');
					const { ref, ...content } = spec;
					const child = buildIn(content, fail, `${id}/`) as Container;
					const box = boxFor(child);
					if (ref && Object.hasOwn(result.refs, ref)) fail(`ref "${ref}" is used twice`);
					if (ref) result.refs[ref] = id;
					result.addedIds.push(id);
					const made = leaf(group(id, { w: box.w, h: box.h }, child, { name: ref ?? 'Block' }));
					current = { ...current, floating: [...current.floating, placed(made, box)] };
				} else if (isFree) {
					const node = build(spec, fail) as Leaf | null;
					if (node)
						current = { ...current, floating: [...current.floating, placed(node, boxFor(node))] };
				} else {
					const parent = parentOf(op.parent);
					const node = buildIn(spec, fail, prefixOf(parent ?? ''));
					if (parent && node) addTo(parent, node, op.index);
				}
				break;
			}
			case 'remove':
				if (removable(op.id)) update(op.id, () => null);
				else fail(`there is no removable node "${op.id}"`);
				break;
			case 'move': {
				const node = locate(op.id);
				const parent = parentOf(op.parent);
				if (!node || !removable(op.id)) fail(`there is no movable node "${op.id}"`);
				else if (
					parent === op.id ||
					parent?.startsWith(`${op.id}/`) ||
					(parent && isContainer(node) && findNode(node, parent.slice(prefixOf(op.id).length)))
				)
					fail('a container cannot go inside itself');
				else if (parent) {
					update(op.id, () => null);
					const [from, to] = [prefixOf(op.id), prefixOf(parent)];
					// Copies of one widget use the same ids inside, so a move between them can clash.
					const holder = to && locate(to.slice(0, -1));
					const there = holder
						? [resolveGroup((holder as Leaf).unit as Group, library).child]
						: [current.root, ...current.floating];
					const taken = new Set(there.flatMap(ownIds));
					const own = ownIds(node);
					const names = new Map(
						own.map((id) => [id, taken.has(id) ? makeId(id.replace(/-[^-]*$/, '')) : id])
					);
					addTo(parent, renamed(node, names), op.index);
					const now = to + names.get(node.id);
					// Later edits and the caller need the new ids.
					if (now !== op.id) result.addedIds.push(now);
					for (const [ref, id] of Object.entries(result.refs)) {
						const inside = id.startsWith(from) ? id.slice(from.length) : '';
						const [head] = inside.split('/');
						const name = names.get(head);
						if (name) result.refs[ref] = to + name + inside.slice(head.length);
					}
				}
				break;
			}
			case 'duplicate': {
				const node = locate(op.id);
				if (!node || !removable(op.id)) return fail(`there is no node "${op.id}" to copy`);
				const names = new Map(
					ownIds(node).map((id) => [id, makeId(id.replace(/-[^-]*$/, ''))] as const)
				);
				const copy = renamed(node, names);
				const id = prefixOf(op.id) + copy.id;
				const free = isLeaf(copy) && current.floating.some((own) => own.id === op.id);
				if (isLeaf(copy) && stage && !op.id.includes('/') && (free || op.at)) {
					const own = free
						? floatingBox(node as Leaf, library)
						: (stage.boxes.get(op.id) ?? { x: 0, y: 0, ...ownSize(node, library) });
					const box = op.at
						? spot(own, op.at, fail)
						: spot(own, { side: 'below', of: op.id }, fail);
					current = {
						...current,
						floating: [...current.floating, placed(copy, { ...own, ...box })]
					};
				} else if (op.at || !addAfter(op.id, copy))
					return fail(
						`"${op.id}" cannot be copied there; leave out "at", or give the copy a "rect" with place`
					);
				result.addedIds.push(id);
				if (op.ref && Object.hasOwn(result.refs, op.ref)) fail(`ref "${op.ref}" is used twice`);
				if (op.ref) result.refs[op.ref] = id;
				break;
			}
			case 'saveWidget':
				keepAsWidget(op.id, op.name.trim(), fail);
				break;
			case 'setBackground':
				if (docksOnly) fail('the background belongs to a monitor; go back with studio_open {}');
				else current = { ...current, background: parseBackgroundSpec(op.background) };
				break;
			case 'setMode': {
				if (docksOnly) return fail('the mode belongs to a monitor; go back with studio_open {}');
				if (!stage) return fail('nothing is measured yet');
				const base = current.grid ?? usualGrid(stage.area);
				const cells = op.grid ? { grid: parseGridSpec({ ...base, ...op.grid }) } : {};
				current = { ...current, mode: op.mode, ...cells };
				break;
			}
			case 'place': {
				const node = locate(op.id);
				if (node && isLeaf(node) && !op.id.includes('/')) {
					if (!op.rect === !op.at) fail('needs either "rect" or "at"');
					else if (!op.rect && !stage) fail('nothing is measured yet; use "rect"');
					const { w, h } = current.floating.some((own) => own.id === op.id)
						? floatingBox(node, library)
						: (stage?.boxes.get(op.id) ?? ownSize(node, library));
					const box = op.rect ?? spot({ w, h }, op.at, fail, op.id);
					update(op.id, () => null);
					current = { ...current, floating: [...current.floating, placed(node, box)] };
				} else fail(`"${op.id}" cannot be placed; only a widget outside any group can`);
				break;
			}
			default:
				if (!update(op.id, (node, within) => change(op, node, fail, within)))
					fail(`there is no node "${op.id}"; ids are in studio_read`);
		}
		if (stage)
			current = keepInMode(start, current, { area: stage.area, boxes: stage.boxes, library });
		if (result.errors.length === before) result.applied++;
	});
	return { ...result, monitor: current };
}

/** Sensor ids a batch binds, for a check against the ones that exist. */
export function sensorsIn(ops: StudioOp[]): string[] {
	const found = new Set<string>();
	/** The rows of a Readings widget name theirs in its config. */
	const inConfig = (config?: Record<string, unknown>) => {
		if (!Array.isArray(config?.rows)) return;
		for (const row of config.rows) if (typeof row?.sensor === 'string') found.add(row.sensor);
	};
	const inCondition = (condition: unknown) => {
		const parsed = parseCondition(condition);
		if (parsed?.kind === 'sensor') found.add(parsed.sensorId);
	};
	const walk = (node: NodeSpec) => {
		if (node.sensor) found.add(node.sensor);
		inConfig(node.config);
		inCondition(node.condition);
		node.children?.forEach(walk);
	};
	for (const op of ops) {
		if (op.op === 'setSensor') found.add(op.sensor);
		if (op.op === 'insert') walk(op.node);
		if (op.op === 'setConfig') inConfig(op.config);
		if (op.op === 'setCondition') inCondition(op.condition);
	}
	return [...found];
}
