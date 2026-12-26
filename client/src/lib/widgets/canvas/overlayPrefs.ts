// Small localStorage-backed overlay rendering preferences, shared across same-origin windows
// (studio writes them in Settings; overlays read them). Currently just taskbar awareness: respect
// the monitor work area (don't draw over the taskbar) vs cover the full monitor. Reactive to writes
// in other windows via the 'storage' event. Pure read/write helpers are unit-tested.

import { useEffect, useState } from 'react';

import { GPU_DEFAULTS, gpuFpsOf, gpuScaleOf } from '../../core/gpuLimits';
import { readJson, writeJson } from '../../../stores/persist';

const KEY = 'widgetsack.overlay.prefs';

// The overlay's window z-order. A new install gets 'desktop' (install.ts); without a stored choice it
// is 'bottom', which every version before 0.0.80 used:
//   'bottom'    — always-on-bottom: widgets sit BELOW application windows (but above the desktop icons;
//                 Show Desktop / Win+D hides them). Frontend-only (setAlwaysOnBottom).
//   'desktop'   — like 'bottom', but Show Desktop / Win+D does NOT hide them: while the desktop is
//                 shown the backend lifts the overlay above the desktop icons (Rainmeter's "On
//                 desktop"), so widgets stay visible AND clickable (desktop_layer.rs; macos.rs on macOS).
//   'top'       — always-on-top: widgets float above every window.
//   'wallpaper' — parented to the desktop's WorkerW so widgets render ON the wallpaper, behind the
//                 icons, surviving Show Desktop. EXPERIMENTAL (a native SetParent; a window level on macOS).
export type OverlayLayer = 'top' | 'bottom' | 'desktop' | 'wallpaper';

export type OverlayPrefs = {
	// true (default): the flow layout fills the monitor WORK AREA (excludes the taskbar);
	// false: it fills the whole monitor (draws over the taskbar).
	respectWorkArea: boolean;
	// Where the overlay sits in the window z-order (see OverlayLayer).
	overlayLayer: OverlayLayer;
	// Hide the widgets on a monitor, and rest them, while an app fills it. Without a choice, see
	// `hidesInFullscreen`.
	hideInFullscreen?: boolean;
	// DEBUG: render overlays as ordinary decorated, interactive, alt-tab-able windows (opaque
	// background, taskbar-present, not topmost, not click-through). Off by default. Makes a crashing
	// or misbehaving overlay visible, clickable (e.g. its "Reload" page), and inspectable — the
	// borderless click-through overlay otherwise hides all of that. Persisted so it survives the
	// reload you use to reproduce a crash.
	debugWindowed: boolean;
	// Developer mode (Settings → Diagnostics): shows node/widget ids in the studio and the devtools
	// items (inspect this window, …) that are noise for everyone else. Off by default.
	developerMode: boolean;
	// The limits every GPU theme keeps to, one of the choices in core/gpuLimits.ts.
	gpuFps: number;
	gpuScale: number;
};

export const OVERLAY_PREF_DEFAULTS: OverlayPrefs = {
	respectWorkArea: true,
	overlayLayer: 'bottom',
	debugWindowed: false,
	developerMode: false,
	gpuFps: GPU_DEFAULTS.fps,
	gpuScale: GPU_DEFAULTS.scale
};

/** Widgets that are on top were put there to be seen over apps, so those stay unless told otherwise. */
export const hidesInFullscreen = (
	prefs: Pick<OverlayPrefs, 'hideInFullscreen' | 'overlayLayer'>
): boolean => prefs.hideInFullscreen ?? prefs.overlayLayer !== 'top';

export function readOverlayPrefs(): OverlayPrefs {
	const raw = readJson(KEY);
	if (!raw) return OVERLAY_PREF_DEFAULTS;
	const stored = raw as Partial<OverlayPrefs>;
	return {
		...OVERLAY_PREF_DEFAULTS,
		...stored,
		gpuFps: gpuFpsOf(stored.gpuFps),
		gpuScale: gpuScaleOf(stored.gpuScale)
	};
}

export function writeOverlayPrefs(p: OverlayPrefs): void {
	writeJson(KEY, p);
}

// Current overlay prefs + a patch setter; re-renders this window when ANY same-origin window writes.
export function useOverlayPrefs(): [OverlayPrefs, (patch: Partial<OverlayPrefs>) => void] {
	const [prefs, setPrefs] = useState<OverlayPrefs>(() => readOverlayPrefs());
	useEffect(() => {
		const onStorage = (e: StorageEvent) => {
			if (e.key === KEY) setPrefs(readOverlayPrefs());
		};
		window.addEventListener('storage', onStorage);
		return () => window.removeEventListener('storage', onStorage);
	}, []);
	const update = (patch: Partial<OverlayPrefs>) => {
		const next = { ...readOverlayPrefs(), ...patch };
		writeOverlayPrefs(next);
		setPrefs(next);
	};
	return [prefs, update];
}
