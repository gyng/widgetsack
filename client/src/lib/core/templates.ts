// Built-in layout templates ("presets"): the author's `gyng\*` desktop skins recreated as
// RESPONSIVE FLOW GROUPS. Each template is a flow TREE (row/col + basis + halign) that becomes a
// reusable WidgetDef (one draggable group) when dropped from the studio — so the layout hugs/fills
// instead of being pinned to fixed pixel rects. Framework-agnostic and pure (no Svelte/Tauri), so
// it's testable and reusable; node ids here are template-local and are remapped to fresh ids on
// insert (useEditorModel.templateDef).

import type {
	AlignH,
	Container,
	LayoutNode,
	Leaf,
	Length,
	Pad,
	ParamSpec,
	WidgetInstance
} from './layoutTree';
import { container, isContainer, isGroup, leaf } from './layoutTree';
import { readingsHeight, type ReadingRow } from './readings';
import { applyParams } from './solve';
import { NOWPLAYING_DEFAULT_CSS, createWidget, metaCategory } from './widget';
import { dashboardMetas } from './dashboardMetas';
import { aiUsageTemplates } from './aiUsageTemplates';
import { LOCAL_DESKTOP_DEF } from './localDesktop';
import { displays, VECTOR_META } from './vectorDisplay';

const rand = (): string => Math.random().toString(36).slice(2, 8);

// A primitive widget instance. `rect` is the leaf's stored box — it's the slot size for an 'auto'/
// 'content' FILL meter (gauge/sparkline/analogclock) and a fallback; intrinsic text meters on
// 'content' ignore it and shrink-wrap their text instead (flowStyle).
const prim = (
	id: string,
	type: string,
	config: Record<string, unknown> = {},
	opts: { sensor?: string; css?: string; w?: number; h?: number } = {}
): WidgetInstance => ({
	id,
	type,
	/* v8 ignore next -- built-in templates always provide their reviewed size. */
	rect: { x: 0, y: 0, w: opts.w ?? 100, h: opts.h ?? 24 },
	config,
	...(opts.sensor ? { sensor: opts.sensor } : {}),
	...(opts.css ? { css: opts.css } : {})
});

// Wrap a primitive as a flow leaf with an optional main-axis basis + horizontal placement, plus an
// optional per-side box (outer `margin` between this leaf and its flow siblings, inner `pad`).
const lf = (
	unit: WidgetInstance,
	basis: Length,
	halign?: AlignH,
	box?: { margin?: Pad; pad?: Pad }
): Leaf => ({
	id: unit.id,
	unit,
	basis,
	/* v8 ignore next -- current built-ins either provide a concrete alignment or omit the field. */
	...(halign ? { halign } : {}),
	/* v8 ignore next -- optional box sides are only emitted when a built-in defines them. */
	...(box?.margin !== undefined ? { margin: box.margin } : {}),
	/* v8 ignore next -- optional box sides are only emitted when a built-in defines them. */
	...(box?.pad !== undefined ? { pad: box.pad } : {})
});

// A large time with a small dial beside it, over one quiet line: weekday, day and month. The tree has the
// default languages and time format; CLOCK_PARAMS sets others.
function clockTree(): Container {
	const text = (id: string, config: Record<string, unknown>, more = '') =>
		lf(
			prim(id, 'clock', config, {
				w: 40,
				h: 24,
				css: `.np-clock .value { font-size: 16px; line-height: 24px; opacity: 0.7;${more} }`
			}),
			'content'
		);
	return container(
		'dt-root',
		'col',
		[
			container(
				'dt-time-row',
				'row',
				[
					lf(
						prim(
							'dt-time',
							'clock',
							{ format: 'HHmm' },
							{ w: 150, h: 44, css: '.np-clock .value { font-size: 40px; line-height: 44px; }' }
						),
						'content'
					),
					lf(
						prim(
							'dt-icon',
							'analogclock',
							{
								showSeconds: true,
								showTicks: false,
								showNumbers: false,
								showCap: false,
								lineWidth: 1.5
							},
							{ w: 32, h: 32 }
						),
						'content',
						undefined,
						// Centred on the time, which gives the row its height.
						{ margin: { t: 6, r: 0, b: 6, l: 0 } }
					)
				],
				{ align: 'stretch', gap: 12, basis: 44 }
			),
			container(
				'dt-date-row',
				'row',
				[
					text('dt-day', { format: 'ddd', locale: 'ja' }),
					text('dt-date', { format: 'D', locale: 'en' }),
					text('dt-month', { format: 'MMMM', locale: 'en' })
				],
				{ align: 'end', gap: 6, basis: 'content' }
			)
		],
		{ align: 'stretch', gap: 4 }
	);
}

