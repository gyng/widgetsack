// The apps on this computer and their icons (widgetsack/src/apps.rs), for the App Launcher.
import { invoke } from '@tauri-apps/api/core';
import type { InstalledApp } from '../core/launcher';
import { COMMANDS } from './contract';

export const installedApps = (): Promise<InstalledApp[]> =>
	invoke<InstalledApp[]>(COMMANDS.installedApps);

/** A picture as a data URL. Null: it has none, or can't be looked up. */
export const appIcon = (target: string): Promise<string | null> =>
	invoke<string | null>(COMMANDS.appIcon, { target }).catch(() => null);
