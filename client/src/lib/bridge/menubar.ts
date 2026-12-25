import { invoke } from '@tauri-apps/api/core';
import type { UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import type { MenuBarConfig } from '../core/menuBar';
import { COMMANDS, EVENTS } from './contract';
import { currentWindowLabel } from './studioWindow';

/** True in the panel under the macOS menu bar icon. */
export function isMenuBarWindow(): boolean {
	return currentWindowLabel() === 'menubar';
}

export function loadMenuBarConfig(): Promise<MenuBarConfig> {
	return invoke<MenuBarConfig>(COMMANDS.menubarConfig);
}

/** Save and apply at once; null goes back to the defaults. Resolves to what is now in use. */
export function saveMenuBarConfig(config: MenuBarConfig | null): Promise<MenuBarConfig> {
	return invoke<MenuBarConfig>(COMMANDS.menubarSave, { config });
}

export function openStudioFromMenuBar(): Promise<void> {
	return invoke(COMMANDS.menubarOpenStudio);
}

/** The readings beside the icon that only a window can make (now playing, packages). */
export const menuBarLocalSensors = (): Promise<string[]> => invoke(COMMANDS.menubarLocalSensors);
export const onMenuBarSensors = (run: () => void): Promise<UnlistenFn> =>
	getCurrentWebviewWindow().listen(EVENTS.menubarSensors, run);
export const sendMenuBarReadings = (values: Record<string, number | string>): Promise<void> =>
	invoke(COMMANDS.menubarReadings, { values });