// gyng\System: CPU/RAM/SWAP on one row, GPU/VRAM on the next, then the per-core CPU widget (its own
// 8-wide sparkline grid) filling the rest. Each value cell grows to an equal share of its row.
function systemTree(showSparklines = false): Container {
	const val = (id: string, label: string, sensor: string): Leaf =>
		lf(
			prim(
				id,
				'text',
				{
					label,
					format: 'integer',
					showSparkline: showSparklines,
					sparklineWidth: 28,
					sparklineSeconds: 60,
					sparklineScale: 'percent',
					sparklineSmooth: true
				},
				{
					sensor,
					w: 50,
					h: showSparklines ? 24 : 16,
					css: showSparklines
						? '.np-text { display: grid; grid-template-columns: var(--system-label-width, 44px) var(--system-value-width, 32px) minmax(0, 1fr); column-gap: var(--system-column-gap, 4px); }\n.np-text .label { white-space: nowrap; }\n.np-text .value { min-width: 0; text-align: right; white-space: nowrap; }'
						: undefined
				}
			),
			{ fr: 1 }
		);
	return container(
		'sys-root',
		'col',
		[
			container(
				'sys-row1',
				'row',
				[
					val('sys-cpu', 'CPU', 'cpu.total'),
					val('sys-ram', 'RAM', 'mem.used'),
					val('sys-swap', 'SWAP', 'swap.used')
				],
				{
					gap: 6,
					basis: 'content'
				}
			),
			container(
				'sys-row2',
				'row',
				[
					val('sys-gpu', 'GPU', 'gpu.util'),
					val('sys-vram', 'VRAM', 'gpu.vram'),
					// Empty third column so VRAM sits under RAM (col 2 of 3), matching the CPU/RAM/SWAP row.
					container('sys-row2-pad', 'col', [], { basis: { fr: 1 } })
				],
				{ gap: 6, basis: 'content' }
			),
			// Per-core lines: thin, foreground-coloured (no baked literal → follows --np-fg / the active
			// theme), short window + rounded joins to match the classic LINE meters. `cols: 8` → 8 cores
			// per row (the System skin's grid), wrapping as needed. A top margin clears the number row above.
			lf(
				prim(
					'sys-cores',
					'cpu',
					{ mode: 'cores', cols: 8, seconds: 20, lineWidth: 1, smooth: showSparklines },
					{ w: 150, h: 70 }
				),
				{ fr: 1 },
				undefined,
				{ margin: { t: showSparklines ? 4 : 8, r: 0, b: 0, l: 0 } }
			)
		],
		{ align: 'stretch', gap: 4 }
	);
}

const DATA_USE_ROWS: ReadingRow[] = [
	{ id: 'down-today', show: 'number', sensor: 'net.down.today', label: 'Downloaded today' },
	{ id: 'up-today', show: 'number', sensor: 'net.up.today', label: 'Uploaded today' },
	{ id: 'down-month', show: 'number', sensor: 'net.down.month', label: 'Downloaded this month' },
	{ id: 'up-month', show: 'number', sensor: 'net.up.month', label: 'Uploaded this month' }
];

// Download over upload: each its rate, then its chart.
const NET_RATE_H = 20;
const NET_CHART_H = 44;
function networkTree(): Container {
	const rate = (id: string, label: string, sensor: string) =>
		lf(prim(id, 'text', { format: 'rate', label }, { sensor, w: 240, h: NET_RATE_H }), NET_RATE_H);
	const chart = (id: string, sensor: string) =>
		lf(
			prim(id, 'sparkline', { min: 0, seconds: 90 }, { sensor, w: 240, h: NET_CHART_H }),
			NET_CHART_H
		);
	return container(
		'net-root',
		'col',
		[
			rate('net-down-txt', '↓', 'net.down'),
			chart('net-down', 'net.down'),
			rate('net-up-txt', '↑', 'net.up'),
			chart('net-up', 'net.up')
		],
		{ align: 'stretch', gap: 4 }
	);
}

