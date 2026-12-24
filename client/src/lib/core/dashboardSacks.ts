import type { Sack } from './sack';
import { container, type LayoutNode } from './layoutTree';
import { MUSIC_CSS, part, STARTER_NAME, STARTER_SACK, timeAndDate } from './starterPack';
import { DESKTOP_NAME, DESKTOP_SACK } from './desktopPack';
import { LOCAL_DESKTOP_PRESET_NAME, LOCAL_DESKTOP_SACK } from './localDesktop';

const WIDTH = 320;
const GAP = 24;
const TIME_H = 84;

type Item = {
	type: string;
	h: number;
	config?: Record<string, unknown>;
	sensor?: string;
	css?: string;
};

/** The time and date over a column of widgets. It has no card or colors of its own, so it follows the theme. */
function dashboard(name: string, items: Item[]): Sack {
	const id = `dashboard-${name.toLowerCase()}`;
	const time: LayoutNode = { ...timeAndDate(id), basis: TIME_H };
	const widgets = items.map(({ type, config = {}, ...look }, i) =>
		part(`${id}-${i}`, type, config, { w: WIDTH, ...look })
	);
	return {
		kind: 'widgetsack/sack',
		version: 1,
		name,
		library: {
			version: 1,
			defs: [
				{
					id,
					name: `${name} dashboard`,
					size: { w: WIDTH, h: items.reduce((h, item) => h + GAP + item.h, TIME_H) },
					child: container(`${id}-root`, 'col', [time, ...widgets], {
						gap: GAP,
						align: 'stretch'
					}),
					// Keeps its width when dropped into a column that would stretch it.
					css: `&[data-group=""] { width: ${WIDTH}px; max-width: 100%; }`
				}
			]
		}
	};
}

/** Built-in sacks share the exact import path used by user-exported sacks; no files are overwritten. */
export const DASHBOARD_SACKS: Record<string, Sack> = {
	[STARTER_NAME]: STARTER_SACK,
	[DESKTOP_NAME]: DESKTOP_SACK,
	[LOCAL_DESKTOP_PRESET_NAME]: LOCAL_DESKTOP_SACK,
	// Alerts come last: they take no visible space until something needs attention.
	'Built-in: Work': dashboard('Work', [
		{ type: 'agenda', h: 160, config: { maxRows: 2 } },
		{
			type: 'timer',
			h: 64,
			css: '.timer { align-items: flex-start; }\n.timer-btn { justify-items: start; }'
		},
		{ type: 'checklist', h: 180 },
		{ type: 'alerts', h: 64 }
	]),
	'Built-in: Gaming': dashboard('Gaming', [
		{ type: 'gpu', h: 128 },
		{ type: 'history', h: 150, config: { label: 'CPU / GPU', showThreshold: true } },
		{ type: 'ping', h: 24 },
		{ type: 'nowplaying', h: 144, css: MUSIC_CSS }
	]),
	'Built-in: Home': dashboard('Home', [
		{ type: 'weather', h: 100 },
		{ type: 'agenda', h: 160, config: { maxRows: 2 } },
		{ type: 'servicehealth', h: 72, config: { label: 'Home Assistant', url: '' } },
		{ type: 'checklist', h: 180, config: { label: 'Home tasks' } }
	]),
	'Built-in: Minimal': dashboard('Minimal', [
		{ type: 'text', h: 20, sensor: 'net.down', config: { label: '↓', format: 'rate' } },
		{
			type: 'history',
			h: 80,
			config: { sensorIds: 'cpu.total', showStats: false, label: 'CPU' }
		},
		{ type: 'alerts', h: 64 }
	])
};
