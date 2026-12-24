import { invoke } from '@tauri-apps/api/core';
import type { MenuBarConfig } from '../core/menuBar';
import { COMMANDS } from './contract';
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