// The one of versions up to 0.0.74 (earlierWidgets.ts). gyng\Network: out (cyan ▲) over in (mint ▼) throughput histograms — FIXED-height rows so the
// cluster never shifts vertically — then a rate row (up left, down right). Each rate cell is a fixed
// fr half with tabular digits, the up value right-anchored + the down value left-anchored, so the
// numbers grow OUTWARD from the centre arrows and never shove the layout as the magnitude changes.
const HIST_H = 60; // fixed histogram row height (px)
const HIST_GAP = 4; // margin between the up + down histograms
const HIST_TEXT_GAP = 8; // margin between the histogram cluster and the rate text row
const RATE_H = 18; // the rate-text row height (the leaf hint + line-height headroom)
const HIST_SECONDS = 90; // 1.5× the default 60s window — the histograms retain more history
// The template's def box must fit the stacked content (two fixed histograms + their margins + the
// rate row), else the bottom rows clip. Derived from the constants so it can't drift when they change.
const NETWORK_H = HIST_H * 2 + HIST_GAP + HIST_TEXT_GAP + RATE_H; // 150
function earlierNetworkTree(): Container {
	const rate = (
		id: string,
		label: string,
		sensor: string,
		color: string,
		alignEnd: boolean
	): Leaf =>
		lf(
			prim(
				id,
				'text',
				{ format: 'rate', label, color },
				{
					sensor,
					w: 75,
					h: RATE_H,
					// This legacy 170px instrument has intentionally small, fixed readouts. The
					// wider inline preset inherits density tokens instead.
					css: `.np-text { gap: 4px; justify-content: ${alignEnd ? 'flex-end' : 'flex-start'}; }
.np-text .label { font-size: 11px; }
.np-text.rate .value { font-size: 12px; }`
				}
			),
			{ fr: 1 }
		);
	return container(
		'net-root',
		'col',
		[
			lf(
				prim(
					'net-up',
					'sparkline',
					{ histogram: true, min: 0, seconds: HIST_SECONDS, color: 'var(--np-accent)' },
					{ sensor: 'net.up', w: 150, h: HIST_H }
				),
				HIST_H,
				undefined,
				{ margin: { t: 0, r: 0, b: HIST_GAP, l: 0 } }
			),
			lf(
				prim(
					'net-down',
					'sparkline',
					{ histogram: true, min: 0, seconds: HIST_SECONDS, color: 'var(--np-label)' },
					{ sensor: 'net.down', w: 150, h: HIST_H }
				),
				HIST_H,
				undefined,
				{ margin: { t: 0, r: 0, b: HIST_TEXT_GAP, l: 0 } }
			),
			container(
				'net-rates',
				'row',
				[
					rate('net-up-txt', '▲', 'net.up', 'var(--np-accent)', true), // up: left cell, right-anchored
					rate('net-down-txt', '▼', 'net.down', 'var(--np-label)', false) // down: right cell, left-anchored
				],
				{ gap: 6, basis: 'content' }
			)
		],
		// Inter-row spacing comes from the histograms' own bottom margins (HIST_GAP, HIST_TEXT_GAP)
		// so the two gaps differ; the root col adds none of its own.
		{ align: 'stretch', gap: 0 }
	);
}

function inlineNetworkTree(): Container {
	const css = `.np-text { display: grid; font-size: var(--np-text-body, 14px); grid-template-columns: 0.8em 7ch minmax(24px, 1fr); column-gap: 4px; }
.np-text.rate .value { font-size: inherit; min-width: 0; text-align: left; white-space: nowrap; }`;
	return container(
		'net-inline',
		'row',
		[
			lf(
				prim(
					'net-inline-down',
					'text',
					{
						label: '↓',
						format: 'rate-short',
						showSparkline: true,
						sparklineSeconds: 90,
						sparklineWidth: 32,
						sparklineStretch: true,
						sparklineSmooth: true,
						sparklineScale: 'auto'
					},
					{ sensor: 'net.down', w: 174, h: 28, css }
				),
				{ fr: 1 },
				undefined,
				{ margin: { t: 0, r: 18, b: 0, l: 0 } }
			),
			lf(
				prim(
					'net-inline-up',
					'text',
					{
						label: '↑',
						format: 'rate-short',
						showSparkline: true,
						sparklineSeconds: 90,
						sparklineWidth: 32,
						sparklineStretch: true,
						sparklineSmooth: true,
						sparklineScale: 'auto'
					},
					{ sensor: 'net.up', w: 174, h: 28, css }
				),
				{ fr: 1 },
				undefined,
				{ margin: { t: 0, r: 0, b: 0, l: 18 } }
			)
		],
		// 48px between readings: 12px row gap + balanced 18px inner margins.
		// Keep the gap below the short-row spacing guard without increasing its height.
		{ gap: 12, align: 'center' }
	);
}

