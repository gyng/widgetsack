import { logClient } from './bridge/logging';
import { requestLayoutBackup } from './bridge/layouts';
import { shownLayouts } from './bridge/layoutSwitch';
import { monitorHasWidgets } from './core/layoutTree';
import { withBrowserArgs } from './bridge/application';
// Outer-ring adapter: make app windows monitor-filling overlays, toggle
// whole-window click-through, and (on the primary) spawn one overlay per other
// monitor. Tauri window API stays at this edge.
import {
	availableMonitors,
	currentMonitor,
	getCurrentWindow,
	LogicalPosition,
	LogicalSize,
	primaryMonitor,
	PhysicalPosition,
	PhysicalSize,
	type Monitor
} from '@tauri-apps/api/window';
import { getAllWebviewWindows, WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { invoke } from '@tauri-apps/api/core';
import { emit } from '@tauri-apps/api/event';
import type { Rect } from './core/layout';
import { isMacWebview } from './core/platform';
import { compareMonitorOptions, monitorOptionLabel, tellApart } from './monitorLabel';
import { gdiTag, monitorByKey, monitorDeviceKey, placedName, type StableIds } from './monitorKey';
import { migrateMonitorKeys } from './core/migration';
import { decodeLayoutDocument } from './core/layoutDocument';
import {
	legacyKeyMapping,
	type LegacyKeyMapping,
	type WindowGeometryHint
} from './core/monitorMigration';
import {
	changedMonitorKeys,
	monitorPresence,
	OVERLAY_LABEL_PREFIX,
	planOverlays
} from './core/overlayPlan';
import { readOverlayPrefs, type OverlayLayer } from './widgets/canvas/overlayPrefs';
import type { OverlayPresentation } from './widgets/overlay/overlayPresentation';
import { COMMANDS, EVENTS } from './bridge/contract';
import { singleFlight } from './core/singleFlight';
import { asyncCache } from './core/asyncCache';
import {
	driftTrigger,
	fitWindowVerified,
	overlayDriftMismatch,
	type PhysicalBox
} from './core/windowFit';

// One queue per overlay webview: refits, layer changes and debug presentation share the same order.
let presentationQueue = Promise.resolve();

function enqueuePresentation(apply: () => Promise<void>): Promise<void> {
	const next = presentationQueue.then(apply);
	presentationQueue = next.catch(() => undefined);
	return next;
}

/** Apply the overlay z-order layer to THIS window: 'top' = always-on-top, 'bottom' (default) =
 *  always-on-bottom (below app windows), 'desktop' = always-on-bottom plus the Rust Show Desktop
 *  watcher (`set_overlay_desktop`), 'wallpaper' = parented to the desktop WorkerW (on the
 *  wallpaper, behind icons) via the Rust `set_overlay_wallpaper` command. Each overlay window
 *  self-applies — the wallpaper invoke targets the CALLING window, so it must run in that window.
 *  Best-effort: failures are logged, never thrown (a missing WorkerW falls back to 'bottom'). */
export function applyOverlayLayer(layer: OverlayLayer): Promise<void> {
	return enqueuePresentation(() => applyOverlayLayerNow(layer));
}

async function applyOverlayLayerNow(layer: OverlayLayer): Promise<void> {
	const win = getCurrentWindow();
	let detail = '';
	let ok = true;
	try {
		// Only the 'desktop' layer keeps this window in the backend's Show Desktop set.
		if (layer !== 'desktop') {
			await invoke(COMMANDS.setOverlayDesktop, { enabled: false }).catch(() => undefined);
		}
		if (layer === 'wallpaper') {
			await win.setAlwaysOnTop(false);
			await win.setAlwaysOnBottom(false);
			// The Rust command returns a human-readable status (e.g. "parented to WorkerW 0x…") so the
			// studio can show whether the wallpaper attach actually succeeded.
			try {
				detail = await invoke<string>(COMMANDS.setOverlayWallpaper, { enabled: true });
			} catch (err) {
				// No wallpaper host found (or the re-parent failed): don't leave the window neither
				// topmost nor bottom — fall back to the plain 'bottom' layer, reported as a failure so
				// Settings shows the wallpaper attach didn't take.
				await win.setAlwaysOnBottom(true);
				ok = false;
				detail = `wallpaper attach failed (${String(err)}); fell back to below windows`;
				console.warn('applyOverlayLayer: wallpaper attach failed, using bottom', err);
			}
		} else {
			// Un-parent from any WorkerW first, then set the normal z-order. Idempotent when the
			// window was never parented (Rust SetParent to the desktop is a no-op there).
			await invoke(COMMANDS.setOverlayWallpaper, { enabled: false }).catch(() => undefined);
			if (layer === 'bottom') {
				await win.setAlwaysOnTop(false);
				await win.setAlwaysOnBottom(true);
				detail = 'below windows (always-on-bottom)';
			} else if (layer === 'desktop') {
				// Always-on-bottom keeps it under apps; the backend lifts it above the desktop icons
				// only while Show Desktop is active. Without the watcher it's still a working 'bottom'.
				await win.setAlwaysOnTop(false);
				await win.setAlwaysOnBottom(true);
				try {
					detail = await invoke<string>(COMMANDS.setOverlayDesktop, { enabled: true });
				} catch (err) {
					ok = false;
					detail = `Show Desktop watcher failed (${String(err)}); below windows only`;
				}
			} else {
				await win.setAlwaysOnBottom(false);
				await win.setAlwaysOnTop(true);
				detail = 'always on top';
			}
		}
	} catch (err) {
		ok = false;
		detail = String(err);
		console.warn('applyOverlayLayer failed', layer, err);
	}
	// Surface the result: log to this window's console + broadcast so the studio Settings can show it
	// (cross-window verification — "is the wallpaper/below mode actually applied on the overlay?").
	console.info(`[overlay] layer '${layer}' on ${win.label}: ${ok ? 'OK' : 'FAILED'} — ${detail}`);
	emit(EVENTS.overlayLayerStatus, { layer, ok, detail, label: win.label }).catch(() => undefined);
}

/** Set THIS overlay window's focusability (Rust `set_overlay_focusable`): `false` = WS_EX_NOACTIVATE
 *  so clicking a widget doesn't steal activation from the foreground app; `true` with `activate`
 *  also brings the window forward so a pressed text entry receives the keyboard. The policy itself
 *  is canvas/overlayPresentation.ts `overlayFocusPolicy`. Best-effort: failures are logged. */
export async function setOverlayFocusable(focusable: boolean, activate: boolean): Promise<void> {
	try {
		await invoke(COMMANDS.setOverlayFocusable, { focusable, activate });
	} catch (err) {
		console.warn('set_overlay_focusable failed', err);
	}
}

// The stable per-monitor layout key (monitorDeviceKey) and its reverse lookup (monitorByKey) live
// in monitorKey.ts — a pure seam, unit-tested without a window.
export { monitorDeviceKey };

/** Saved-layout monitor presence: `populated` = keys holding at least one widget (so an overlay
 * there would render something), `unknown` = keys whose record is in the file but failed to parse
 * (hand edit, downgrade — usually a disconnected monitor's). Keys: 'default' (primary) or the device
 * key, matching studioMonitorOptions. An unknown key only freezes ITS OWN window; every parseable
 * monitor is still reconciled. When `legacyMapping` is given (reconcile path), legacy numeric index
 * keys from pre-device-key saves are migrated to device keys and ONLY those keys are rewritten,
 * through save_layout's per-monitor merge (raw keys renamed in place — the value JSON is not
 * round-tripped through the parser — and a concurrent save to another monitor isn't lost). A
 * genuinely empty/missing layout (no `widgets.json` yet) yields empty sets. A `load_layout` invoke
 * failure or a JSON/parse error yields `null` — that's "we couldn't tell", NOT "the layout is
 * empty", and callers must NOT treat it as license to close every overlay (a transient IPC hiccup
 * would otherwise tear down a perfectly working desktop). */
async function monitorKeyPresence(
	legacyMapping?: LegacyKeyMapping
): Promise<{ populated: Set<string>; unknown: Set<string> } | null> {
	// Assigned once load_layout resolves — so the catch can tell "file read but UNPARSEABLE" (worth
	// backing up before anything saves over it) from "couldn't read it at all" (nothing to copy).
	let raw: string | null = null;
	try {
		raw = await invoke<string | null>(COMMANDS.loadLayout);
		const decoded = decodeLayoutDocument(raw);
		if (decoded.kind === 'missing') return { populated: new Set(), unknown: new Set() };
		if (decoded.kind === 'corrupt') throw new Error(decoded.reason);
		if (decoded.droppedMonitors.length) {
			requestLayoutBackup();
			logClient(
				'warn',
				'overlay',
				`unreadable monitor record(s) in widgets.json kept as-is: ${decoded.droppedMonitors.join(', ')}`
			);
		}
		const obj = decoded.raw;
		let layout = decoded.layout;
		let rawMonitors = obj.monitors as Record<string, unknown>;
		// No key migration over a damaged document: a dropped legacy record could compete with a
		// parsed one for the same stable key, and nothing should be rewritten before it's repaired.
		if (legacyMapping && !decoded.droppedMonitors.length) {
			const migrated = migrateMonitorKeys(rawMonitors, legacyMapping.keys, legacyMapping.evidence);
			if (migrated) {
				const touchedMonitors = changedMonitorKeys(rawMonitors, migrated);
				rawMonitors = migrated;
				layout = {
					...layout,
					monitors:
						migrateMonitorKeys(layout.monitors, legacyMapping.keys, legacyMapping.evidence) ??
						layout.monitors
				};
				await invoke(COMMANDS.saveLayout, {
					contents: JSON.stringify({ ...obj, monitors: migrated }, null, 2),
					touchedMonitors
				});
				// Persist it: a layout that lands on the wrong monitor after an upgrade is a question
				// the log file must be able to answer ("which key became which, from which enumeration").
				logClient(
					'info',
					'overlay',
					'migrated legacy monitor keys → stable identity keys: ' +
						Object.entries(legacyMapping.keys)
							.map(([a, b]) => `${a}→${b}`)
							.join(', ')
				);
			}
		}
		const presence = monitorPresence(Object.keys(rawMonitors), layout.monitors);
		// A saved layout may show where the monitor's own is empty (never written: see layoutSwitch.ts).
		for (const [key, shown] of Object.entries(await shownLayouts())) {
			if (!monitorHasWidgets(shown)) continue;
			presence.populated.add(key);
			presence.unknown.delete(key);
		}
		return presence;
	} catch (err) {
		logClient('error', 'overlay', `monitorKeyPresence: load_layout failed: ${String(err)}`);
		if (raw !== null) requestLayoutBackup();
		return null;
	}
}

/** Overlay startup fade-in: ease this window's content up from transparent the first time it's
 *  revealed — called right after `win.show()` in the reveal paths so the fade begins exactly when the
 *  window appears (not at React mount, which is far earlier). The content is visible by default, so a
 *  window that never reveals (a plain-browser preview) is never stuck hidden; re-adding the class won't
 *  re-run a finished animation, and a fresh webview (main re-created / secondary spawned) fades again
 *  because the class starts absent. No-op without a DOM (tests). */
function fadeInOverlayContent(): void {
	try {
		document.documentElement.classList.add('ov-fade-in');
	} catch {
		/* no document (non-DOM test env) */
	}
}

/** Show or hide the primary MAIN window. Used to drop the primary overlay when its layout
 * (`default`) is empty — an empty transparent overlay still occupies the monitor. */
export async function setMainWindowVisible(visible: boolean): Promise<void> {
	try {
		const win = getCurrentWindow();
		if (visible) {
			await win.show();
			fadeInOverlayContent();
			// show() raises the window to the top of its z-order, so re-assert the chosen layer AFTER
			// it — otherwise 'bottom'/'wallpaper' don't stick on startup (the overlay sits on top until
			// some other window gets activated). Tauri's always-on-bottom is a one-shot HWND_BOTTOM.
			await applyOverlayLayer(readOverlayPrefs().overlayLayer);
		} else if (await mainHasWork()) {
			await win.hide();
		} else {
			// DESTROY, don't hide: a hidden WebView2 window keeps its full renderer process (~150 MB)
			// resident — hiding reclaims nothing. Tearing the window down frees the renderer. This runs
			// in `main`'s own webview, so it self-destructs (exactly like the studio's win.destroy()).
			// `main` is re-created on demand when the primary regains a widget: by the studio on close
			// (reconcileOverlays + recreateMain) and by Rust's watch_layout respawn for external edits.
			// While `main` is gone the reconcile driver moves off it; secondaries keep their own renderers.
			// Tell keepalive WHY: if no secondary is populated either, zero windows is the steady state
			// and it must not boot a renderer every 30 s hoping something changed.
			// An unreadable record elsewhere might hold widgets: assume it does (keepalive keeps trying).
			const presence = await monitorKeyPresence();
			const populatedElsewhere = presence
				? [...presence.populated, ...presence.unknown].some((k) => k !== 'default')
				: true;
			await invoke(COMMANDS.mainReclaimed, { populatedElsewhere }).catch(() => undefined);
			await win.destroy();
		}
	} catch (err) {
		logClient('error', 'overlay', `setMainWindowVisible(${visible}) failed: ${String(err)}`);
	}
}

/** Whether `main` is needed with an empty monitor: for the tray's widgets, or the Mac menu bar. */
async function mainHasWork(): Promise<boolean> {
	return invoke<boolean>(COMMANDS.mainHasWork).catch(() => false);
}

/** Whether the primary `main` window currently exists (any webview may ask). */
export async function mainWindowExists(): Promise<boolean> {
	try {
		return (await getAllWebviewWindows()).some((w) => w.label === 'main');
	} catch {
		return false;
	}
}

/** Re-create the primary MAIN window after `setMainWindowVisible(false)` tore it down to reclaim its
 * renderer. No-op when `main` already exists or the primary monitor's layout (`default`) is still
 * empty. Mirrors the static `main` config in tauri.conf.json; born hidden, it reveals itself once its
 * The overlay's init runs `syncPrimaryOverlays` (or re-destroys if the primary is empty again). Callable from
 * any surviving window — the studio calls it on close; Rust respawns `main` for external edits. */
export async function recreateMain(): Promise<void> {
	try {
		const all = await getAllWebviewWindows();
		if (all.some((w) => w.label === 'main')) return; // already present
		const work = await mainHasWork();
		let presence = await monitorKeyPresence();
		if (presence === null && !work) {
			// Transient read failure. This may be the ONLY recreate attempt (studio-close calls once;
			// keepalive won't fire while secondaries keep windows alive), so retry once before giving
			// up — a genuinely broken layout still bails below, with watch_layout covering later edits.
			await new Promise((r) => setTimeout(r, 2000));
			presence = await monitorKeyPresence();
		}
		if (presence === null && !work) {
			logClient(
				'warn',
				'overlay',
				'recreateMain: layout unreadable after retry; leaving main down'
			);
			return;
		}
		// Primary still empty (or its own record is unreadable) — leave it gone. Damage to OTHER
		// monitors' records doesn't block the primary.
		if (!work && !presence?.populated.has('default')) return;
		const layer = readOverlayPrefs().overlayLayer;
		// Same WebView2 args as every other window (shared user-data folder; see mcp.rs browser_args).
		const options = await withBrowserArgs({
			url: '/',
			title: WINDOW_TITLE,
			transparent: true,
			decorations: false,
			shadow: false,
			alwaysOnTop: layer === 'top',
			// Seed the bottom flag for non-top layers (matches the static config) so a 'bottom'/'wallpaper'
			// window doesn't flash on top before its own reveal re-asserts the full layer.
			alwaysOnBottom: layer !== 'top',
			skipTaskbar: true,
			focus: false,
			// macOS swallows the click that lands on an inactive window. Overlays are always inactive,
			// so without this their widgets would never receive one.
			acceptFirstMouse: true,
			visible: false,
			dragDropEnabled: false
		});
		const w = new WebviewWindow('main', options);
		w.once('tauri://error', (err) =>
			logClient('error', 'overlay', `recreateMain window 'main' error: ${String(err)}`)
		);
	} catch (err) {
		logClient('error', 'overlay', `recreateMain failed: ${String(err)}`);
	}
}

/** This window's monitor key: the `?monitor=<i>` param on secondary overlays, or
 * null on the primary (main) window. */
export function monitorParam(): string | null {
	return new URLSearchParams(window.location.search).get('monitor');
}

/** The work area (monitor minus taskbar) for this window's monitor, in LOCAL logical px
 * (canvas coords), or null if unavailable. Insets the taskbar so the flow root avoids it
 * (Phase 5b). Backend returns physical px; we rebase to the monitor origin + descale. */
export async function monitorWorkArea(): Promise<Rect | null> {
	try {
		const wa = await invoke<{ x: number; y: number; w: number; h: number }>(
			COMMANDS.currentWorkArea
		);
		const monitor = await currentMonitor();
		if (!monitor) return null;
		const s = monitor.scaleFactor;
		return {
			x: (wa.x - monitor.position.x) / s,
			y: (wa.y - monitor.position.y) / s,
			w: wa.w / s,
			h: wa.h / s
		};
	} catch (err) {
		console.warn('current_work_area failed; using full monitor', err);
		return null;
	}
}

// macOS scales a window's or monitor's physical geometry by the display it is on, so those numbers don't
// compare between displays of different scales. Points are shared by all of them.
const WINDOW_TITLE = 'widgetsack';
const inPoints = (): boolean => isMacWebview(navigator.userAgent);

type MeasuredWindow = {
	outerPosition: () => Promise<{ x: number; y: number }>;
	outerSize: () => Promise<{ width: number; height: number }>;
	scaleFactor: () => Promise<number>;
};

function scaledBox(
	{ x, y }: { x: number; y: number },
	{ width, height }: { width: number; height: number },
	scale: number
): PhysicalBox {
	return { x: x / scale, y: y / scale, w: width / scale, h: height / scale };
}

/** Where a monitor is, in the unit windows are placed in. */
const monitorBox = (m: Monitor): PhysicalBox =>
	scaledBox(m.position, m.size, inPoints() ? m.scaleFactor : 1);

/** Where a window is, in the same unit. */
async function windowBox(win: MeasuredWindow): Promise<PhysicalBox> {
	const [pos, size, scale] = await Promise.all([
		win.outerPosition(),
		win.outerSize(),
		inPoints() ? win.scaleFactor() : 1
	]);
	return scaledBox(pos, size, scale);
}

/** The connected monitors, each with a name of its own. */
async function connectedMonitors(): Promise<Monitor[]> {
	const monitors = await availableMonitors();
	return inPoints() ? monitors.map((m) => ({ ...m, name: placedName(m) })) : monitors;
}

/** The window-side half of a monitor fit (core/windowFit.ts holds the pure retry policy): a
 * `Window`-like target (the current window or a `WebviewWindow` handle) is positioned + sized onto
 * `m` in PHYSICAL px, its outer geometry is read back, and the fit is re-applied while it differs.
 * On Windows a fit is not the last word — a DPI hop between monitors (WM_DPICHANGED inside our own
 * SetWindowPos, answered by tao with the OS-suggested rect) or a display-topology change can leave
 * the window a few px off, which shows up as widgets clipped at a monitor edge. Any retry or final
 * mismatch is logged with the observed rect so a stubborn case is diagnosable from the log file. */
async function fitWindowToMonitor(
	win: {
		setPosition: (p: PhysicalPosition | LogicalPosition) => Promise<void>;
		setSize: (s: PhysicalSize | LogicalSize) => Promise<void>;
	} & MeasuredWindow,
	m: Monitor,
	what: string
): Promise<void> {
	const target = monitorBox(m);
	// 'wallpaper' layer: the window is a CHILD of the desktop's WorkerW while parented, and tao's
	// setPosition is then parent-relative (the WorkerW spans the virtual screen, whose origin is
	// negative on a topology with monitors above the primary) while the read-back is in screen
	// coordinates — every pass would re-apply the same wrong rect. Un-parent for the fit and let the
	// caller's presentation pass re-parent afterwards. No-op (cheap short-circuit in Rust) otherwise.
	const prefs = readOverlayPrefs();
	const reparent = prefs.overlayLayer === 'wallpaper' && !prefs.debugWindowed;
	if (reparent) {
		await invoke(COMMANDS.setOverlayWallpaper, { enabled: false }).catch(() => undefined);
	}
	const result = await fitWindowVerified(
		{
			setPosition: (x, y) =>
				win.setPosition(inPoints() ? new LogicalPosition(x, y) : new PhysicalPosition(x, y)),
			setSize: (w, h) => win.setSize(inPoints() ? new LogicalSize(w, h) : new PhysicalSize(w, h)),
			readBack: () => windowBox(win)
		},
		target,
		{ sleep: (ms) => new Promise((r) => setTimeout(r, ms)) }
	);
	if (reparent) {
		await invoke(COMMANDS.setOverlayWallpaper, { enabled: true }).catch(() => undefined);
	}
	if (result.mismatch !== null) {
		logClient(
			result.ok ? 'info' : 'warn',
			'overlay',
			`${what}: fit to ${m.name ?? '?'} ${target.w}x${target.h}@${target.x},${target.y} ` +
				(result.ok
					? `converged after ${result.attempts} passes (was ${result.mismatch})`
					: `still off after ${result.attempts} passes (${result.mismatch})`)
		);
	}
}

/** Size and position the main window to exactly cover the PRIMARY monitor. The main window
 * renders the `default` layout key, and the studio maps `default` → primary, so the launcher
 * must sit on the primary (not wherever it happened to open) or `default` would render on the
 * wrong display. Falls back to the current monitor if the primary can't be resolved.
 *
 * Fit only: the window's presentation (decorations, click-through, z-order — which depend on edit
 * mode and the windowed-debug pref) is owned by useOverlayWindow's presentation effect and re-applied by the
 * refit driver (useStudioInit) after every fit; forcing it here turned an edit-mode overlay
 * click-through and a windowed-debug window borderless on every topology tick. The one exception
 * is borderless/shadow-less in normal mode, re-asserted right after the resize because setSize can
 * revive the thin accent border on Windows (tauri-apps/discussions/9469). Scale-change re-fits are
 * wired once by useStudioInit through the same single-flight refit — not here. */
export async function fillPrimaryMonitor(): Promise<void> {
	const monitor = (await primaryMonitor()) ?? (await currentMonitor());
	if (!monitor) return;
	const win = getCurrentWindow();
	await fitWindowToMonitor(win, monitor, 'fillPrimaryMonitor');
	if (!readOverlayPrefs().debugWindowed) {
		try {
			await win.setDecorations(false);
			await win.setShadow(false);
		} catch (err) {
			console.warn('setDecorations/setShadow failed', err);
		}
	}
}

// First reveal of THIS secondary overlay webview: click-through + z-order are applied once here,
// before the window is ever visible (useOverlayWindow's presentation effect applies them too, but it races the
// reveal). Later fits leave presentation to that effect / the refit driver.
let ownRevealed = false;

/** Secondary overlay (?monitor=<key>) self-fit + reveal: position/size THIS window onto the monitor
 * whose stable key is `key`, then show. Runs in the overlay's OWN webview so it can't be orphaned by
 * its creator (an empty-primary `main` destroys itself right after spawning secondaries). When no
 * connected monitor matches `key` (HDMI switched away) the window is HIDDEN — Windows would otherwise
 * relocate the off-screen window onto another monitor, or leave it invisible on dead coordinates —
 * and the next reconcile pass closes it; a monitor that returns re-fits and re-shows it via the
 * topology poller. Fit only (see fillPrimaryMonitor for why presentation isn't forced here).
 * Best-effort: failures are logged, never thrown. */
export async function fillOwnMonitor(key: string): Promise<void> {
	try {
		const { monitors, ids } = await displayIdsCache.snapshot(identifiedMonitors);
		const m = monitorByKey(monitors, key, ids.stable);
		const win = getCurrentWindow();
		if (!m) {
			logClient('warn', 'overlay', `fillOwnMonitor(${key}): no connected monitor matches; hiding`);
			await win.hide().catch(() => undefined);
			return;
		}
		if (await win.isMinimized()) await win.unminimize();
		await fitWindowToMonitor(win, m, `fillOwnMonitor(${key})`);
		const prefs = readOverlayPrefs();
		if (!prefs.debugWindowed) {
			// No border/title bar (the window-state plugin can restore a stale decorations:true).
			await win.setDecorations(false);
			await win.setShadow(false);
		}
		if (!ownRevealed) {
			// Click-through BEFORE the window is ever visible (a passive secondary starts
			// click-through; edit mode can't be on at first reveal), then show and seed the z-order.
			if (!prefs.debugWindowed) await win.setIgnoreCursorEvents(true);
			await win.show();
			ownRevealed = true;
			fadeInOverlayContent();
			// show() raises the window; re-assert the chosen z-order layer AFTER it (see
			// setMainWindowVisible). Safe to apply the full layer here, incl. the wallpaper SetParent,
			// which must run from this overlay's own webview anyway.
			await applyOverlayLayer(prefs.overlayLayer);
		} else if (!(await win.isVisible().catch(() => true))) {
			await win.show(); // hidden while its monitor was away — it's back
		}
	} catch (err) {
		logClient('error', 'overlay', `fillOwnMonitor(${key}) failed: ${String(err)}`);
	}
}

/** Subscribe to THIS window's DPI/scale-factor changes (Tauri stays at this edge). Returns the
 * unlisten fn; the caller (useStudioInit) wires it once per webview. */
export async function onOwnScaleChanged(cb: () => void): Promise<() => void> {
	try {
		return await getCurrentWindow().onScaleChanged(cb);
	} catch (err) {
		console.warn('onScaleChanged registration failed', err);
		return () => undefined;
	}
}

/** How THIS overlay differs from its monitor (`key` = its device key, null = primary): a geometry
 * mismatch, 'hidden', 'minimized', or null when it fits / can't be judged. The topology poller feeds
 * this to `driftTrigger` so a displaced or hidden overlay is restored within a tick. */
export async function overlayDrift(key: string | null): Promise<string | null> {
	try {
		if (readOverlayPrefs().debugWindowed) return null;
		let m: Monitor | null;
		if (key) {
			const { monitors, ids } = await displayIdsCache.snapshot(identifiedMonitors);
			m = monitorByKey(monitors, key, ids.stable);
		} else {
			m = (await primaryMonitor()) ?? (await currentMonitor());
		}
		if (!m) return null;
		const win = getCurrentWindow();
		const [box, visible, minimized] = await Promise.all([
			windowBox(win),
			win.isVisible(),
			win.isMinimized()
		]);
		return overlayDriftMismatch(monitorBox(m), box, visible, minimized);
	} catch {
		return null;
	}
}

/** Poll interval for the display-topology watcher. Relaxed — display changes are rare and a few
 * seconds of lag before overlays re-fit is fine (the tray "Re-fit overlays" gives an instant trigger). */
const DISPLAY_POLL_MS = 4000;

/** Watch for DISPLAY TOPOLOGY changes (monitors added / removed / moved / resized) and call `onChange`.
 * Windows fires no per-window JS event for this (only DPI scale-change is exposed via onScaleChanged),
 * so poll `availableMonitors()` on a relaxed cadence + on window focus and fire when the set of monitor
 * geometries differs from the last seen. `onStableTick` lets Studio reconcile missing overlays even
 * when monitor wake leaves the topology unchanged. Returns a cleanup fn. Without
 * this, overlays go stale on a topology change — e.g. dragging a monitor in Windows display settings
 * leaves an overlay anchored to the old coordinates (clipped/misaligned) until the app restarts. */
export function watchDisplayChanges(
	onChange: () => void,
	probe?: () => Promise<string | null>,
	onStableTick?: () => Promise<void>
): () => void {
	const sig = (mons: Awaited<ReturnType<typeof availableMonitors>>): string =>
		mons
			.map(
				(m) =>
					`${m.name ?? ''}:${m.position.x},${m.position.y}:${m.size.width}x${m.size.height}@${
						m.scaleFactor
					}`
			)
			.sort()
			.join('|');
	let last: string | null = null;
	let lastDrift: string | null = null;
	let alive = true;
	// One tick in flight at a time: every call below is a main-thread round trip, and setInterval
	// keeps firing during a main-thread stall (exactly during display changes), so unguarded ticks
	// would pile up across every window and each hold an async-runtime thread on a blocked getter.
	let ticking = false;
	const tick = async (): Promise<void> => {
		if (!alive || ticking) return;
		ticking = true;
		try {
			const s = `${lateIdentities}|${sig(await availableMonitors())}`;
			if (!alive) return;
			if (last === null) {
				// Seeding tick: record the topology AND the drift baseline without firing. The primary
				// installs this watcher before its own initial fit (still the 300x400 boot window), so
				// firing here would start a second refit racing init — and reveal `main` early.
				last = s;
				// A secondary that is still hidden may have missed its first fit: let the next tick see it.
				if (probe) {
					const seen = await probe();
					const secondary = getCurrentWindow().label.startsWith(OVERLAY_LABEL_PREFIX);
					lastDrift = secondary && seen === 'hidden' ? null : seen;
				}
				return;
			}
			if (s !== last) {
				// Persist the before/after topology (the log file outlives the webview): a hang or a
				// mis-fit during an HDMI switch was otherwise invisible in the postmortem.
				logClient('info', 'overlay', 'display topology changed', { previous: last, current: s });
				last = s;
				displayIdsCache.invalidate(); // GDI names may have been re-numbered with it
				onChange();
				return;
			}
			// Same topology — but is THIS window still where it belongs? The OS can re-place an overlay
			// after our fit (a DPI-hop suggested rect that assumes a frame we hide, "remember window
			// locations" on reconnect); nothing else would ever correct that. One refit per distinct
			// mismatch (core/windowFit driftTrigger), so a placement the OS refuses can't loop.
			if (probe) {
				const currentDrift = await probe();
				if (!alive) return;
				const drift = driftTrigger(lastDrift, currentDrift);
				lastDrift = drift.next;
				if (drift.fire) {
					logClient('info', 'overlay', 'overlay drifted off its monitor; refitting', {
						drift: drift.next ?? 'unknown'
					});
					onChange();
				}
			}
			// Studio has no overlay of its own to probe. A monitor can wake without a topology
			// change after its secondary was destroyed; periodically reconcile missing siblings.
			if (alive && onStableTick) await onStableTick();
		} catch {
			/* transient enumeration failure — retry next tick */
		} finally {
			ticking = false;
		}
	};
	void tick(); // seed `last` (and the drift baseline) without firing
	const timer = window.setInterval(() => void tick(), DISPLAY_POLL_MS);
	const onFocus = (): void => void tick();
	window.addEventListener('focus', onFocus);
	return () => {
		alive = false;
		window.clearInterval(timer);
		window.removeEventListener('focus', onFocus);
	};
}

/** Whole-window click-through: true = clicks pass through (passive overlay). */
export async function setClickThrough(enabled: boolean): Promise<void> {
	await getCurrentWindow().setIgnoreCursorEvents(enabled);
}

/** Apply a computed {@link OverlayPresentation} to THIS overlay window: decorations, taskbar presence,
 *  z-order, and whole-window click-through. The z-order half (incl. the experimental wallpaper SetParent
 *  and the studio status broadcast) is delegated to {@link applyOverlayLayer} on the normal path; the
 *  windowed-debug path instead detaches any wallpaper parent and drops topmost/bottom so the overlay is
 *  an ordinary movable window. The opaque-background half is the caller's (a CSS concern). Best-effort —
 *  failures are logged, never thrown. The studio never calls this (it's a normal editor window). */
export function applyOverlayPresentation(
	p: OverlayPresentation,
	layer: OverlayLayer
): Promise<void> {
	return enqueuePresentation(() => applyOverlayPresentationNow(p, layer));
}

async function applyOverlayPresentationNow(
	p: OverlayPresentation,
	layer: OverlayLayer
): Promise<void> {
	const win = getCurrentWindow();
	try {
		if (p.opaque) {
			// Windowed-debug: a normal decorated, interactive, alt-tab-able window. Un-parent from any
			// WorkerW and clear topmost/bottom so it behaves like an ordinary window you can move/close.
			await invoke(COMMANDS.setOverlayWallpaper, { enabled: false }).catch(() => undefined);
			await invoke(COMMANDS.setOverlayDesktop, { enabled: false }).catch(() => undefined);
			await win.setAlwaysOnTop(false);
			await win.setAlwaysOnBottom(false);
		} else {
			// Normal overlay: defer the z-order (incl. wallpaper) + status broadcast to applyOverlayLayer.
			await applyOverlayLayerNow(layer);
		}
		await win.setDecorations(p.decorations);
		await win.setShadow(false);
		await win.setSkipTaskbar(!p.taskbar);
		await win.setIgnoreCursorEvents(p.clickThrough);
	} catch (err) {
		console.warn('applyOverlayPresentation failed', err);
	}
}

/** Backend "panic button": make every window interactive again and bring it forward (drops
 *  click-through, un-minimizes, focuses). Survives a dead webview because it runs entirely in Rust —
 *  the studio's manual counterpart to the Ctrl+Alt+Shift+E rescue hotkey. */
export async function rescueWindows(): Promise<void> {
	try {
		await invoke(COMMANDS.rescueWindows);
	} catch (err) {
		console.warn('rescue_windows failed', err);
	}
}

/** Open this window's webview devtools/inspector (CSS development). Backed by a Rust command
 * since the JS API doesn't expose it; relies on the `devtools` Cargo feature. */
export async function openDevtools(): Promise<void> {
	try {
		await invoke(COMMANDS.openDevtools);
	} catch (err) {
		console.warn('open_devtools failed', err);
	}
}

/** Copy text to the clipboard. Tries the async Clipboard API first, then falls back to a hidden
 * textarea + execCommand('copy') for webviews where the async API is unavailable/denied. Returns
 * whether the copy succeeded. */
export async function copyToClipboard(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		try {
			const ta = document.createElement('textarea');
			ta.value = text;
			ta.style.position = 'fixed';
			ta.style.opacity = '0';
			document.body.appendChild(ta);
			ta.focus();
			ta.select();
			const ok = document.execCommand('copy');
			document.body.removeChild(ta);
			return ok;
		} catch {
			return false;
		}
	}
}

