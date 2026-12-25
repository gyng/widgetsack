// Outer-ring adapter + store for the background app-update check (widgetsack/src/update.rs). The
// backend keeps the last result and pushes each new one as an `app_update` event; this module
// mirrors that into one external store so the About tab and the nav-rail badge share it. The
// first subscriber starts the watch (idempotent): read the persisted result via `get_app_update`,
// then listen for later checks. Tauri stays at this edge; the shapes + labels are pure
// (core/updateNotice.ts).
import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { createStore, useStore } from '../stores/createStore';
import { readString, writeString } from '../stores/persist';
import {
	appUpdateFromWire,
	DEFAULT_APP_PREFS,
	isProjectUrl,
	type AppPrefs,
	type AppUpdate,
	type AppUpdateWire
} from './core/updateNotice';
import { onMac } from './keyNames';
import { editExitKeys, type EditHotkeyStatus } from './core/editHotkey';
import { COMMANDS, EVENTS } from './bridge/contract';

/** The last known check result (`null` until one completes). */
export const appUpdateStore = createStore<AppUpdate | null>(null);

const ASIDE_KEY = 'widgetsack.studio.updateAside';
/** The version the user skipped. The next one is told again. */
export const updateAsideStore = createStore<string | null>(readString(ASIDE_KEY));
export function putUpdateAside(version: string): void {
	writeString(ASIDE_KEY, version);
	updateAsideStore.set(version);
}

let watchStarted = false;

/** Start mirroring the backend's result into `appUpdateStore` (once per window). Best-effort:
 * outside Tauri both calls reject and the store just stays `null`. */
export function ensureAppUpdateWatch(): void {
	if (watchStarted) return;
	watchStarted = true;
	invoke<AppUpdateWire | null>(COMMANDS.getAppUpdate)
		.then((wire) => {
			// Don't clobber a newer event that raced ahead of the initial read.
			if (appUpdateStore.getSnapshot() === null) appUpdateStore.set(appUpdateFromWire(wire));
		})
		.catch(() => undefined);
	listen<AppUpdateWire>(EVENTS.appUpdate, (ev) => {
		appUpdateStore.set(appUpdateFromWire(ev.payload));
	}).catch(() => undefined);
}

/** Test seam: forget that the watch started (so a fresh test can re-arm it). */
export function resetAppUpdateWatchForTests(): void {
	watchStarted = false;
	appUpdateStore.set(null);
}

/** Subscribe a component to the last known update result, arming the watch on first use. */
export function useAppUpdate(): AppUpdate | null {
	ensureAppUpdateWatch();
	return useStore(appUpdateStore);
}

/** The persisted app prefs (defaults outside Tauri / on failure). */
export async function getAppPrefs(): Promise<AppPrefs> {
	try {
		return (await invoke<AppPrefs>(COMMANDS.getAppPrefs)) ?? DEFAULT_APP_PREFS;
	} catch {
		return DEFAULT_APP_PREFS;
	}
}

/** Turn the background update check on/off (persisted by the backend; enabling runs a check at
 * once, whose result arrives through the `app_update` event). Returns the saved prefs. */
export async function setUpdateCheck(enabled: boolean): Promise<AppPrefs> {
	return (await invoke<AppPrefs>(COMMANDS.setUpdateCheck, { enabled })) ?? DEFAULT_APP_PREFS;
}

/** macOS: Claude Code is used here, and its login can only come from the Keychain, which is not allowed yet. */
export const claudeNeedsKeychain = (): Promise<boolean> => invoke(COMMANDS.claudeNeedsKeychain);
/** macOS: let AI usage read Claude Code's login from the Keychain, or stop. Waits while macOS asks the
 * user, and rejects with the reason when they refuse. */
export async function setClaudeKeychain(enabled: boolean): Promise<boolean> {
	return (await invoke<AppPrefs>(COMMANDS.setClaudeKeychain, { enabled })).claude_keychain;
}

/** The global edit hotkey's status (hotkey.rs), or `null` outside Tauri / on failure. */
export async function getEditHotkey(): Promise<EditHotkeyStatus | null> {
	try {
		return (await invoke<EditHotkeyStatus | null>(COMMANDS.getEditHotkey)) ?? null;
	} catch {
		return null;
	}
}

/** Studio: change the global edit hotkey (`'Off'` for none). Rejects with the backend's reason
 * for an invalid accelerator (nothing changes); a chord another app already owns resolves with
 * `active: false` + `error` (persisted, but no edit hotkey is registered). */
export async function setEditHotkey(hotkey: string): Promise<EditHotkeyStatus> {
	return invoke<EditHotkeyStatus>(COMMANDS.setEditHotkey, { hotkey });
}

/** The keys the overlay's edit badge names as the way out of edit mode. Re-read each time
 * `enabled` turns on (an overlay entering edit mode), so a hotkey changed in the studio shows up
 * the next time; nothing is read while disabled. */
export function useEditExitKeys(enabled = true): string {
	const [status, setStatus] = useState<EditHotkeyStatus | null>(null);
	useEffect(() => {
		if (!enabled) return;
		let alive = true;
		void getEditHotkey().then((s) => {
			if (alive) setStatus(s);
		});
		return () => {
			alive = false;
		};
	}, [enabled]);
	return editExitKeys(status, onMac);
}

/** Open a project release page in the default browser (backend `open_url`, ShellExecuteW). The
 * URL is checked here too so a non-project URL never even reaches the bridge. Resolves whether
 * the open was attempted successfully. */
export async function openReleasePage(url: string): Promise<boolean> {
	if (!isProjectUrl(url)) return false;
	try {
		await invoke(COMMANDS.openUrl, { url });
		return true;
	} catch {
		return false;
	}
}
