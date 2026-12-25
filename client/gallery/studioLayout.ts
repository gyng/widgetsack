// The desktop the UI audit photographs Studio with: a full 1920×1080 monitor of the widgets the app offers
// now, next to each other in columns, in every way of drawing a value. seed.ts has a value for each sensor
// used here. Dev/docs only.
import { desktopMonitorLayout } from '../src/lib/core/desktopPack';
import { emptyRoot, leaf, type Leaf } from '../src/lib/core/layoutTree';
import { starterMonitor } from '../src/lib/core/starterPack';
import { createWidget } from '../src/lib/core/widget';

type Item = { type: string; id: string; h: number; sensor?: string; config?: object };

/** Widgets below each other, from the top of the screen. */
function column(x: number, w: number, items: Item[], y = 48): Leaf[] {
	return items.map(({ type, id, h, sensor, config }) => {
		const unit = createWidget(type, id);
		const rect = { x, y, w, h };
		y += h + 32;
		return leaf({ ...unit, rect, sensor, config: { ...unit.config, ...config } });
	});
}

const GAUGES = [
	['arc', 'cpu.total', 'CPU'],
	['circle', 'gpu.util', 'GPU'],
	['needle', 'mem.used', 'MEM']
];

/** The serialized layout the dev mock answers `load_layout` with. */
export function studioShotLayout(): string {
	const [music] = starterMonitor().floating.filter(({ unit }) => unit.type === 'nowplaying');
	const floating: Leaf[] = [
		...desktopMonitorLayout(false).floating,
		...GAUGES.flatMap(([style, sensor, label], i) =>
			column(520 + i * 152, 128, [
				{ type: 'gauge', id: `sg-g-${style}`, h: 128, sensor, config: { label, unit: '%', style } }
			])
		),
		...column(
			520,
			432,
			[
				{ type: 'disks', id: 'sg-disks', h: 64 },
				{ type: 'history', id: 'sg-history', h: 180 },
				{ type: 'spectrum', id: 'sg-spectrum', h: 96 },
				{ type: 'ticker', id: 'sg-ticker', h: 96, config: { symbol: 'NVDA' } }
			],
			208
		),
		...column(1024, 400, [
			{ type: 'weather', id: 'sg-weather', h: 200 },
			{ type: 'agenda', id: 'sg-agenda', h: 260 },
			{ type: 'checklist', id: 'sg-tasks', h: 180 }
		]),
		{ ...music, unit: { ...music.unit, rect: { x: 1632, y: 48, w: 240, h: 296 } } } as Leaf,
		...column(
			1632,
			240,
			[
				{ type: 'ha.sensor', id: 'sg-temp', h: 48, sensor: 'demo.temperature' },
				{ type: 'ha.climate', id: 'sg-clim', h: 88, sensor: 'demo.climate' },
				{ type: 'ha.light', id: 'sg-light', h: 56, sensor: 'demo.light' },
				{ type: 'timer', id: 'sg-timer', h: 88 }
			],
			376
		)
	];
	return JSON.stringify({ version: 2, monitors: { default: { root: emptyRoot(), floating } } });
}
