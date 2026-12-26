// Studio screenshot capture. Unlike the widget gallery (which renders WidgetHosts directly), this
// boots the REAL app in its studio role under the Tauri dev mock — so the README's studio shot shows
// exactly the shipping editor: the two-tier action bar, the left nav + Outline, the stage with the
// built-in demo layout, and the Inspector. A demo SensorSource seeds Canvas's own telemetry hub so
// the seeded gauges/bars/sparklines render live-looking values, and the clock is frozen for a
// deterministic capture. Shot by scripts/readme-shots.mjs and scripts/screenshots.mjs. Dev/docs only.
import { createRoot } from 'react-dom/client';
import { installDevMock } from '../src/lib/devMock';
import { registerSource } from '../src/lib/core/plugin';
import { sceneLayout, sceneSize } from './scenes';
import { advance, freezeClock, demoSessions, seedHub } from './seed';
import { studioShotLayout } from './studioLayout';
import { loadWindow } from '../src/App';
import '../src/styles.css';
import '../src/fonts.css';

// Forces the studio role + serves the showcase layout for load_layout (a full monitor's worth of
// widgets — the null fallback left the stage nearly empty). Install before the app boots.
// `?starter` shows what a new install starts with.
// `?scene=<name>` shows a desktop from the README (scenes.ts).
const query = new URLSearchParams(location.search);
const scene = query.get('scene');
const starter = query.has('starter');
installDevMock({
	sessions: demoSessions(),
	monitorName: 'Desk monitor',
	monitorSize: scene ? sceneSize(scene) : undefined,
	layout: scene
		? sceneLayout(scene, 'builtin:hairline', false, { 'Mock-side': 'themes' })
		: starter
			? undefined
			: studioShotLayout()
});
freezeClock();

// useStudioInit calls startAllSources(hub) on mount → this source's start(hub) runs and fills the hub
// with the same deterministic snapshot the gallery uses (the live `system` source has no backend here).
registerSource({
	id: 'demo-shot',
	start: async (hub) => {
		seedHub(hub);
		Object.assign(window, { advance: () => advance(hub) });
		return () => undefined;
	}
});

// The number would be out of date with the next release.
document.head.append(
	Object.assign(document.createElement('style'), { textContent: '.st-version { display: none }' })
);

const root = document.getElementById('root');
if (root) {
	const App = await loadWindow();
	createRoot(root).render(<App />);
	// "Ready to shoot" after a couple of painted frames (layout solved, meters filled).
	requestAnimationFrame(() =>
		requestAnimationFrame(() => document.body.setAttribute('data-ready', 'true'))
	);
}
