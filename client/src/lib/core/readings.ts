// The Readings widget: a list of readings. A reading is one value: what it is, how it looks and when
// it warns. They are stored as `rows`. Rows come from hand-edited files, shared bundles and agents, so everything reads them through
// `readingRows`. A row it cannot use is skipped, never fatal to the others.
import { historyLineName } from './dashboard';
import { formatScalar, guessSensorFormat, guessSensorUnit, SCALAR_FORMATS } from './format';
import { formatSensorValue } from './sensorList';
import { coresHeight, showsCores, systemRows } from './systemMeta';
import type { SensorState, SensorValue } from './telemetry';
import type { WidgetInstance } from './layoutTree';
import type { ReadSensor, WidgetMeta } from './widget';

export const READING_DISPLAYS = ['number', 'bar', 'graph', 'cores', 'threads'] as const;
export type ReadingDisplay = (typeof READING_DISPLAYS)[number];
export const READING_FORMATS = SCALAR_FORMATS.map((format) => format.name);
export const MAX_READINGS = 24;

export type ReadingRow = {
	/** Names the row for CSS (`data-part`) and stays with it when rows are reordered. */
	id: string;
	show: ReadingDisplay;
	sensor?: string;
	formula?: string;
	label?: string;
	format?: string;
	unit?: string;
	min?: number;
	max?: number;
	warn?: number;
	alert?: number;
	/** The limits are lower limits: warn when the value falls to them. */
	below?: boolean;
	color?: string;
};

export const drawsCores = ({ show }: Pick<ReadingRow, 'show'>): boolean =>
	show === 'cores' || show === 'threads';

const TEXTS = ['sensor', 'formula', 'label', 'unit'] as const;
const NUMBERS = ['min', 'max', 'warn', 'alert'] as const;
const KEYS = ['id', 'show', ...TEXTS, ...NUMBERS, 'format', 'below', 'color'];
const ID = /^[a-z][\w-]*$/i;

