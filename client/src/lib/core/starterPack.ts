// The widgets a new install starts with, also offered as a saved layout and as a sack.
import {
	container,
	emptyRoot,
	group,
	isGroup,
	isLeaf,
	leaf,
	type LayoutNode,
	type Container,
	type Leaf,
	type MonitorLayout,
	type WidgetDef
} from './layoutTree';
import { readingsHeight, type ReadingRow } from './readings';
import type { Sack } from './sack';
import { packLayout } from './savedLayout';
import { freshIds } from './templates';
import { createWidget, NOWPLAYING_DEFAULT_CSS } from './widget';

export const STARTER_NAME = 'Built-in: Starter';

const WIDTH = 240;
const MARGIN = 48; // from the screen's top left corner
const GAP = 32;
const MUSIC_H = WIDTH + 56; // a square cover as wide as the column, a title and an artist
const SYSTEM: { rows: ReadingRow[] } = {
	rows: [
		{ id: 'cpu', label: 'CPU', sensor: 'cpu.total', show: 'bar' },
		{ id: 'memory', label: 'Memory', sensor: 'mem.used', show: 'bar' },
		{ id: 'gpu', label: 'GPU', sensor: 'gpu.util', show: 'bar' }
	]
};
const SYSTEM_H = readingsHeight(SYSTEM);

type Look = { sensor?: string; css?: string; w?: number; h: number };
/** One widget of a column that comes with the app, as wide as the column. */
export function part(id: string, type: string, config: Record<string, unknown>, look: Look): Leaf {
	const unit = createWidget(type, id);
	return {
		...leaf({
			...unit,
			rect: { x: 0, y: 0, w: look.w ?? WIDTH, h: look.h },
			config: { ...unit.config, ...config },
			...(look.sensor ? { sensor: look.sensor } : {}),
			...(look.css ? { css: look.css } : {})
		}),
		basis: look.h,
		halign: 'fill'
	};
}

const rate = (id: string, label: string, sensor: string) =>
	part(
		`starter-${id}`,
		'text',
		{ label, format: 'rate', showSparkline: true, sparklineStretch: true },
		{ sensor, h: 20, css: '.np-text .value { min-width: 84px; }' }
	);

const column = (id: string, gap: number, children: LayoutNode[]) =>
	container(`starter-${id}-root`, 'col', children, { gap, align: 'stretch' });

/** A large time over the date, 84px tall. */
export const timeAndDate = (prefix: string) =>
	container(
		`${prefix}-clock-root`,
		'col',
		[
			part(
				`${prefix}-time`,
				'clock',
				{ format: 'HH:mm' },
				{ h: 56, css: '.np-clock .value { font-size: 56px; }' }
			),
			part(
				`${prefix}-date`,
				'clock',
				{ format: 'dddd D MMMM' },
				{ h: 24, css: '.np-clock .value { font-size: 16px; opacity: 0.7; }' }
			)
		],
		{ gap: 4, align: 'stretch' }
	);

/** Title and artist under the cover. */
export const MUSIC_CSS = `${NOWPLAYING_DEFAULT_CSS}
.np-title { font-size: 16px; line-height: 1.3; margin-top: 8px; }
.np-artist { font-size: 14px; line-height: 1.3; margin-bottom: 0; opacity: 0.7; }`;

const defs: WidgetDef[] = [
	{
		id: 'starter-clock',
		name: 'Time and date',
		size: { w: WIDTH, h: 84 },
		child: timeAndDate('starter')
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
		size: { w: WIDTH, h: MUSIC_H },
		child: column('music', 0, [
			part(
				'starter-music',
				'nowplaying',
				{},
				{
					h: MUSIC_H,
					css: MUSIC_CSS
				}
			)
		])
	},
	// Last, so adding readings has room to grow downwards.
	{
		id: 'starter-system',
		name: 'System',
		size: { w: WIDTH, h: SYSTEM_H },
		child: column('system', 0, [part('starter-system', 'readings', SYSTEM, { h: SYSTEM_H })])
	}
];

export const STARTER_SACK: Sack = {
	kind: 'widgetsack/sack',
	version: 1,
	name: 'Starter',
	library: { version: 1, defs }
};

/** Widgets in a column at the top left, each one its own. Fresh ids per call. */
export function stackWidgets(defs: WidgetDef[]): Leaf[] {
	let y = MARGIN;
	return defs.map((def) => {
		const child = freshIds(def.child) as Container;
		const [only] = child.children;
		const { w, h } = def.size;
		const at = { x: MARGIN, y };
		y += h + GAP;
		// A lone widget goes in as itself, so it can be selected and resized directly.
		if (child.children.length === 1 && isLeaf(only) && !isGroup(only.unit))
			return leaf({ ...only.unit, rect: { ...at, w, h } });
		const id = `${def.id}-${crypto.randomUUID().slice(0, 8)}`;
		return leaf(group(id, def.size, child, { name: def.name, config: at }));
	});
}

export const starterWidgets = () => stackWidgets(defs);

export const starterMonitor = (): MonitorLayout => ({
	root: emptyRoot(),
	floating: starterWidgets()
});
export const starterPreset = () => packLayout(starterMonitor(), STARTER_NAME);