// gyng\Music: the now-playing widget (cover above title/artist), seeded with the default editable css.
function musicLeaf(): Leaf {
	return lf(prim('np', 'nowplaying', {}, { w: 180, h: 200, css: NOWPLAYING_DEFAULT_CSS }), {
		fr: 1
	});
}

export type Template = {
	id: string;
	name: string;
	description: string;
	/** The name inside its group, when that says part of `name`. */
	short?: string;
	/** The widget type or template it is another style of: listed under that one's row. */
	styleOf?: string;
	/** The widget type this only wraps: not listed, as the widget is. Its id keeps working. */
	sameAs?: string;
	/** The group it is listed under (core/catalogGroups.ts). A registered group is one list, so it needs none. */
	category?: string;
	size: { w: number; h: number }; // the group def's canvas size
	/** The template's configurable options as library ParamSpecs (select specs carry
	 * `choices` + a `default` + a dotted `target`/`targets` path into the tree). ONE spec drives both
	 * the insert-time options form AND the params of a def cloned from the template (newFromTemplate),
	 * so a cloned clock still switches 12/24-hour per instance. Absent → a one-click insert. */
	params?: ParamSpec[];
	/** The flow tree (the def's child) with the params' DEFAULTS baked in. Template-local ids;
	 * remapped to fresh ids on insert. Options apply on top via applyParams (instantiateTemplate). */
	tree: () => LayoutNode;
};

// The three clock languages, reused for both the weekday and the date selects.
const CLOCK_LANGS: NonNullable<ParamSpec['choices']> = [
	{ value: 'en', label: 'English' },
	{ value: 'ja', label: '日本語' },
	{ value: 'zh', label: '中文' }
];

// Every hour-width × separator combination as one select: the chosen VALUE is the literal dayjs
// format written to the time clock's `config.format` (a param value must be path-assignable data —
// the old hour+separator pair composed the format in code, which a serialized ParamSpec can't do).
const TIME_CHOICES: NonNullable<ParamSpec['choices']> = [
	{ value: 'HHmm', label: '24-hour · 1700' },
	{ value: 'HH:mm', label: '24-hour · 17:00' },
	{ value: 'HH.mm', label: '24-hour · 17.00' },
	{ value: 'hmm A', label: '12-hour · 500 PM' },
	{ value: 'h:mm A', label: '12-hour · 5:00 PM' },
	{ value: 'h.mm A', label: '12-hour · 5.00 PM' }
];

// Param targets are INDEX paths into clockTree's structure (children.0.children.0 = dt-time, children.1 =
// the row of dt-day, dt-date and dt-month). Index paths survive the fresh-id
// remap on insert/clone, which id-based paths would not. templates.test.ts pins each one to the
// node it must hit, so a clockTree reshuffle fails the suite instead of silently no-op'ing.
const CLOCK_PARAMS: ParamSpec[] = [
	{
		key: 'time',
		label: 'Time',
		default: 'HHmm',
		target: 'children.0.children.0.unit.config.format',
		choices: TIME_CHOICES
	},
	{
		key: 'weekdayLang',
		label: 'Weekday',
		default: 'ja',
		target: 'children.1.children.0.unit.config.locale',
		choices: CLOCK_LANGS
	},
	{
		key: 'dateLang',
		label: 'Date',
		default: 'en',
		// One language drives BOTH the day-of-month and the month name (they form one phrase).
		targets: [
			'children.1.children.1.unit.config.locale',
			'children.1.children.2.unit.config.locale'
		],
		choices: CLOCK_LANGS
	}
];

