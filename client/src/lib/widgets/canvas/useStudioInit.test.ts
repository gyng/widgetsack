import { listen } from '@tauri-apps/api/event';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TelemetryHub } from '../../core/telemetry';
import type { StudioInitDeps } from './useStudioInit';
import { useStudioInit } from './useStudioInit';
import { reconcileOverlays } from '../../overlay';
import { startAllSources } from '../../core/plugin';

let onDisplayChange: (() => void) | null = null;
let driftProbe: unknown = null;
let onStableDisplayTick: (() => Promise<void>) | null = null;
let mainAlive = false;

vi.mock('../../overlay', () => ({
	listThemes: vi.fn(async () => ['mine']),
	logClient: vi.fn(),
	mainWindowExists: vi.fn(async () => mainAlive),
	reconcileOverlays: vi.fn(async () => undefined),
	studioMonitorOptions: vi.fn(async () => []),
	watchDisplayChanges: vi.fn(
		(cb: () => void, probe?: unknown, stableTick?: () => Promise<void>) => {
			onDisplayChange = cb;
			driftProbe = probe;
			onStableDisplayTick = stableTick ?? null;
			return () => undefined;
		}
	)
}));
vi.mock('../../core/plugin', () => ({
	startAllSources: vi.fn(async () => () => undefined)
}));
/** Every Tauri event handler the hook registered, by event name (fire them to simulate an emit). */
const listeners = new Map<string, (e: { payload: unknown }) => void>();
vi.mock('@tauri-apps/api/event', () => ({
	listen: vi.fn(async (name: string, cb: (e: { payload: unknown }) => void) => {
		listeners.set(name, cb);
		return () => undefined;
	})
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined) }));

function makeDeps(overrides: Partial<StudioInitDeps> = {}): StudioInitDeps {
	return {
		hub: {} as unknown as TelemetryHub,
		reloadLayout: vi.fn(() => Promise.resolve()),
		retryLayout: vi.fn(() => Promise.resolve()),
		reloadControls: vi.fn(() => Promise.resolve()),
		applyTheme: vi.fn(() => Promise.resolve()),
		setThemeList: vi.fn(),
		onReady: vi.fn(),
		setMonitorOptions: vi.fn(),
		flushPreviewWrite: vi.fn(() => Promise.resolve()),
		onForeignLayoutChange: vi.fn(),
		...overrides
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	listeners.clear();
	onDisplayChange = null;
	driftProbe = null;
	onStableDisplayTick = null;
	mainAlive = false;
});

it('shows the editor once the layout and the theme list are in', async () => {
	const order: string[] = [];
	const deps = makeDeps({
		reloadLayout: vi.fn(async () => void order.push('layout')),
		setThemeList: vi.fn(() => void order.push('themes')),
		onReady: vi.fn(() => void order.push('ready')),
		setMonitorOptions: vi.fn(() => void order.push('monitors'))
	});
	renderHook(() => useStudioInit(deps));
	await waitFor(() => expect(order).toEqual(['layout', 'themes', 'ready', 'monitors']));
	expect(deps.setThemeList).toHaveBeenCalledWith(['mine']);
});

describe('displays', () => {
	it('a change refreshes the monitor list, and this window is never fitted to a monitor', async () => {
		const deps = makeDeps();
		renderHook(() => useStudioInit(deps));
		await waitFor(() => expect(deps.setMonitorOptions).toHaveBeenCalledTimes(1));
		expect(driftProbe).toBeUndefined();
		onDisplayChange!();
		await waitFor(() => expect(deps.setMonitorOptions).toHaveBeenCalledTimes(2));
	});

	it('Studio reconciles missing overlays on a stable display tick only while main is gone', async () => {
		renderHook(() => useStudioInit(makeDeps()));
		await waitFor(() => expect(onStableDisplayTick).not.toBeNull());
		// main owns reconciliation; a second webview creating the same overlay races it.
		mainAlive = true;
		await onStableDisplayTick!();
		expect(reconcileOverlays).not.toHaveBeenCalled();
		mainAlive = false;
		await onStableDisplayTick!();
		expect(reconcileOverlays).toHaveBeenCalledTimes(1);
	});
});

it("ignores its own save's event, hands any OTHER writer's (or the watcher's) to the session", async () => {
	const fire = (payload: unknown) => listeners.get('layout_changed')!({ payload });
	const deps = makeDeps();
	renderHook(() => useStudioInit(deps));
	await waitFor(() => expect(listeners.has('layout_changed')).toBe(true));
	vi.mocked(deps.reloadLayout).mockClear();
	fire({ writer: 'studio' }); // its own preview write round-tripping
	expect(deps.onForeignLayoutChange).not.toHaveBeenCalled();
	fire({ writer: 'main' }); // an overlay's edit mode saved
	fire(null); // the file watcher: a hand edit
	expect(deps.onForeignLayoutChange).toHaveBeenCalledTimes(2);
	// The studio never auto-reloads here (it used to skip EVERY event because it is always editing).
	expect(deps.reloadLayout).not.toHaveBeenCalled();
});
it('unsubscribes a late listener once and does not continue startup after unmount', async () => {
	let resolve!: (stop: () => void) => void;
	vi.mocked(listen).mockImplementationOnce(
		() =>
			new Promise((r) => {
				resolve = r;
			})
	);
	const deps = makeDeps();
	const { unmount } = renderHook(() => useStudioInit(deps));
	await waitFor(() => expect(resolve).toBeDefined());
	unmount();
	const stop = vi.fn();
	resolve(stop);
	await waitFor(() => expect(stop).toHaveBeenCalledOnce());
	expect(startAllSources).not.toHaveBeenCalled();
});