/** Monitor options for the studio's monitor switcher: each maps to the same per-monitor
 * key the overlays use (the primary monitor → `default`, others → their index). Lets the
 * studio edit any monitor's layout from one window (5s multi-monitor). */
export async function studioMonitorOptions(): Promise<
	{
		key: string;
		label: string;
		name: string;
		friendly?: string;
		w: number;
		h: number;
		desk: Rect;
		at: { x: number; y: number };
	}[]
> {
	const [{ monitors: all, ids }, primary] = await displayIdsCache.snapshot(() =>
		Promise.all([identifiedMonitors(), primaryMonitor()])
	);
	const options = all.map((m, i) => {
		const isPrimary =
			!!primary && m.position.x === primary.position.x && m.position.y === primary.position.y;
		// Logical dimensions (physical / DPI scale) so the studio preview matches the overlay's
		// logical coordinate space; the zoom-to-fit then maps that onto the editor stage.
		const w = Math.round(m.size.width / m.scaleFactor);
		const h = Math.round(m.size.height / m.scaleFactor);
		// Identify by the OS device name (e.g. "\\.\DISPLAY3" → "DISPLAY3") + the monitor's
		// virtual-desktop position, NOT the arbitrary enumeration index — so the label names the
		// PHYSICAL monitor the layout drives (the DISPLAYn number usually matches Windows' own). The
		// Win32 backend supplies the friendly/EDID model name keyed on the same tag; it's appended to
		// the label when known (blank on non-Windows / virtual panels → the tag stands alone).
		const tag = gdiTag(m.name);
		const name = tag.replace(/@-?\d+,-?\d+$/, '') || `Monitor ${i + 1}`;
		// Case-insensitive merge: GDI device names are uppercase on both sides today, but normalizing the
		// lookup key guards against the friendly name silently vanishing if either source ever differs.
		const friendly = ids.friendly.get(tag.toUpperCase()) ?? '';
		return {
			// The KEY is the monitor's stable identity (monitorKey.ts) — NOT the DISPLAYn tag the label
			// shows, which Windows re-numbers across re-enumerations, and not the enumeration index.
			key: isPrimary ? 'default' : monitorDeviceKey(m.name, i, ids.stable),
			label: monitorOptionLabel({
				device: name,
				friendly,
				isPrimary,
				w,
				h
			}),
			x: m.position.x,
			y: m.position.y,
			name,
			friendly,
			w,
			h,
			at: { x: m.position.x, y: m.position.y },
			// macOS places displays in points; Windows in physical pixels, whatever their scale.
			desk: inPoints()
				? { x: m.position.x / m.scaleFactor, y: m.position.y / m.scaleFactor, w, h }
				: { x: m.position.x, y: m.position.y, w: m.size.width, h: m.size.height }
		};
	});
	// Primary first, then natural device order — the raw enumeration order is arbitrary and can
	// differ between sessions, which made the dropdown shuffle.
	return tellApart(options)
		.sort(compareMonitorOptions)
		.map(({ x: _x, y: _y, ...option }) => option);
}

