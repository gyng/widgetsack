import { onMac } from '../../keyNames';

// The pages of Settings, listed under it in the left column. Ids are stable: Studio opens them by id.
export type SettingsTab = 'general' | 'gpu' | 'menubar' | 'controls' | 'help' | 'about';

export const SETTINGS_PAGES: { id: SettingsTab; label: string }[] = [
	{ id: 'general', label: 'General' },
	{ id: 'gpu', label: 'GPU effects' },
	// The menu bar of a Mac; elsewhere the tray, which holds less.
	{ id: 'menubar', label: onMac ? 'Menu bar' : 'Tray' },
	{ id: 'controls', label: 'Shortcuts' },
	{ id: 'help', label: 'Help' },
	{ id: 'about', label: 'About' }
];

export const settingsTitle = (tab: SettingsTab): string =>
	SETTINGS_PAGES.find((page) => page.id === tab)!.label;