/** A color cannot load anything or end its declaration. */
const safeColor = (value: string): boolean =>
	/^[\w#%.,()\s/-]+$/.test(value) && !/(url|image|src)[\w-]*\s*\(/i.test(value);

function rowProblem(raw: unknown): string | null {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'must be an object';
	const row = raw as Record<string, unknown>;
	const unknown = Object.keys(row).find((key) => !KEYS.includes(key));
	if (unknown) return `has an unknown key "${unknown}". Keys: ${KEYS.join(', ')}`;
	if (!READING_DISPLAYS.includes(row.show as ReadingDisplay))
		return `needs "show": one of ${READING_DISPLAYS.join(', ')}`;
	for (const key of TEXTS)
		if (row[key] !== undefined && typeof row[key] !== 'string') return `"${key}" must be text`;
	for (const key of NUMBERS)
		if (row[key] !== undefined && !Number.isFinite(row[key])) return `"${key}" must be a number`;
	if (row.id !== undefined && !(typeof row.id === 'string' && ID.test(row.id)))
		return '"id" must start with a letter, then letters, digits, - or _';
	if (row.format !== undefined && !READING_FORMATS.includes(row.format as string))
		return `"format" must be one of ${READING_FORMATS.join(', ')}`;
	if (row.below !== undefined && typeof row.below !== 'boolean') return '"below" must be a toggle';
	if (row.color !== undefined && !(typeof row.color === 'string' && safeColor(row.color)))
		return '"color" must be a CSS color';
	if (drawsCores(row as ReadingRow)) return null;
	if (row.show === 'graph' && row.formula)
		return 'cannot graph a formula: only sensors have history. Use "number" or "bar"';
	return row.sensor || row.formula ? null : 'needs a "sensor" or a "formula"';
}

/** Rows from an agent, each with a way to show it: what suits its sensor, or a number for a formula. */
export const withDisplays = (value: unknown): unknown =>
	Array.isArray(value)
		? value.map((row: unknown) => {
				if (!row || typeof row !== 'object' || 'show' in row) return row;
				const { sensor } = row as { sensor?: unknown };
				return { ...row, show: typeof sensor === 'string' ? bestDisplay(sensor) : 'number' };
			})
		: value;

/** What is wrong with a list of rows, for whoever wrote it. */
export function readingProblems(value: unknown): string[] {
	if (!Array.isArray(value)) return ['rows must be a list'];
	const problems = value.flatMap((raw, i) => {
		const problem = rowProblem(raw);
		return problem ? [`reading ${i + 1} ${problem}`] : [];
	});
	if (value.length > MAX_READINGS) problems.push(`at most ${MAX_READINGS} readings`);
	return problems;
}

const freeId = (taken: Set<string>): string => {
	let n = 1;
	while (taken.has(`row${n}`)) n++;
	return `row${n}`;
};

/** The usable rows, each with an id of its own. A row still missing its sensor is kept: the editor
 * makes those, and they show a dash. */
export function readingRows(value: unknown): ReadingRow[] {
	if (!Array.isArray(value)) return [];
	const rows = value
		.filter((raw) => {
			const problem = rowProblem(raw);
			return !problem || problem.startsWith('needs a "sensor"');
		})
		.slice(0, MAX_READINGS) as (Omit<ReadingRow, 'id'> & { id?: string })[];
	const taken = new Set(rows.flatMap(({ id }) => id ?? []));
	const used = new Set<string>();
	return rows.map((row) => {
		const id = row.id && !used.has(row.id) ? row.id : freeId(taken);
		taken.add(id);
		used.add(id);
		return { ...row, id };
	});
}

export const readingLabel = ({ label, sensor, show }: ReadingRow): string =>
	label ?? (sensor && !drawsCores({ show }) ? historyLineName(sensor) : '');

// ---- values --------------------------------------------------------------------------------------

type Reading = SensorValue | number | string | null | undefined;

/** The number in a reading. Home Assistant and MQTT report numbers as text. */
export function readingNumber(value: Reading): number | null {
	if (value === null || value === undefined) return null;
	const raw =
		typeof value !== 'object'
			? value
			: value.kind === 'scalar'
				? value.value
				: formatSensorValue(value);
	if (typeof raw === 'string' && !raw.trim()) return null;
	return Number.isFinite(Number(raw)) ? Number(raw) : null;
}

const formatOf = (row: ReadingRow): string | undefined =>
	row.format ??
	(row.sensor && !row.formula && guessSensorFormat(row.sensor) !== 'integer'
		? guessSensorFormat(row.sensor)
		: undefined);

/** At most one decimal, and none on a number long enough to read without it. */
const plain = (value: number): string =>
	String(Math.abs(value) >= 100 ? Math.round(value) : Math.round(value * 10) / 10);

/** What a row says, or a dash while there is nothing to say. */
export function readingText(row: ReadingRow, value: Reading): string {
	const number = readingNumber(value);
	if (number !== null) {
		const format = formatOf(row);
		// A chosen format such as Percent or Bytes prints its own unit.
		const plainFormat = !row.format || row.format === 'integer';
		const unit =
			row.unit ?? (row.sensor && !row.formula && plainFormat ? guessSensorUnit(row.sensor) : '');
		return (
			(format ? formatScalar(number, format) : plain(number)) +
			(unit && (/^[°%]/.test(unit) ? unit : ` ${unit}`))
		);
	}
	const text = typeof value === 'object' && value ? formatSensorValue(value) : value;
	return typeof text === 'string' && text ? text : '—';
}

/** Which limit a value has reached. No reading is never a warning. */
export function readingLevel(row: ReadingRow, value: number | null): 'warn' | 'alert' | undefined {
	if (value === null) return undefined;
	const reached = (limit: number | undefined) =>
		limit !== undefined && (row.below ? value <= limit : value >= limit);
	return reached(row.alert) ? 'alert' : reached(row.warn) ? 'warn' : undefined;
}

/** The scale of a bar or graph. Percentages run 0-100; a graph of anything else fits its history
 * (null), and a bar of anything else runs from 0 to the highest recent value. */
export function readingRange(
	row: ReadingRow,
	history: number[] = []
): { min: number | null; max: number | null } {
	const percent = formatOf(row) === 'percent' || (!!row.formula && !row.format);
	if (percent) return { min: row.min ?? 0, max: row.max ?? 100 };
	if (row.show === 'graph') return { min: row.min ?? null, max: row.max ?? null };
	const min = row.min ?? 0;
	return { min, max: row.max ?? Math.max(min + 1, ...history) };
}

/** Column widths of the graph rows, in em. Fixed by the settings, so charts line up from row to row
 * and do not move as values change. */
export function readingColumns(rows: ReadingRow[]): { label: number; value: number } {
	const graphs = rows.filter(({ show }) => show === 'graph');
	const longest = Math.max(0, ...graphs.map((row) => readingLabel(row).length));
	return {
		label: Math.min(8, Math.max(4, longest * 0.6)),
		value: graphs.every((row) => formatOf(row) === 'percent' && !row.unit) ? 3 : 5.5
	};
}

// ---- size ----------------------------------------------------------------------------------------

// Mirrors Readings.css at the default text size.
const HEIGHT = { number: 18, bar: 26, graph: 20 };
/** Rows with a bar need more air between them than single lines do. */
export const readingGap = (rows: ReadingRow[]): number =>
	rows.some(({ show }) => show === 'bar') ? 12 : 8;

/** How many numbers share a line: 1 to 6. */
export const readingsAcross = (value: unknown): number =>
	typeof value === 'number' && value >= 1 ? Math.min(6, Math.floor(value)) : 1;

export function readingsHeight(config: Record<string, unknown>, read?: ReadSensor): number {
	const all = readingRows(config.rows);
	const across = readingsAcross(config.across);
	// Numbers that share a line count once; anything else has a line of its own.
	let used = 0;
	const rows = all.filter(({ show }) => {
		used = show === 'number' ? (used % across) + 1 : 0;
		return used <= 1;
	});
	const heights = rows.map(({ show }) =>
		show === 'cores' || show === 'threads'
			? coresHeight(show === 'cores' ? 'core' : 'thread', config.cols, read)
			: HEIGHT[show]
	);
	return heights.reduce((sum, h) => sum + h, 0) + Math.max(0, rows.length - 1) * readingGap(all);
}

// ---- editing -------------------------------------------------------------------------------------

/** How a sensor is best shown: a bar for a share of something, a graph for a rate. */
const bestDisplay = (sensor: string): ReadingDisplay => {
	const format = guessSensorFormat(sensor);
	return format === 'percent' ? 'bar' : format === 'rate' ? 'graph' : 'number';
};

export const addReading = (rows: ReadingRow[], sensor: string): ReadingRow[] => [
	...rows,
	{ id: freeId(new Set(rows.map(({ id }) => id))), sensor, show: bestDisplay(sensor) }
];

/** Change one row. `undefined` clears a setting. */
export const updateReading = (
	rows: ReadingRow[],
	id: string,
	patch: Partial<ReadingRow>
): ReadingRow[] =>
	rows.map((row) => {
		if (row.id !== id) return row;
		const next = { ...row, ...patch };
		// Only sensors have history to graph.
		if (next.formula && next.show === 'graph') next.show = 'bar';
		return Object.fromEntries(
			Object.entries(next).filter(([, value]) => value !== undefined)
		) as ReadingRow;
	});

export const removeReading = (rows: ReadingRow[], id: string): ReadingRow[] =>
	rows.filter((row) => row.id !== id);

/** A System monitor as a Readings widget that looks the same, or null for any other widget. */
export function toReadings(widget: WidgetInstance): WidgetInstance | null {
	if (widget.type !== 'system') return null;
	const { config } = widget;
	const show = config.graphs === true ? 'graph' : 'bar';
	const rows: ReadingRow[] = systemRows(config).map(({ key, label, sensor }) => ({
		id: key,
		label,
		sensor,
		show
	}));
	if (showsCores(config))
		rows.splice(1, 0, { id: 'cores', show: config.cpu === 'per core' ? 'cores' : 'threads' });
	const { smooth, seconds, cols } = { ...defaultConfig, ...config };
	return { ...widget, type: 'readings', config: { rows, smooth, seconds, cols } };
}

// ---- meta ----------------------------------------------------------------------------------------

const defaultRows: ReadingRow[] = [
	{ id: 'cpu', sensor: 'cpu.total', show: 'bar' },
	{ id: 'memory', sensor: 'mem.used', show: 'bar' },
	{ id: 'uptime', label: 'Uptime', sensor: 'host.uptime', show: 'number' }
];
const defaultConfig = { rows: defaultRows, smooth: false, seconds: 30, cols: 8 };

const has = (test: (row: ReadingRow) => boolean) => (config: Record<string, unknown>) =>
	readingRows(config.rows).some(test);
const charts = has((row) => row.show === 'graph' || drawsCores(row));

export const READINGS_META: WidgetMeta = {
	type: 'readings',
	label: 'Readings',
	category: 'System',
	description:
		'Choose your own readings: any sensor or formula, as a number, bar or graph, with warning colors.',
	binds: 'none',
	sensors: (config) =>
		Object.fromEntries(
			readingRows(config.rows)
				.filter((row) => row.sensor && !row.formula && !drawsCores(row))
				.map(({ id, sensor }) => [id, sensor as string])
		),
	formulas: (config) =>
		Object.fromEntries(
			readingRows(config.rows)
				.filter((row) => row.formula && !drawsCores(row))
				.map(({ id, formula }) => [id, formula as string])
		),
	defaultSize: { w: 240, h: readingsHeight(defaultConfig) },
	defaultConfig,
	fitHeight: readingsHeight,
	configFields: [
		{
			key: 'rows',
			label: 'Readings',
			kind: 'readings',
			group: 'Data',
			help: 'What to show, from top to bottom.'
		},
		{
			key: 'across',
			label: 'Numbers per line',
			kind: 'number',
			min: 1,
			max: 6,
			default: 1,
			group: 'Appearance',
			showWhen: has(({ show }) => show === 'number'),
			help: 'Put numbers that follow each other side by side.'
		},
		{
			key: 'smooth',
			label: 'Smooth charts',
			kind: 'toggle',
			group: 'Appearance',
			showWhen: charts,
			help: 'Scroll charts smoothly between samples; respects reduced motion.'
		},
		{
			key: 'seconds',
			label: 'History (s)',
			kind: 'number',
			min: 5,
			step: 5,
			group: 'Appearance',
			showWhen: charts,
			help: 'Seconds of history to show.'
		},
		{
			key: 'cols',
			label: 'Charts per row',
			kind: 'number',
			min: 1,
			group: 'Appearance',
			showWhen: has(drawsCores),
			help: 'How many core charts to put side by side.'
		}
	]
};

export type ReadingValues = {
	sensors?: Record<string, SensorState>;
	formulas?: Record<string, number | string>;
};