/** Per-display identity from the Win32 backend (`list_display_names`), keyed by the stripped GDI device
 * tag (DISPLAYn) so it joins onto Tauri's `Monitor.name`: `friendly` = the EDID model name (labels;
 * upper-cased tag key), `stable` = the durable identity key layouts are keyed on (monitorKey.ts; blank
 * entries dropped so "unknown" falls back to the tag). Both empty on non-Windows / a plain browser /
 * tests, or if the command is unavailable — every caller then falls back to the GDI tag alone. */
async function displayIds(): Promise<{ friendly: Map<string, string>; stable: StableIds }> {
	// Cached: stable ids are, by definition, stable while the topology is — and this runs on every
	// poller tick (drift probe), every fit and every reconcile. Invalidated by the topology poller on
	// a change and by a TTL as a safety net. Every caller is in the same webview.
	return displayIdsCache.get();
}

const displayIdsCache = asyncCache(
	fetchDisplayIds,
	Date.now,
	// Two displays of one model can trade places on macOS without any name changing.
	inPoints() ? 10_000 : 60_000
);

async function fetchDisplayIds(): Promise<{ friendly: Map<string, string>; stable: StableIds }> {
	const friendly = new Map<string, string>();
	const stable = new Map<string, string>();
	try {
		const list =
			(await invoke<{ gdi: string; friendly: string; stable?: string }[]>(
				COMMANDS.listDisplayNames
			)) ?? [];
		for (const d of list) {
			const tag = gdiTag(d.gdi);
			friendly.set(tag.toUpperCase(), (d.friendly ?? '').trim());
			const id = (d.stable ?? '').trim();
			if (tag && id) stable.set(tag, id);
		}
	} catch {
		/* no backend — tags only */
	}
	return { friendly, stable };
}

