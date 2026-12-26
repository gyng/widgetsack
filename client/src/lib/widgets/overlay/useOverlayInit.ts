// What an overlay does once, when its window opens: fit and reveal itself, start the sensors, load the
// layout, and follow everything that can change after that (displays, files, edit mode, Quit).
// NON-IDEMPOTENT: this app has no React.StrictMode, so it runs once. Cleanup releases a disposal scope;
// resources acquired after unmount are released at once.
import { useEffect, useRef } from 'react';
import { listen } from '@tauri-apps/api/event';
import { disposalScope } from '../../core/disposalScope';
import { EVENTS, type LayoutChangedPayload } from '../../bridge/contract';
import { followOverlayEdit } from '../../bridge/editMode';
import { onLayoutSwitched } from '../../bridge/layoutSwitch';
import { onAppQuitting } from '../../bridge/appQuit';
import { startAllSources } from '../../core/plugin';
import { singleFlight } from '../../core/singleFlight';
import type { TelemetryHub } from '../../core/telemetry';
import {
	fillOwnMonitor,
	fillPrimaryMonitor,
	logClient,
	monitorParam,
	onOwnScaleChanged,
	overlayDrift,
	reconcileOverlays,
	setMainWindowVisible,
	watchDisplayChanges
} from '../../overlay';
import { isForeignWriter } from '../canvas/externalChange';
import { retryLoad } from '../canvas/retryLoad';

// Main's stable-tick reconcile runs every Nth display poll (~4 s each): it only catches a monitor
// that woke without a topology change, so a minute's latency is fine and the pass isn't free.
const MAIN_RECONCILE_EVERY_TICKS = 15;
const throttledReconcile = (): (() => Promise<void>) => {
	let ticks = 0;
	return async () => {
		if (++ticks % MAIN_RECONCILE_EVERY_TICKS === 0) await reconcileOverlays();
	};
};

export type OverlayInitDeps = {
	windowLabel: string; // this window's label, to tell its own layout writes from others'
	hub: TelemetryHub;
	updateWorkArea: () => Promise<void>;
	/** Resolves `false` when widgets.json could not be read (the seed state stays). */
	reloadLayout: () => Promise<boolean | void>;
	/** Recovery never replaces local edits made before the first successful read. */
	retryLayout: () => Promise<boolean | void>;
	reloadControls: () => Promise<void>; // load control remaps (startup + controls_changed)
	editMode: () => boolean; // for the layout_changed guard
	syncRects: () => void;
	syncPrimaryOverlays: () => Promise<void>;
	applyTheme: () => Promise<void>;
	setEdit: (v: boolean) => Promise<void>;
	/** Land (don't drop) a preview write the editor may still have pending. */
	flushPreviewWrite: () => Promise<unknown>;
	/** Re-apply this overlay's presentation (decorations / click-through / z-order for the CURRENT
	 * edit + windowed-debug state) — called after every refit, which only fits geometry. */
	reapplyPresentation: () => Promise<void>;
};