export const TEMPLATES: Template[] = [
	...displays.map(({ display, label, description }) => ({
		id: 'vector-' + display,
		styleOf: 'vectordisplay',
		category: 'System',
		name: label,
		description,
		size: VECTOR_META.defaultSize,
		tree: () =>
			leaf(
				prim(
					'vector',
					'vectordisplay',
					{ ...VECTOR_META.defaultConfig, display },
					VECTOR_META.defaultSize
				)
			)
	})),
	...aiUsageTemplates,
	{
		id: 'local-desktop',
		category: 'Legacy',
		name: 'Local desktop (legacy)',
		description: 'Clock, media, network, dynamic CPU core charts, and automatic monitor inputs',
		size: LOCAL_DESKTOP_DEF.size,
		tree: () => structuredClone(LOCAL_DESKTOP_DEF.child)
	},
	...dashboardMetas.map((meta) => ({
		id: `dashboard-widget-${meta.type}`,
		name: meta.label!,
		sameAs: meta.type,
		category: metaCategory(meta),
		description: meta.description!,
		size: meta.defaultSize!,
		tree: () => leaf(createWidget(meta.type, `template-${meta.type}`))
	})),
	{
		id: 'ai-assistant',
		sameAs: 'aichat',
		category: 'AI',
		name: 'AI Chat',
		description: 'Chat with your configured AI provider',
		size: { w: 360, h: 300 },
		tree: () => leaf(prim('ai-chat', 'aichat', { label: 'AI Chat' }, { w: 360, h: 300 }))
	},
	{
		id: 'ai-prompt',
		sameAs: 'assistant',
		category: 'AI',
		name: 'AI Prompt',
		description: 'A saved sensor prompt refreshed every 10 minutes; supports cron or manual runs',
		size: { w: 280, h: 96 },
		tree: () =>
			leaf(
				prim(
					'ai-prompt',
					'assistant',
					{
						prompt: 'Summarize my system status in one short, friendly sentence.',
						schedule: '10m',
						sensors: 'auto',
						speak: false,
						label: 'AI Prompt'
					},
					{ w: 280, h: 96 }
				)
			)
	},
	{
		id: 'cli-command',
		sameAs: 'command',
		category: 'Extras',
		name: 'CLI Command',
		description: 'Run a shell command and see its output',
		size: { w: 360, h: 220 },
		tree: () =>
			leaf(
				prim('cli-command', 'command', { label: 'CLI Command', command: '' }, { w: 360, h: 220 })
			),
		params: [{ key: 'command', label: 'Shell command', default: '', target: 'unit.config.command' }]
	},
	{
		id: 'clock-jp',
		category: 'Extras',
		name: 'Clock (JP weekday)',
		description: 'A large time with a small dial, over the weekday and date.',
		size: { w: 240, h: 72 },
		params: CLOCK_PARAMS,
		tree: clockTree
	},
	{
		id: 'system',
		category: 'Legacy',
		name: 'System monitor (legacy)',
		description: 'CPU, memory, and GPU readings with a chart for each CPU core.',
		size: { w: 170, h: 140 },
		params: [
			{
				key: 'smooth',
				label: 'Smooth charts',
				default: false,
				target: 'children.2.unit.config.smooth',
				choices: [
					{ value: 'false', label: 'Off' },
					{ value: 'true', label: 'On' }
				]
			}
		],
		tree: systemTree
	},
	{
		id: 'system-inline',
		category: 'Legacy',
		name: 'System monitor · Inline (legacy)',
		description:
			'CPU, memory, GPU and VRAM values with optional inline sparklines and per-core charts.',
		size: { w: 360, h: 140 },
		params: [
			{
				key: 'showSparklines',
				label: 'Inline sparklines',
				default: true,
				targets: [
					'children.0.children.0.unit.config.showSparkline',
					'children.0.children.1.unit.config.showSparkline',
					'children.0.children.2.unit.config.showSparkline',
					'children.1.children.0.unit.config.showSparkline',
					'children.1.children.1.unit.config.showSparkline'
				],
				choices: [
					{ value: 'true', label: 'On' },
					{ value: 'false', label: 'Off' }
				]
			},
			{
				key: 'smooth',
				label: 'Smooth charts',
				default: true,
				targets: [
					'children.0.children.0.unit.config.sparklineSmooth',
					'children.0.children.1.unit.config.sparklineSmooth',
					'children.0.children.2.unit.config.sparklineSmooth',
					'children.1.children.0.unit.config.sparklineSmooth',
					'children.1.children.1.unit.config.sparklineSmooth',
					'children.2.unit.config.smooth'
				],
				choices: [
					{ value: 'true', label: 'On' },
					{ value: 'false', label: 'Off' }
				]
			}
		],
		tree: () => systemTree(true)
	},
	{
		id: 'network',
		category: 'Network',
		name: 'Network speed',
		description: 'Download and upload rates, each over its chart.',
		size: { w: 240, h: 2 * (NET_RATE_H + NET_CHART_H) + 3 * 4 },
		params: [
			{
				key: 'smooth',
				label: 'Smooth charts',
				default: false,
				targets: ['children.1.unit.config.smooth', 'children.3.unit.config.smooth'],
				choices: [
					{ value: 'false', label: 'Off' },
					{ value: 'true', label: 'On' }
				]
			}
		],
		tree: networkTree
	},
	{
		id: 'data-use',
		category: 'Network',
		name: 'Data use',
		description:
			'How much this computer downloaded and uploaded today and this month, counted from when widgetsack first ran.',
		size: { w: 240, h: readingsHeight({ rows: DATA_USE_ROWS }) },
		tree: () =>
			lf(
				prim(
					'data-use',
					'readings',
					{ rows: structuredClone(DATA_USE_ROWS) },
					{ w: 240, h: readingsHeight({ rows: DATA_USE_ROWS }) }
				),
				{ fr: 1 }
			)
	},
	{
		id: 'network-inline',
		styleOf: 'network',
		category: 'Network',
		name: 'Network speed, one line',
		short: 'Speed, one line',
		description: 'Download and upload rates with optional inline sparklines on one row.',
		size: { w: 360, h: 28 },
		params: [
			{
				key: 'showSparklines',
				label: 'Inline sparklines',
				default: true,
				targets: ['children.0.unit.config.showSparkline', 'children.1.unit.config.showSparkline'],
				choices: [
					{ value: 'true', label: 'On' },
					{ value: 'false', label: 'Off' }
				]
			},
			{
				key: 'smooth',
				label: 'Smooth charts',
				default: true,
				targets: [
					'children.0.unit.config.sparklineSmooth',
					'children.1.unit.config.sparklineSmooth'
				],
				choices: [
					{ value: 'true', label: 'On' },
					{ value: 'false', label: 'Off' }
				]
			}
		],
		tree: inlineNetworkTree
	},
	{
		id: 'nowplaying',
		sameAs: 'nowplaying',
		category: 'Sound and media',
		name: 'Now playing',
		description: 'Compact media widget',
		size: { w: 180, h: 200 },
		tree: musicLeaf
	}
];