const IDENTIFY_ATTEMPTS = 8;
const IDENTIFY_DELAY_MS = 250;
/** Displays that never got an identity, so later reads don't wait for one again. */
const unidentifiable = new Set<string>();
/** Goes up when one of those is identified after all, which the display watcher treats as a change. */
let lateIdentities = 0;

/** The connected monitors with their identities. On macOS a name says where its display is, so names
 * kept from before a rearrangement match nothing: then both are read again, for a moment. A display
 * that still has no identity is left out, or a layout could be filed under a place, not a display.
 * The primary (always at 0,0) needs none. */
async function identifiedMonitors() {
	let [monitors, ids] = await Promise.all([connectedMonitors(), displayIds()]);
	if (!inPoints()) return { monitors, ids, complete: true };
	const identified = (m: Monitor): boolean =>
		(m.position.x === 0 && m.position.y === 0) || ids.stable.has(gdiTag(m.name));
	const settled = (): boolean =>
		monitors.every((m) => identified(m) || unidentifiable.has(gdiTag(m.name)));
	for (let attempt = 0; attempt < IDENTIFY_ATTEMPTS && !settled(); attempt++) {
		if (attempt > 0) await new Promise((r) => setTimeout(r, IDENTIFY_DELAY_MS));
		[monitors, ids] = await Promise.all([connectedMonitors(), fetchDisplayIds()]);
	}
	const known = monitors.filter(identified);
	for (const m of monitors) {
		const tag = gdiTag(m.name);
		if (known.includes(m)) lateIdentities += Number(unidentifiable.delete(tag));
		else if (!unidentifiable.has(tag)) {
			unidentifiable.add(tag);
			logClient('warn', 'overlay', `display ${tag} has no identity; leaving it out`);
		}
	}
	return { monitors: known, ids, complete: known.length === monitors.length };
}

