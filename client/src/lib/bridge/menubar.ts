import { invoke } from '@tauri-apps/api/core';
import { COMMANDS } from './contract';
import { currentWindowLabel } from './studioWindow';

/** Mirrors `Config` in widgetsack/src/menubar.rs. */
export type MenuBarConfig = {
	enabled: boolean;
	items: { sensor: string; label: string }[];
	widgets: MenuBarWidget[];
};
export type MenuBarWidget = {
	type: string;
	height: number;
	config: Record<string, unknown>;
};

/** True in the panel under the macOS menu bar icon. */
export function isMenuBarWindow(): boolean {
	return currentWindowLabel() === 'menubar';
}

export function loadMenuBarConfig(): Promise<MenuBarConfig> {
	return invoke<MenuBarConfig>(COMMANDS.menubarConfig);
}

export function openStudioFromMenuBar(): Promise<void> {
	return invoke(COMMANDS.menubarOpenStudio);
}
