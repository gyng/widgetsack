import { afterEach, expect, it, vi } from 'vitest';
vi.setConfig({ testTimeout: 30_000 });
// Two outside displays of one size. C has the widgets; B has none, so C's saved window fits B too.
const at = (name: string, x: number) => ({
	name,
	position: { x, y: 0 },
	size: { width: 2000, height: 1000 },
	scaleFactor: 1
});
const state = vi.hoisted(() => ({
	monitors: [] as unknown[],
	saved: vi.fn(),
	destroyed: [] as string[]
}));
vi.mock('@tauri-apps/api/window', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/window')>()),
	availableMonitors: async () => state.monitors,
	primaryMonitor: async () => state.monitors[0],
	getCurrentWindow: () => ({ label: 'main' })
}));
vi.mock('@tauri-apps/api/webviewWindow', () => ({
	getAllWebviewWindows: async () =>
		['overlay-C']
			.filter((label) => !state.destroyed.includes(label))
			.map((label) => ({ label, destroy: async () => void state.destroyed.push(label) })),
	WebviewWindow: class {
		constructor(label: string) {
			throw new Error(`unexpected ${label}`);
		}
	}
}));
const widgets = {
	root: { id: 'r', kind: 'col', children: [] },
	floating: [
		{ id: 't', unit: { id: 't', type: 'text', rect: { x: 0, y: 0, w: 10, h: 10 }, config: {} } }
	]
};
vi.mock('@tauri-apps/api/core', () => ({
	invoke: async (command: string) => {
		if (command === 'save_layout') state.saved();
		return {
			list_display_names: [
				{ gdi: 'Monitor #1@0,0', friendly: '', stable: 'A' },
				{ gdi: 'Monitor #7@2000,0', friendly: '', stable: 'B' }
			],
			load_layout: JSON.stringify({ version: 2, monitors: { default: widgets, C: widgets } }),
			window_state_hints: [{ label: 'overlay-C', width: 2000, height: 1000, x: -2000, y: 0 }]
		}[command];
	}
}));
vi.mock('./bridge/logging', () => ({ logClient: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

it.each([
	['is not identified yet', true, []],
	['is unplugged', false, ['overlay-C']]
])('keeps the layout of a display that %s', async (_name, connected, destroyed) => {
	vi.resetModules();
	vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/605' });
	state.destroyed = [];
	state.monitors = [
		at('Monitor #1', 0),
		at('Monitor #7', 2000),
		...(connected ? [at('Monitor #7', -2000)] : [])
	];
	const { reconcileOverlays } = await import('./overlay');
	await reconcileOverlays();
	expect(state.saved).not.toHaveBeenCalled();
	expect(state.destroyed).toEqual(destroyed);
});