/** Last saved physical size per app window (backend `window_state_hints`), the tie-breaker the
 * layout-key migration uses when Windows has re-numbered displays. Empty on any failure. */
async function windowStateHints(): Promise<WindowGeometryHint[]> {
	try {
		return (await invoke<WindowGeometryHint[]>(COMMANDS.windowStateHints)) ?? [];
	} catch {
		return [];
	}
}

/** The last account of which monitor an old layout went to. */
let lastMappingLine = '';

/** Primary window only: reconcile per-monitor overlays against the saved layout. A NON-primary
 * monitor gets a click-through overlay (carrying its stable device key as `?monitor=<key>`) only
 * if its layout has widgets; an overlay whose monitor became empty is closed. Legacy layouts keyed
 * by enumeration index are migrated to device keys on the way through (one-time file rewrite).
 * Idempotent — safe to re-run on every layout change. The primary monitor is the main window
 * itself (handled separately).
 *
 * Can be invoked concurrently (overlay init, `layout_changed` events, and the topology watcher can
 * all fire close together); each pass snapshots the existing windows via `getAllWebviewWindows()`
 * up front, so two overlapping passes could otherwise both try to create the same overlay label
 * (the loser errors). Wrapped in {@link singleFlight} below so overlapping calls collapse into the
 * in-flight pass plus at most one trailing rerun that picks up whatever changed meanwhile. */