/** Network speed as it was up to 0.0.74, for earlierWidgets.ts. */
export const EARLIER_NETWORK: Template = {
	id: 'network',
	name: 'Network speed',
	description: '',
	size: { w: 170, h: NETWORK_H },
	tree: earlierNetworkTree
};

// ---- template registry (groups) ---------------------------------------------------------------
// The Add palette + widget designer used to read the TEMPLATES const directly; third-party plugin
// packages contribute their own template lists at runtime, so consumers now go through this small
// registry seam instead. The built-ins are the first (immutable) group — with nothing registered,
// listTemplateGroups() is exactly [{ group: 'Built-in', templates: TEMPLATES }], so built-in
// behavior is unchanged. Framework-agnostic: a plain subscribe/list pair (the widgets layer wraps
// it in useSyncExternalStore via useTemplateGroups).

export type TemplateGroup = { group: string; templates: Template[] };

/** The built-in templates' group name (always present, always first, never unregisterable). */
export const BUILTIN_TEMPLATE_GROUP = 'Built-in';

type RegisteredTemplateGroup = { label: string; templates: Template[] };

const templateGroups = new Map<string, RegisteredTemplateGroup>([
	[BUILTIN_TEMPLATE_GROUP, { label: BUILTIN_TEMPLATE_GROUP, templates: TEMPLATES }]
]);
const templateListeners = new Set<() => void>();
// Cached list identity so useSyncExternalStore sees a stable snapshot between changes.
let templateSnapshot: TemplateGroup[] | null = null;

