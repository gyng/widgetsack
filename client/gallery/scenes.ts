// The desktops in the README's pictures. They use what the app ships with, so a reader gets the same.
import { DASHBOARD_SACKS } from '../src/lib/core/dashboardSacks';
import { desktopMonitorLayout } from '../src/lib/core/desktopPack';
import { emptyRoot, group, leaf, type MonitorLayout } from '../src/lib/core/layoutTree';
import { starterMonitor } from '../src/lib/core/starterPack';
import { createWidget } from '../src/lib/core/widget';
import wallpaper from './wallpaper.svg?url&no-inline';

const background = { kind: 'web', src: wallpaper } as const;

export const PICTURE = wallpaper;
/** The wallpaper as a picture the user chose, which GPU effects can read. */
const picture = { kind: 'image', src: 'dusk.svg' } as const;

/** Adds the wallpaper, which a real desktop has behind the overlay. */
export const onWallpaper = (monitor: MonitorLayout): MonitorLayout => ({ ...monitor, background });

function placed(
	type: string,
	id: string,
	x: number,
	y: number,
	w: number,
	h: number,
	sensor?: string,
	config = {}
) {
	const unit = createWidget(type, id);
	return leaf({ ...unit, rect: { x, y, w, h }, sensor, config: { ...unit.config, ...config } });
}

const RIGHT = 1440 - 48 - 240;
const SCENES: Record<string, () => MonitorLayout> = {
	/** The Desktop set with music and weather on the right. */
	desktop: () => {
		const music = starterMonitor().floating.find(({ unit }) => unit.type === 'nowplaying')!;
		const { floating } = desktopMonitorLayout(true);
		const right = { ...music, unit: { ...music.unit, rect: { x: RIGHT, y: 48, w: 240, h: 296 } } };
		return {
			root: emptyRoot(),
			floating: [
				...floating,
				right as typeof music,
				placed('weather', 'scene-weather', RIGHT, 392, 240, 100)
			]
		};
	},
	/** The same with dials, where themes differ most. */
	hero: () => {
		const { root, floating } = SCENES.desktop();
		const dials = [
			['cpu.total', 'CPU'],
			['gpu.util', 'GPU'],
			['mem.used', 'RAM']
		].map(([sensor, label], i) =>
			placed('gauge', `scene-${label}`, 48 + i * 152, 596, 128, 128, sensor, { label })
		);
		return { root, floating: [...floating, ...dials] };
	},
	/** Few and large, on the right: the name goes on the left of a link's picture. */
	social: () => {
		const music = starterMonitor().floating.find(({ unit }) => unit.type === 'nowplaying')!;
		const dials = [
			['cpu.total', 'CPU'],
			['gpu.util', 'GPU'],
			['mem.used', 'RAM']
		].map(([sensor, label], i) =>
			placed('gauge', `scene-${label}`, 72 + i * 176, 428, 144, 144, sensor, { label })
		);
		const cover = { ...music, unit: { ...music.unit, rect: { x: 800, y: 72, w: 408, h: 496 } } };
		return {
			root: emptyRoot(),
			floating: [cover as typeof music, ...dials]
		};
	},
	/** Few and large, for a clip of Studio, where the canvas is small. */
	small: () => ({
		root: emptyRoot(),
		floating: [
			...starterMonitor().floating.slice(0, 2),
			placed('weather', 'scene-weather', 48, 290, 240, 100)
		]
	}),
	/** One of each kind of drawing, for a picture per theme. */
	themes: () => ({
		root: emptyRoot(),
		floating: [
			...starterMonitor().floating.slice(0, 2),
			placed('gauge', 'scene-cpu', 48, 244, 108, 108, 'cpu.total', { label: 'CPU' }),
			placed('gauge', 'scene-gpu', 180, 244, 108, 108, 'gpu.util', { label: 'GPU' })
		]
	})
};

/** The monitor a scene is laid out for. */
export const sceneSize = (name: string) =>
	name === 'small' ? { width: 960, height: 600 } : { width: 1440, height: 810 };

export const isScene = (name: string) => name in SCENES;
export function sceneLayout(
	name: string,
	theme = '',
	forEffects = false,
	/** Scenes for more monitors, by key. */
	others: Record<string, string> = {}
): string {
	const monitor = onWallpaper(SCENES[name]());
	if (forEffects) monitor.background = picture;
	const more = Object.fromEntries(
		Object.entries(others).map(([key, scene]) => [key, onWallpaper(SCENES[scene]())])
	);
	return JSON.stringify({ version: 2, theme, monitors: { default: monitor, ...more } });
}

export function sackMonitor(name: string): MonitorLayout {
	const [def] = DASHBOARD_SACKS[name].library!.defs;
	const unit = group(def.id, def.size, def.child, { def: def.id, config: { x: 48, y: 48 } });
	return { root: emptyRoot(), floating: [leaf(unit)] };
}