async function reconcileOverlaysOnce(): Promise<void> {
	const [{ monitors, ids, complete }, primary, existing, hints] = await displayIdsCache.snapshot(
		() =>
			Promise.all([
				identifiedMonitors(),
				primaryMonitor(),
				getAllWebviewWindows(),
				windowStateHints()
			])
	);
	const isPrimaryMon = (m: Monitor): boolean =>
		!!primary && m.position.x === primary.position.x && m.position.y === primary.position.y;
	// Legacy key → stable identity key (core/monitorMigration.ts): the old enumeration index AND the
	// GDI tag (Windows re-numbers DISPLAYn, so a tag-keyed layout is legacy too), by today's names —
	// except where a saved overlay window's size pins a legacy key to one specific monitor, which
	// survives the names having been re-numbered since the layout was saved.
	const legacyMapping = legacyKeyMapping(
		monitors.map((m, i) => ({
			index: i,
			key: monitorDeviceKey(m.name, i, ids.stable),
			tag: gdiTag(m.name),
			primary: isPrimaryMon(m),
			w: m.size.width,
			h: m.size.height,
			x: m.position.x,
			y: m.position.y
		})),
		hints
	);
	if (Object.keys(legacyMapping.keys).length > 0) {
		// Which evidence decided each legacy key is worth a line: a wrong guess here is what puts a
		// layout on the wrong monitor after an upgrade.
		// This runs again and again, so say it once.
		const line = `legacy key mapping (hints: ${
			hints
				.filter((h) => h.label.startsWith(OVERLAY_LABEL_PREFIX))
				.map((h) => `${h.label} ${h.width}x${h.height}@${h.x ?? '?'},${h.y ?? '?'}`)
				.join(', ') || 'none'
		}) → ${Object.entries(legacyMapping.keys)
			.map(([a, b]) => `${a}→${b}${legacyMapping.evidence.has(a) ? ' (by window geometry)' : ''}`)
			.join(', ')}`;
		if (line !== lastMappingLine) logClient('info', 'overlay', line);
		lastMappingLine = line;
	}
	const presence = await monitorKeyPresence(legacyMapping);
	if (presence === null) {
		// Couldn't read the layout this pass — skip it entirely rather than treat "no data" as
		// "empty layout" (which would close every working overlay on a transient IPC failure).
		logClient('warn', 'overlay', 'reconcileOverlays: monitorKeyPresence failed; skipping pass');
		return;
	}
	const byLabel = new Map(existing.map((w) => [w.label, w]));
	// The chosen z-order layer seeds each new overlay's initial flag; the secondary then self-applies
	// the full layer (incl. wallpaper, which must be invoked from its OWN webview) by itself.
	const layer = readOverlayPrefs().overlayLayer;

	// One `overlay-<key>` per connected, non-primary, populated monitor — and nothing else
	// (core/overlayPlan.ts). The set difference also closes: legacy-labelled windows after the key
	// migration, an overlay whose monitor was switched away (Windows would relocate it onto another
	// screen), and the overlay of a monitor that just BECAME the primary (`main` covers it now).
	const plan = planOverlays({
		monitors: monitors.map((m, i) => ({
			key: monitorDeviceKey(m.name, i, ids.stable),
			primary: isPrimaryMon(m)
		})),
		populated: presence.populated,
		unknown: presence.unknown,
		existingLabels: existing.map((w) => w.label)
	});
	const keys = new Set(monitors.map((m, i) => monitorDeviceKey(m.name, i, ids.stable)));
	for (const label of plan.close) {
		// It may belong to a display that is connected but not identified yet.
		if (!complete && !keys.has(label.slice(OVERLAY_LABEL_PREFIX.length))) continue;
		const w = byLabel.get(label);
		if (w) await destroyOverlayWindow(w);
	}
	// A live overlay was created successfully, possibly by another webview that won the race: its
	// earlier failures must not keep counting, or a later display switch could find it given up.
	for (const label of byLabel.keys()) if (!plan.close.includes(label)) createRetries.delete(label);
	for (const key of plan.create) {
		const label = OVERLAY_LABEL_PREFIX + key;
		if (createRetries.get(label) !== undefined && createRetries.get(label)! >= CREATE_RETRY_MAX) {
			continue; // gave up on this label this session (logged below)
		}
		// Same WebView2 args as every other window (shared user-data folder; see mcp.rs browser_args).
		const options = await withBrowserArgs({
			url: `/?monitor=${encodeURIComponent(key)}`,
			title: WINDOW_TITLE,
			transparent: true,
			decorations: false,
			// No window shadow: on Windows an undecorated window otherwise keeps a thin
			// accent-coloured border line (tauri-apps/discussions/9469).
			shadow: false,
			alwaysOnTop: layer === 'top',
			skipTaskbar: true,
			focus: false,
			// macOS otherwise spends the first click on an inactive window on activating it.
			acceptFirstMouse: true,
			visible: false,
			// Let HTML5 drag-and-drop work in edit mode (palette → canvas, Outline reparent); the app
			// uses no OS file-drop, so Tauri's native handler is safe to disable here too.
			dragDropEnabled: false
		});
		const w = new WebviewWindow(label, options);
		// The overlay fits + reveals ITSELF (fillOwnMonitor in its own init) — there is
		// deliberately no creator-side fit here: it lived in the CREATING window's JS context (dying
		// with an empty-primary `main`), raced the overlay's own fit with a second setPosition/setSize
		// sequence, and leaked a label-keyed scale listener per respawn.
		w.once('tauri://created', () => createRetries.delete(label));
		w.once('tauri://error', (err) => {
			const n = (createRetries.get(label) ?? 0) + 1;
			createRetries.set(label, n);
			logClient(
				n >= CREATE_RETRY_MAX ? 'error' : 'warn',
				'overlay',
				`overlay window error (${label}, attempt ${n}/${CREATE_RETRY_MAX}): ${String(err)}`
			);
			// Most often "a window with this label already exists": the previous instance's destroy
			// had not completed when this pass snapshotted the windows. Re-run the (single-flight)
			// reconcile shortly; the retry budget stops a genuinely broken label from looping.
			if (n < CREATE_RETRY_MAX) {
				setTimeout(() => void reconcileOverlays(), CREATE_RETRY_DELAY_MS);
			}
		});
	}
}

