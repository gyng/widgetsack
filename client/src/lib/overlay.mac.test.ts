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
	const { studioMonitorOptions, overlayDrift } = await import('./overlay');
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

	// Rearranged, and the system takes a moment to catch up: B keeps its identity throughout.
	const stale = await fixture.invoke();
	fixture.monitors[1] = at('Monitor #7', 1700, 2000, 1);
	const moved = [stale[0], { ...stale[1], gdi: 'Monitor #7@1700,0' }, stale[2]];
	fixture.invoke.mockResolvedValue(moved);
	fixture.invoke.mockResolvedValueOnce(stale).mockResolvedValueOnce(stale);
	const keys = async () => (await studioMonitorOptions()).map((o) => o.key).sort();
	expect(await keys()).toEqual(['B', 'C', 'default']);
	expect(await overlayDrift('B')).toContain('x 1500≠1700');
	expect(await overlayDrift('C')).toContain('x 1500');

	// A display that never gets an identity is left out, and waited for only once.
	fixture.monitors.push(at('Monitor #9', 5000, 1000, 1));
	expect(await keys()).toEqual(['B', 'C', 'default']);
	fixture.invoke.mockClear();
	expect(await keys()).toEqual(['B', 'C', 'default']);
	expect(fixture.invoke.mock.calls.length).toBeLessThan(3);
});

it('fits a secondary that is still hidden after its first moment', async () => {
	vi.useFakeTimers();
	vi.stubGlobal('window', globalThis);
	vi.stubGlobal('addEventListener', vi.fn());
	vi.stubGlobal('removeEventListener', vi.fn());
	const { watchDisplayChanges } = await import('./overlay');
	const refit = vi.fn();
	const stop = watchDisplayChanges(refit, async () => 'hidden');
	await vi.advanceTimersByTimeAsync(100);
	expect(refit).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(20_000);
	expect(refit).toHaveBeenCalledOnce();
	stop();
	vi.useRealTimers();
});