export function useOverlayInit(deps: OverlayInitDeps): void {
	// Hold deps in a ref so the mount effect reads the latest callbacks without re-running. Mirrored in
	// a commit effect (before the mount effect below, which only reads d.current from async callbacks).
	const d = useRef(deps);
	useEffect(() => {
		d.current = deps;
	});

	useEffect(() => {
		const scope = disposalScope((err) =>
			logClient('error', 'overlay', `cleanup failed: ${String(err)}`)
		);
		const { hub, windowLabel } = d.current;
		const ownKey = monitorParam();

		(async () => {
			// Re-fit this window to the CURRENT display layout — on the tray "Re-fit overlays" trigger AND
			// automatically when monitors are moved/added/removed at runtime (no per-window scale-change
			// event fires for that, so an overlay otherwise stays anchored to stale coordinates and clips).
			// A secondary re-fits itself; the primary re-fits + reconciles its overlays.
			// Single-flight with a trailing rerun (core/singleFlight.ts): an HDMI switch fires the
			// topology poller, the refit event and (per DPI hop) the scale-change listener within the
			// same second, and each refit is ~8 window IPC round trips — interleaving them races
			// setPosition/setSize against each other. Collapsing the burst still lands the last one.
			const refit = singleFlight(async (): Promise<void> => {
				const role = ownKey ?? 'main';
				const t0 = Date.now();
				logClient('info', 'overlay', 'refit start', { role });
				if (ownKey) {
					await fillOwnMonitor(ownKey);
				} else {
					await fillPrimaryMonitor();
					await d.current.syncPrimaryOverlays();
				}
				// Re-read the work area (taskbar inset) after the move: a window that only MOVED fires
				// no `resize`, which was the sole other trigger, so the flow root stayed rebased on
				// whichever monitor the window sat on at its last resize. Then re-apply presentation:
				// the fit is geometry only, and a DPI hop / topology change can reset decorations or
				// the z-order — but click-through etc. must follow the CURRENT edit/windowed state.
				// The per-widget interactive rects are SCREEN coordinates, so a window that moved (even
				// without resizing, which re-measures nothing) must re-send them too.
				await d.current.updateWorkArea();
				await d.current.reapplyPresentation();
				d.current.syncRects();
				logClient('info', 'overlay', 'refit done', {
					role,
					duration_ms: String(Date.now() - t0)
				});
			});
			const triggerRefit = (): void => {
				refit().catch((err) => logClient('error', 'overlay', `refit failed: ${String(err)}`));
			};

			// A secondary overlay (?monitor=<key>) fits + reveals ITSELF before anything else, through
			// the same single-flight so no later trigger can interleave with it. The spawn side can't:
			// its JS context dies with an empty-primary `main` (renderer reclaim) right after spawning
			// us, which left secondaries permanently invisible. Running first also means the work-area
			// read below sees the window on its real monitor, not where the window-state plugin parked it.
			if (ownKey) await refit();
			scope.add(await listen(EVENTS.refitOverlays, triggerRefit));
			if (scope.disposed) return;
			// Tray Quit: land a debounced preview write before the app exits (the backend waits ≤1 s).
			scope.add(await onAppQuitting(() => d.current.flushPreviewWrite()));
			if (scope.disposed) return;
			// #12: DPI/scale hot-plug — wired ONCE here (not inside the fit functions, where it raced
			// the fit that moves the window across the DPI boundary) and routed through the same
			// single-flight refit, so the poller, the tray trigger and a scale change never run
			// concurrent setPosition/setSize sequences on this window.
			scope.add(await onOwnScaleChanged(triggerRefit));
			scope.add(
				watchDisplayChanges(
					triggerRefit,
					// The drift probe: own window vs its monitor.
					() => overlayDrift(ownKey),
					// A monitor can wake without a topology change after its secondary was destroyed, so
					// main reconciles on stable ticks too.
					ownKey === null ? throttledReconcile() : undefined
				)
			);
			if (scope.disposed) return;

			await d.current.updateWorkArea();
			if (scope.disposed) return;
			scope.add(await startAllSources(hub)); // built-in `system` + any plugin sources
			if (scope.disposed) return;
			const reload = async (): Promise<void> => {
				// Land this overlay's own pending edit first (a no-op when none is pending), so the reload
				// neither drops it nor reads the file before it is written. Not only while editing: a
				// debounced preview can still be pending just after edit mode was left.
				await d.current.flushPreviewWrite();
				await d.current.reloadLayout();
				d.current.syncRects();
				if (!ownKey) await d.current.syncPrimaryOverlays();
			};
			const reloadSoon = () =>
				void reload().catch((err) =>
					logClient('error', 'overlay', `layout reload failed: ${String(err)}`)
				);
			// Another saved layout shows (layout_switch.rs). Edit mode keeps to the monitor's own, and looks
			// again when it ends. Before the first load, so that none is missed.
			scope.add(
				await onLayoutSwitched(() => {
					if (!d.current.editMode()) reloadSoon();
				})
			);
			if (scope.disposed) return;
			// Retry in the background: init must not stall on it.
			if ((await d.current.reloadLayout()) === false)
				void retryLoad(scope, () => d.current.retryLayout()).then(async (loaded) => {
					if (!loaded) return;
					d.current.syncRects();
					if (!ownKey) await d.current.syncPrimaryOverlays();
				});
			if (scope.disposed) return;

			// Control remaps (controls.json): load once, then live-reload on external edits or a save
			// from another window. Always applied (not gated by editMode) — a remap should take effect
			// immediately everywhere.
			await d.current.reloadControls();
			if (scope.disposed) return;
			scope.add(await listen(EVENTS.controlsChanged, () => d.current.reloadControls()));

			// Live-reload changes to widgets.json. In edit mode this skips only the window's own writes
			// (already reflected): reloading for other writers keeps its next preview write from putting a
			// stale tree back over Studio's save. On the primary main window a reload also reconciles
			// overlays + own visibility as monitors gain/lose widgets.
			scope.add(
				await listen<LayoutChangedPayload>(EVENTS.layoutChanged, (e) => {
					if (d.current.editMode() && !isForeignWriter(e.payload?.writer, windowLabel)) return;
					reloadSoon();
				})
			);
			if (scope.disposed) return;
			scope.add(await listen(EVENTS.themesChanged, () => d.current.applyTheme()));
			if (scope.disposed) return;

			// The main window covers the PRIMARY monitor (rendering the `default` key) and opens
			// overlays on every other monitor — through the single-flight refit, so a topology tick
			// landing during init can't run a second fit/reconcile alongside this one.
			if (!ownKey) await refit();
			if (scope.disposed) return;
			// Whole-window click-through is the presentation effect's job (useOverlayWindow); this only
			// seeds the per-widget interactive rects for a passive overlay.
			d.current.syncRects();
			// Diagnostics set this window passive again (set_window_interactive(false)): making it
			// interactive dropped its rects in the backend, so re-send them or its widgets stay dead.
			scope.add(
				await listen<string>(EVENTS.resyncInteractiveRects, (e) => {
					if (e.payload === windowLabel) d.current.syncRects();
				})
			);
			if (scope.disposed) return;
			// Edit mode is app-wide and backend-owned: SET the broadcast state (never flip locally), and
			// adopt the current one now so a window created/reloaded mid-edit joins in the same mode.
			scope.add(
				await followOverlayEdit((edit) => {
					if (!scope.disposed && edit !== d.current.editMode())
						d.current
							.setEdit(edit)
							.catch((err) => logClient('error', 'overlay', `edit mode failed: ${String(err)}`));
				})
			);
		})().catch((err) => {
			// The primary main window is born hidden (config `visible:false`) and only revealed once
			// init reaches `syncPrimaryOverlays`; a secondary is born hidden and reveals itself via
			// fillOwnMonitor. If init throws before the reveal, reveal anyway so a failure can never
			// strand a window permanently invisible (the old always-visible default). This catch is
			// the choke point for EVERY init failure — logClient it so it survives the webview.
			logClient('error', 'overlay', `init failed (${ownKey ?? 'main'}): ${String(err)}`);
			if (scope.disposed) return;
			if (ownKey) void fillOwnMonitor(ownKey);
			else void setMainWindowVisible(true).catch(() => undefined);
		});

		return () => {
			scope.dispose();
			void d.current.flushPreviewWrite();
		};
		// Run once on mount (non-idempotent). The body reads only the stable `d` ref, so the empty dep
		// list is intentional and needs no exhaustive-deps suppression.
	}, []);
}
