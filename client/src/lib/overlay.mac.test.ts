import { afterEach, expect, it, vi } from 'vitest';
vi.setConfig({ testTimeout: 30_000 });
// A Retina laptop with two monitors of one model beside it, as tao reports them: each display's numbers
// are its points times its own scale.
const at = (name: string, x: number, width: number, scaleFactor: number) => ({
	name,
	position: { x: x * scaleFactor, y: 0 },
	size: { width: width * scaleFactor, height: 1000 * scaleFactor },
	scaleFactor
});
const fixture = vi.hoisted(() => ({
	monitors: [] as unknown[],
	invoke: vi.fn(),
	window: {} as Record<string, unknown>
}));
vi.mock('@tauri-apps/api/window', async (original) => ({
	...(await original<typeof import('@tauri-apps/api/window')>()),
	availableMonitors: vi.fn(async () => fixture.monitors),
	primaryMonitor: vi.fn(async () => fixture.monitors[0]),
	getCurrentWindow: () => fixture.window
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: fixture.invoke }));
vi.mock('./bridge/logging', () => ({ logClient: vi.fn() }));
afterEach(() => vi.unstubAllGlobals());

it('gives same-model displays their own keys and measures windows in points', async () => {
	vi.stubGlobal('navigator', {
		userAgent:
			'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)'
	});
	fixture.monitors = [
		at('Monitor #1', 0, 1500, 2),
		at('Monitor #7', 1500, 2000, 1),
		at('Monitor #7', -2000, 2000, 1)
	];
	fixture.invoke.mockResolvedValue([
		{ gdi: 'Monitor #1@0,0', friendly: 'Built-in', stable: 'A' },
		{ gdi: 'Monitor #7@1500,0', friendly: 'Desk', stable: 'B' },
		{ gdi: 'Monitor #7@-2000,0', friendly: 'Desk', stable: 'C' }
	]);
	const { studioMonitorOptions, overlayDrift, fillOwnMonitor } = await import('./overlay');
	const options = await studioMonitorOptions();
	expect(options.map((o) => o.key).sort()).toEqual(['B', 'C', 'default']);
	expect(options.every((o) => !o.name.includes('@') && o.friendly)).toBe(true);

	// Overlay B sits exactly on its display, but still reports the laptop's scale.
	fixture.window = {
		label: 'overlay-B',
		outerPosition: async () => ({ x: 3000, y: 0 }),
		outerSize: async () => ({ width: 4000, height: 2000 }),
		scaleFactor: async () => 2,
		isVisible: async () => true,
		isMinimized: async () => false
	};
	expect(await overlayDrift('B')).toBeNull();

	// Rearranged, before anything noticed: B keeps its identity, and is never hidden for a stale name.
	const hide = vi.fn(async () => undefined);
	Object.assign(fixture.window, { hide });
	fixture.monitors[1] = at('Monitor #7', 1700, 2000, 1);
	const moved = [
		{ gdi: 'Monitor #1@0,0', friendly: 'Built-in', stable: 'A' },
		{ gdi: 'Monitor #7@1700,0', friendly: 'Desk', stable: 'B' },
		{ gdi: 'Monitor #7@-2000,0', friendly: 'Desk', stable: 'C' }
	];
	await fillOwnMonitor('B'); // the system has not caught up yet
	expect(hide).not.toHaveBeenCalled();
	fixture.invoke.mockResolvedValue(moved);
	expect(await overlayDrift('B')).toContain('x 1500≠1700');
	expect((await studioMonitorOptions()).map((o) => o.key).sort()).toEqual(['B', 'C', 'default']);
	expect(await overlayDrift('C')).toContain('x 1500');
});
