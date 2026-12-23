// The widgets a new install starts with, also offered as a saved layout and as a sack.
import {
	container,
	emptyRoot,
	group,
	leaf,
	type LayoutNode,
	type Leaf,
	type MonitorLayout,
	type WidgetDef
} from './layoutTree';
import type { Sack } from './sack';
import { packLayout } from './savedLayout';
import { freshIds } from './templates';
import { createWidget, NOWPLAYING_DEFAULT_CSS } from './widget';

export const STARTER_NAME = 'Built-in: Starter';

const WIDTH = 240;
const MARGIN = 48; // from the screen's top left corner
const GAP = 32;

type Look = { sensor?: string; css?: string; h: number };
function part(id: string, type: string, config: Record<string, unknown>, look: Look): Leaf {
	const unit = createWidget(type, `starter-${id}`);
	return {
		...leaf({
			...unit,
			rect: { x: 0, y: 0, w: WIDTH, h: look.h },
			config: { ...unit.config, ...config },
			...(look.sensor ? { sensor: look.sensor } : {}),
			...(look.css ? { css: look.css } : {})
		}),
		basis: look.h,
		halign: 'fill'
	};
}

/** A name and its percentage over a thin bar. */
const meter = (id: string, label: string, sensor: string) =>
	container(
		`starter-${id}-meter`,
		'col',
		[
			part(
				`${id}-value`,
				'text',
				{ label, format: 'percent' },
				{ sensor, h: 18, css: '.np-text { justify-content: space-between; }' }
			),
			part(`${id}-bar`, 'bar', { label: '' }, { sensor, h: 4 })
		],
		{ gap: 4, align: 'stretch', basis: 26 }
	);
const rate = (id: string, label: string, sensor: string) =>
	part(
		id,
		'text',
		{ label, format: 'rate', showSparkline: true, sparklineStretch: true },
		{ sensor, h: 20, css: '.np-text .value { min-width: 84px; }' }
	);

const column = (id: string, gap: number, children: LayoutNode[]) =>
	container(`starter-${id}-root`, 'col', children, { gap, align: 'stretch' });

const defs: WidgetDef[] = [
	{
		id: 'starter-clock',
		name: 'Time and date',
		size: { w: WIDTH, h: 84 },
		child: column('clock', 4, [
			part(
				'time',
				'clock',
				{ format: 'HH:mm' },
				{ h: 56, css: '.np-clock .value { font-size: 56px; }' }
			),
			part(
				'date',
				'clock',
				{ format: 'dddd D MMMM' },
				{ h: 24, css: '.np-clock .value { font-size: 16px; opacity: 0.7; }' }
			)
		])
	},
	{
		id: 'starter-system',
		name: 'System',
		size: { w: WIDTH, h: 102 },
		child: column('system', 12, [
			meter('cpu', 'CPU', 'cpu.total'),
			meter('memory', 'Memory', 'mem.used'),
			meter('gpu', 'GPU', 'gpu.util')
		])
	},
	{
		id: 'starter-network',
		name: 'Network speed',
		size: { w: WIDTH, h: 48 },
		child: column('network', 8, [rate('down', '↓', 'net.down'), rate('up', '↑', 'net.up')])
	},
	{
		id: 'starter-music',
		name: 'Now playing',
		size: { w: WIDTH, h: 200 },
		child: column('music', 0, [
			part(
				'music',
				'nowplaying',
				{},
				{
					h: 200,
					css: `${NOWPLAYING_DEFAULT_CSS}
.np-title { font-size: 16px; line-height: 1.3; margin-top: 8px; }
.np-artist { font-size: 14px; line-height: 1.3; margin-bottom: 0; opacity: 0.7; }`
				}
			)
		])
	}
];

export const STARTER_SACK: Sack = {
	kind: 'widgetsack/sack',
	version: 1,
	name: 'Starter',
	library: { version: 1, defs }
};

/** The starter widgets in a column at the top left, each its own group. Fresh ids per call. */
export function starterWidgets(): Leaf[] {
	let y = MARGIN;
	return defs.map((def) => {
		const unit = group(
			`${def.id}-${crypto.randomUUID().slice(0, 8)}`,
			def.size,
			freshIds(def.child),
			{
				name: def.name,
				config: { x: MARGIN, y }
			}
		);
		y += def.size.h + GAP;
		return leaf(unit);
	});
}

export const starterMonitor = (): MonitorLayout => ({
	root: emptyRoot(),
	floating: starterWidgets()
});
export const starterPreset = () => packLayout(starterMonitor(), STARTER_NAME);
