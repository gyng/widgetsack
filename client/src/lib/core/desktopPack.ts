// The groups of the original desktop (large date, readings with core charts, network, AI usage, monitor
// inputs) in the current look. Each is a widget of its own, and all follow the theme.
import { aiUsageTemplates } from './aiUsageTemplates';
import {
	container,
	emptyRoot,
	group,
	leaf,
	type LayoutNode,
	type Leaf,
	type WidgetDef,
	type MonitorLayout
} from './layoutTree';
import { readingsHeight, type ReadingRow } from './readings';
import type { Sack } from './sack';
import { packLayout } from './savedLayout';
import { part, stackWidgets } from './starterPack';
import type { Template } from './templates';

export const DESKTOP_NAME = 'Built-in: Desktop';

const WIDTH = 400;
const LINE = 44; // one line of the large date

const line = (id: string, config: Record<string, unknown>) =>
	part(`desktop-${id}`, 'clock', config, {
		w: WIDTH,
		h: LINE,
		css: `.np-clock .value { font-size: 40px; line-height: ${LINE}px; }`
	});

const number = (id: string, sensor: string, label: string): ReadingRow => ({
	id,
	show: 'number',
	sensor,
	label
});
const READINGS = {
	rows: [
		number('cpu', 'cpu.total', 'CPU'),
		number('memory', 'mem.used', 'RAM'),
		number('swap', 'swap.used', 'Swap'),
		number('gpu', 'gpu.util', 'GPU'),
		number('vram', 'gpu.vram', 'VRAM'),
		{ id: 'threads', show: 'threads' }
	],
	across: 3
};
// Room for the four lines of a 32-thread processor. More or fewer lines only change the space below.
const READINGS_H = readingsHeight({ ...READINGS, cols: 8 }, () => ({
	kind: 'scalar',
	value: 32
}));

const rate = (id: string, label: string, sensor: string): Leaf => ({
	...part(
		`desktop-${id}`,
		'text',
		{ label, format: 'rate-short', showSparkline: true, sparklineStretch: true },
		{ sensor, h: 20, css: '.np-text .value { min-width: 56px; }' }
	),
	basis: { fr: 1 }
});

const usage = aiUsageTemplates.find(({ id }) => id === 'ai-usage-compact')!;
const usageUnit = (usage.tree() as Leaf).unit as { config: Record<string, unknown>; css?: string };

const column = (id: string, children: LayoutNode[]) =>
	container(`desktop-${id}-root`, 'col', children, { gap: 0, align: 'stretch' });
const widget = (id: string, name: string, h: number, child: WidgetDef['child']): WidgetDef => ({
	id: `desktop-${id}`,
	name,
	size: { w: WIDTH, h },
	child
});
const single = (
	id: string,
	name: string,
	type: string,
	h: number,
	config: Record<string, unknown>,
	css?: string
) => widget(id, name, h, column(id, [part(`desktop-${id}`, type, config, { w: WIDTH, h, css })]));

const defs: WidgetDef[] = [
	widget(
		'date',
		'Large date',
		3 * LINE,
		column('date', [
			{
				...container(
					'desktop-date-time',
					'row',
					[
						{ ...line('time', { format: 'HHmm' }), basis: 'content' },
						{
							...part(
								'desktop-dial',
								'analogclock',
								{ showCap: false, showNumbers: false, showTicks: false, lineWidth: 1.5 },
								{ w: 32, h: 32 }
							),
							margin: { t: 6, r: 0, b: 6, l: 0 }
						}
					],
					{ gap: 12, align: 'stretch' }
				),
				basis: LINE
			},
			line('weekday', { format: 'ddd', locale: 'ja' }),
			line('day', { format: 'D MMMM' })
		])
	),
	single('readings', 'System readings', 'readings', READINGS_H, READINGS),
	widget(
		'network',
		'Network speed',
		20,
		container(
			'desktop-network-root',
			'row',
			[rate('down', '\u2193', 'net.down'), rate('up', '\u2191', 'net.up')],
			{ gap: 24, align: 'stretch' }
		)
	),
	single('usage', 'AI quotas', 'aiusage', 72, usageUnit.config, usageUnit.css),
	single('inputs', 'Monitor inputs', 'monitorswitch', 56, { showStats: true })
];

export const DESKTOP_SACK: Sack = {
	kind: 'widgetsack/sack',
	version: 1,
	name: 'Desktop',
	library: { version: 1, defs }
};

const SUMMARIES: Record<string, string> = {
	'desktop-date': 'Time with a small dial, weekday and date in large type',
	'desktop-readings': 'CPU, memory, swap and GPU over a chart for each thread',
	'desktop-network': 'Download and upload side by side, each with a graph',
	'desktop-usage': 'Codex and Claude quotas, one line each',
	'desktop-inputs': 'Display name, resolution and input buttons'
};
const GAP = 28;

/** What this computer can run: a Mac can't switch monitor inputs. */
const available = (mac: boolean) => defs.filter(({ id }) => !mac || id !== 'desktop-inputs');

/** The groups for the Add list: all of them as one widget, then each on its own. */
export function desktopTemplates(mac: boolean): Template[] {
	const shown = available(mac);
	const all: Template = {
		id: 'desktop-all',
		name: 'Whole desktop',
		description: 'All the Desktop widgets in one column',
		size: {
			w: WIDTH,
			h: shown.reduce((h, { size }) => h + size.h, (shown.length - 1) * GAP)
		},
		tree: () =>
			container(
				'desktop-all-root',
				'col',
				// Groups inside the group, so ungrouping it gives the same widgets as adding them one by one.
				shown.map(({ id, name, child, size }) => ({
					...leaf(group(`${id}-part`, size, structuredClone(child), { name })),
					basis: size.h
				})),
				{ gap: GAP, align: 'stretch' }
			)
	};
	return [
		all,
		...shown.map(({ id, name, size, child }) => ({
			id,
			name,
			description: SUMMARIES[id],
			size,
			tree: () => structuredClone(child)
		}))
	];
}

/** The set as a layout. */
export const desktopMonitorLayout = (mac: boolean): MonitorLayout => ({
	root: emptyRoot(),
	floating: stackWidgets(available(mac))
});
export const desktopPreset = (mac = false) => packLayout(desktopMonitorLayout(mac), DESKTOP_NAME);
