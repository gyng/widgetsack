// The tray's own texts (widgetsack/src/tray_words.rs), by the English that the backend has.
import { invoke } from '@tauri-apps/api/core';
import { COMMANDS } from './bridge/contract';
import { t } from './core/i18n';

const trayWords = () => ({
	'Open studio': t('Open studio'),
	'Arrange windows': t('Arrange windows'),
	'Re-fit overlays to monitors': t('Re-fit overlays to monitors'),
	'Refresh overlays': t('Refresh overlays'),
	'Launch at login': t('Launch at login'),
	'Update available: v{0}': t('Update available: v{0}'),
	'Up to date (v{0})': t('Up to date (v{0})'),
	'Update check failed': t('Update check failed'),
	'Update checks off (Settings → General)': t('Update checks off (Settings → General)'),
	Quit: t('Quit'),
	'keeping the computer awake': t('keeping the computer awake'),
	'click to open studio': t('click to open studio')
});

export const sendTrayWords = (): Promise<void> =>
	invoke(COMMANDS.setTrayWords, { words: trayWords() });
