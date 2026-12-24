// The built-in widget sets as an overlay shows them, for `npm run audit:ui` and the README's
// pictures (`npm run gen:readme`). `?set=<name>&theme=<built-in id>`
// loads one, with the theme chosen as a person would, so a set's own colors still apply. Without a name
// the page only lists them in `window.widgetSets`.
import '../src/fonts.css';
import { mockWindows } from '@tauri-apps/api/mocks';
import { createRoot } from 'react-dom/client';
import App from '../src/App';
import {
	BUILTIN_LAYOUT_NAMES,
	builtinLayout,
	isBuiltinLayout
} from '../src/lib/core/builtinLayouts';
import { DASHBOARD_SACKS } from '../src/lib/core/dashboardSacks';
import type { MonitorLayout } from '../src/lib/core/layoutTree';
import { unpackLayout } from '../src/lib/core/savedLayout';
import { installDevMock } from '../src/lib/devMock';
import { registerSource } from '../src/lib/core/plugin';
import fireflies from '../../docs/showcase/fireflies.css?raw';
import { isScene, onWallpaper, PICTURE, sackMonitor, sceneLayout } from './scenes';
import { advance, freezeClock, demoSessions, seedHub } from './seed';

const names = [...new Set([...BUILTIN_LAYOUT_NAMES, ...Object.keys(DASHBOARD_SACKS)])];

function layoutOf(name: string, theme: string, wallpaper: boolean): string {
	if (isScene(name)) return sceneLayout(name, theme, query.has('effects'));
	const look = wallpaper ? onWallpaper : (monitor: MonitorLayout) => monitor;
	if (isBuiltinLayout(name)) {
		const monitor = look(unpackLayout(builtinLayout(name)!)!);
		return JSON.stringify({ version: 2, theme, monitors: { default: monitor } });
	}
	const { library, tokens } = DASHBOARD_SACKS[name];
	const monitors = { default: look(sackMonitor(name)) };
	return JSON.stringify({ version: 2, theme, monitors, library, tokens });
}

const TASKS = JSON.stringify([
	{ id: 'one', text: 'Review today’s agenda', done: true },
	{ id: 'two', text: 'Ship the update', done: false },
	{ id: 'three', text: 'Reply to Sam', done: false }
]);

/** Themes from docs/showcase, as if the user had saved them. */
const USER_THEMES: Record<string, string> = { fireflies };

const ready = () => document.body.setAttribute('data-ready', 'true');
const query = new URLSearchParams(location.search);
const wanted = query.get('set');
const theme = query.get('theme') ?? 'hairline';
if (wanted === null) {
	Object.assign(window, { widgetSets: names });
	ready();
} else {
	installDevMock({
		sessions: demoSessions(),
		layout: layoutOf(
			wanted,
			theme in USER_THEMES ? theme : `builtin:${theme}`,
			query.has('wallpaper')
		)
	});
	mockWindows('main'); // the overlay, not Studio
	// What an overlay asks about its own window, which the Studio mock has no need to answer.
	const own: Record<string, unknown> = {
		'plugin:window|get_all_windows': ['main'],
		'plugin:window|outer_position': { x: 0, y: 0 },
		'plugin:window|inner_position': { x: 0, y: 0 },
		'plugin:window|outer_size': { width: innerWidth, height: innerHeight },
		'plugin:window|inner_size': { width: innerWidth, height: innerHeight },
		'plugin:window|scale_factor': 1,
		list_themes: Object.keys(USER_THEMES),
		load_theme: USER_THEMES[theme] ?? null
	};
	const { __TAURI_INTERNALS__: tauri } = window as unknown as {
		__TAURI_INTERNALS__: {
			invoke: (cmd: string, ...rest: unknown[]) => Promise<unknown>;
			convertFileSrc: () => string;
		};
	};
	const studioInvoke = tauri.invoke;
	tauri.convertFileSrc = () => PICTURE;
	tauri.invoke = (cmd, ...rest) =>
		cmd in own ? Promise.resolve(own[cmd]) : studioInvoke(cmd, ...rest);
	freezeClock();
	// Lists are kept per widget, whose place on screen is part of the key.
	const readItem = Storage.prototype.getItem;
	Storage.prototype.getItem = function (key) {
		return key.startsWith('checklist:') ? TASKS : readItem.call(this, key);
	};
	registerSource({
		id: 'demo-sets',
		start: async (hub) => {
			seedHub(hub);
			// A nearly full disk, so the alerts widget has something to say.
			hub.ingest({
				sensor: 'disk.c.used.pct',
				ts_ms: Date.now(),
				value: { kind: 'scalar', value: 92 }
			});
			Object.assign(window, { advance: () => advance(hub) });
			return () => undefined;
		}
	});
	createRoot(document.getElementById('root')!).render(<App />);
	requestAnimationFrame(() => requestAnimationFrame(ready));
}