/** Per-label create failures this session (reset on a successful create) — see the error handler. */
const createRetries = new Map<string, number>();
const CREATE_RETRY_MAX = 3;
const CREATE_RETRY_DELAY_MS = 400;

/** Destroy an overlay window and wait (briefly) until its label is gone, so a pass that closes and
 * re-creates the same label — remove the last widget on a monitor, then re-add one within the same
 * second — doesn't see the dying window as "already open" (or trip "label already exists" on
 * create). `destroy` rather than `close`: overlays have no close-request listeners, and `close()`
 * resolves when the REQUEST is dispatched, not when the window is gone. */
async function destroyOverlayWindow(w: WebviewWindow): Promise<void> {
	try {
		await w.destroy();
	} catch (err) {
		console.warn('destroy overlay failed', w.label, err);
		return;
	}
	for (let i = 0; i < 10; i++) {
		const all = await getAllWebviewWindows();
		if (!all.some((x) => x.label === w.label)) return;
		await new Promise((r) => setTimeout(r, 50));
	}
	logClient('warn', 'overlay', `destroy ${w.label}: still listed after 500ms`);
}

/** Primary window only: reconcile per-monitor overlays against the saved layout — see
 * {@link reconcileOverlaysOnce} for what a pass does. Single-flight with a trailing rerun
 * (core/singleFlight.ts): concurrent callers (overlay init, `layout_changed`, the topology
 * watcher) collapse into the in-flight pass plus at most one rerun afterwards, so two passes
 * never race to create the same overlay window. */
