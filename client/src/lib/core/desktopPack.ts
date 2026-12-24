// The groups of the original desktop (large date, readings with core charts, network, AI usage, monitor
// inputs) in the current look. Each is a widget of its own, and all follow the theme.
import { aiUsageTemplates } from './aiUsageTemplates';
import { container, emptyRoot, type LayoutNode, type Leaf, type WidgetDef } from './layoutTree';
import { readingsHeight, type ReadingRow } from './readings';
import type { Sack } from './sack';
import { packLayout } from './savedLayout';
import { part, stackWidgets } from './starterPack';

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
const group = (id: string, name: string, h: number, child: WidgetDef['child']): WidgetDef => ({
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
) => group(id, name, h, column(id, [part(`desktop-${id}`, type, config, { w: WIDTH, h, css })]));

const defs: WidgetDef[] = [
	group(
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
	group(
		'network',
		'Network',
		20,
		container(
			'desktop-network-root',
			'row',
			[rate('down', '\u2193', 'net.down'), rate('up', '\u2191', 'net.up')],
			{ gap: 24, align: 'stretch' }
		)
	),
	single('usage', usage.name, 'aiusage', 72, usageUnit.config, usageUnit.css),
	single('inputs', 'Monitor inputs', 'monitorswitch', 56, { showStats: true })
];

export const DESKTOP_SACK: Sack = {
	kind: 'widgetsack/sack',
	version: 1,
	name: 'Desktop',
	library: { version: 1, defs }
};

/** The set as a layout. A Mac can't switch monitor inputs, so it goes without. */
export function desktopPreset(mac = false) {
	const shown = defs.filter(({ id }) => !mac || id !== 'desktop-inputs');
	return packLayout({ root: emptyRoot(), floating: stackWidgets(shown) }, DESKTOP_NAME);
}
