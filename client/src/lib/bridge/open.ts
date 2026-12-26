// Opens a web page, an app, a folder or a file with the system.
import { invoke } from '@tauri-apps/api/core';
import { COMMANDS } from './contract';

/** `link`: web pages only, for an address the user did not type. */
export const openTarget = (target: string, link: boolean): Promise<void> =>
	invoke(COMMANDS.openTarget, { target, link });