export const reconcileOverlays = singleFlight(reconcileOverlaysOnce);

/**
 * Tell the backend which of this window's widgets should catch clicks in passive mode,
 * as physical screen rects. Each item carries its SOLVED logical rect (flow widgets are
 * not at their unit.rect). When the WHOLE window is already interactive — edit mode or
 * windowed-debug mode — send null (no per-widget cursor watching is needed); an empty list says that
 * nothing takes clicks. The primary
 * `main` overlay is treated like every secondary one.
 */
// Latest syncInteractiveRects call: a passive call still awaiting the window's scale/position
// must not land after a newer call (e.g. the whole-window `[]`) and resurrect stale rects.
let interactiveRectsSeq = 0;
export async function syncInteractiveRects(
	items: { rect: Rect; interactive?: boolean }[],
	wholeWindowInteractive: boolean
): Promise<void> {
	const seq = ++interactiveRectsSeq;
	const win = getCurrentWindow();
	const label = win.label;
	if (wholeWindowInteractive) {
		await invoke(COMMANDS.setInteractiveRects, { label, rects: null });
		return;
	}
	const [scale, pos] = await Promise.all([win.scaleFactor(), win.outerPosition()]);
	if (seq !== interactiveRectsSeq) return; // superseded while reading the window geometry
	const rects = items
		.filter((i) => i.interactive)
		.map((i) => ({
			x: pos.x + i.rect.x * scale,
			y: pos.y + i.rect.y * scale,
			w: i.rect.w * scale,
			h: i.rect.h * scale
		}));
	await invoke(COMMANDS.setInteractiveRects, { label, rects });
}

// Compatibility exports for existing consumers; capability adapters live in bridge/.
export { logClient } from './bridge/logging';
export {
	requestLayoutBackup,
	loadLayoutRaw,
	listLayouts,
	readLayout,
	saveLayoutAs,
	exportLayout,
	deleteLayout
} from './bridge/layouts';
export { loadControls, saveControls } from './bridge/controls';
export { listWindows, snapWindow, pointerProbe } from './bridge/foreignWindows';
export {
	listThemes,
	loadThemeCss,
	resolveThemeCss,
	saveThemeCss,
	deleteThemeCss
} from './bridge/themes';
export { listWallpapers, wallpaperAssetUrl, openWallpapersDir } from './bridge/wallpapers';
export { listSacks, readSack, writeSack } from './bridge/sacks';
export {
	type AppUpdate,
	checkAppUpdate,
	type AutostartResult,
	isAutostartEnabled,
	setAutostart
} from './bridge/application';
export { ensureFont } from './bridge/fonts';

export {
	isStudioWindow,
	onStudioCloseRequested,
	minimizeWindow,
	toggleMaximizeWindow,
	closeWindow
} from './bridge/studioWindow';
