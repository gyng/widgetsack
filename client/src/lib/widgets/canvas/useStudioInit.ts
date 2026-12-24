// What Studio does once, when its window opens: start the sensors, load the layout and the lists it
// edits from, and follow what changes them. An overlay's version is overlay/useOverlayInit.ts.
// NON-IDEMPOTENT: this app has no React.StrictMode, so it runs once. Cleanup releases a disposal scope;
// resources acquired after unmount are released at once.
import { useEffect, useRef } from 'react';
import { listen } from '@tauri-apps/api/event';
import { disposalScope } from '../../core/disposalScope';
import { EVENTS, type LayoutChangedPayload } from '../../bridge/contract';
import { onAppQuitting } from '../../bridge/appQuit';
import { startAllSources } from '../../core/plugin';
import { singleFlight } from '../../core/singleFlight';
import type { TelemetryHub } from '../../core/telemetry';
import {
	listThemes,
	logClient,
	mainWindowExists,
	reconcileOverlays,
	studioMonitorOptions,
	watchDisplayChanges
} from '../../overlay';
import type { MonitorOption } from './types';
import { isForeignWriter } from './externalChange';
import { retryLoad } from './retryLoad';

export type StudioInitDeps = {
	hub: TelemetryHub;
	/** Resolves `false` when widgets.json could not be read (the editor keeps its seed state). */
	reloadLayout: () => Promise<boolean | void>;
	/** Recovery never replaces local edits made before the first successful read. */
	retryLayout: () => Promise<boolean | void>;
	reloadControls: () => Promise<void>; // load control remaps (startup + controls_changed)
	applyTheme: () => Promise<void>;
	setThemeList: (t: string[]) => void;
	/** The layout and themes are in: show the editor. */
	onReady: () => void;
	setMonitorOptions: (o: MonitorOption[]) => void;
	/** Land (don't drop) a pending preview write so the last edit survives a close. */
	flushPreviewWrite: () => Promise<unknown>;
	/** widgets.json changed under the editor by ANOTHER writer (an overlay's edit mode, a hand edit, a
	 * sync tool). The session decides: reload silently, or offer Reload/Keep (see externalChange.ts). */
	onForeignLayoutChange: () => void;
};

export function useStudioInit(deps: StudioInitDeps): void {
	// Hold deps in a ref so the mount effect reads the latest callbacks without re-running. Mirrored in
	// a commit effect (before the mount effect below, which only reads d.current from async callbacks).
	const d = useRef(deps);
	useEffect(() => {
		d.current = deps;
	});

	useEffect(() => {
		const fail = (what: string) => (err: unknown) =>
			logClient('error', 'studio', `${what} failed: ${String(err)}`);
		const scope = disposalScope(fail('cleanup'));

		(async () => {
			// The monitor list follows the displays. Single-flight: the poller and the refit event can
			// both fire within the same second.
			const refresh = singleFlight(async (): Promise<void> => {
				d.current.setMonitorOptions(await studioMonitorOptions());
			});
			const triggerRefresh = (): void => {
				refresh().catch(fail('monitor list'));
			};
			scope.add(await listen(EVENTS.refitOverlays, triggerRefresh));
			if (scope.disposed) return;
			// Tray Quit: land a debounced preview write before the app exits (the backend waits ≤1 s).
			scope.add(await onAppQuitting(() => d.current.flushPreviewWrite()));
			if (scope.disposed) return;
			scope.add(
				// No drift probe: this is a normal window the user places. Studio stands in for main's
				// reconcile only while main is gone (two webviews creating the same overlay race, and the
				// loser burns that overlay's create-retry budget).
				watchDisplayChanges(triggerRefresh, undefined, async () => {
					if (!(await mainWindowExists())) await reconcileOverlays();
				})
			);

			scope.add(await startAllSources(d.current.hub)); // built-in `system` + any plugin sources
			if (scope.disposed) return;
			// Retry in the background: init must not stall on it.
			if ((await d.current.reloadLayout()) === false)
				void retryLoad(scope, () => d.current.retryLayout());
			if (scope.disposed) return;

			// Control remaps (controls.json): load once, then live-reload on external edits.
			await d.current.reloadControls();
			if (scope.disposed) return;
			scope.add(await listen(EVENTS.controlsChanged, () => d.current.reloadControls()));

			// Its own preview/save round-trips are already in the editor, so only another WRITER counts
			// (a hand edit comes from the watcher, with no payload).
			scope.add(
				await listen<LayoutChangedPayload>(EVENTS.layoutChanged, (e) => {
					if (isForeignWriter(e.payload?.writer, 'studio')) d.current.onForeignLayoutChange();
				})
			);
			if (scope.disposed) return;

			// Themes: list them + live-reload the active theme when the folder changes.
			const themes = await listThemes();
			if (scope.disposed) return;
			d.current.setThemeList(themes);
			scope.add(
				await listen(EVENTS.themesChanged, () => {
					d.current.applyTheme();
					listThemes().then((t) => d.current.setThemeList(t));
				})
			);
			if (scope.disposed) return;

			d.current.onReady();
			const options = await studioMonitorOptions();
			if (!scope.disposed) d.current.setMonitorOptions(options);
		})().catch(fail('init'));

		return () => {
			scope.dispose();
			void d.current.flushPreviewWrite();
		};
		// Run once on mount (non-idempotent). The body reads only the stable `d` ref, so the empty dep
		// list is intentional and needs no exhaustive-deps suppression.
	}, []);
}