function notifyTemplates(): void {
	templateSnapshot = null;
	for (const listener of templateListeners) listener();
}

/** Register (or replace) a template group by stable identity. `label` is only its palette heading,
 * so two plugin packages may share a display name without replacing each other's templates. */
export function registerTemplates(id: string, list: Template[], label = id): void {
	if (id === BUILTIN_TEMPLATE_GROUP) return;
	templateGroups.set(id, { label, templates: list.slice() });
	notifyTemplates();
}

/** Remove a registered template group (no-op for the built-ins / an unknown group). */
export function unregisterTemplates(id: string): void {
	if (id === BUILTIN_TEMPLATE_GROUP) return;
	if (templateGroups.delete(id)) notifyTemplates();
}

/** Every template group, built-ins first then registration order. Stable identity between changes. */
export function listTemplateGroups(): TemplateGroup[] {
	if (!templateSnapshot) {
		templateSnapshot = Array.from(templateGroups.values(), ({ label, templates }) => ({
			group: label,
			templates
		}));
	}
	return templateSnapshot;
}

/** A template's name without what its group already says: "Local desktop" under "Legacy". */
export function nameInSection(name: string, section: string): string {
	const [prefix, suffix] = [`${section} · `, ` (${section})`].map((s) => s.toLowerCase());
	const lower = name.toLowerCase();
	if (lower.startsWith(prefix)) return name.slice(prefix.length);
	return lower.endsWith(suffix) ? name.slice(0, -suffix.length) : name;
}

/** Subscribe to registry changes (register/unregister); returns the unsubscribe. */
export function subscribeTemplates(listener: () => void): () => void {
	templateListeners.add(listener);
	return () => {
		templateListeners.delete(listener);
	};
}

/** Find a template by id across every registered group (built-ins first). */
export function getTemplate(id: string): Template | undefined {
	for (const { templates } of templateGroups.values()) {
		const t = templates.find((tpl) => tpl.id === id);
		if (t) return t;
	}
	return undefined;
}

/** Fill a partial option map with each template param's default, dropping unknown keys and any value
 * that isn't one of the param's choices. Pure — drives both the picker's initial state and the
 * insert. A template with no params resolves to `{}`. */
export function resolveTemplateOptions(
	t: Template,
	partial: Record<string, string> = {}
): Record<string, string> {
	const out: Record<string, string> = {};
	for (const p of t.params ?? []) {
		const v = partial[p.key];
		out[p.key] =
			v !== undefined && (!p.choices || p.choices.some((c) => c.value === v))
				? v
				: String(p.default ?? '');
	}
	return out;
}

/** Build the template's tree with `options` applied: fresh defaults-baked tree + applyParams over the
 * validated option map — the SAME write path resolveGroup uses for def instance params, so insert-time
 * options and library params can never drift. Returns template-local ids (remap via freshIds). */
export function instantiateTemplate(t: Template, options?: Record<string, string>): LayoutNode {
	const tree = t.tree(); // a fresh tree each call — safe to write params onto
	return applyParams(tree, t.params, resolveTemplateOptions(t, options));
}

/** Deep-clone a flow tree (group children included) with fresh, unique node/unit ids. Template-local ids are stable, so two
 * inserts/defs from the same template must not share ids; leaf id mirrors its unit id (leaf()
 * invariant). Pure (modulo Math.random for the ids). */
export function freshIds(node: LayoutNode): LayoutNode {
	if (isContainer(node)) {
		const children = node.children.map(freshIds);
		const { pair } = node;
		return {
			...node,
			id: `${node.kind}-${rand()}`,
			children,
			...(pair && {
				pair: Object.fromEntries(
					children.flatMap(({ id }, i) => {
						const was = node.children[i].id;
						return was in pair ? [[id, pair[was]] as const] : [];
					})
				)
			})
		};
	}
	// A group's inline child is remapped too: instances share it, so ungrouping must not repeat ids.
	const unit = isGroup(node.unit)
		? { ...node.unit, id: `group-${rand()}`, child: freshIds(node.unit.child) }
		: { ...node.unit, id: `${node.unit.type}-${rand()}` };
	return { ...node, id: unit.id, unit };
}
