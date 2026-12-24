import { invoke } from '@tauri-apps/api/core';
import type { GlassPane } from '../core/glass';
import { COMMANDS } from './contract';

/** Shows exactly these panes behind this window's page. False where the system has no glass. */
export const setGlass = (panes: GlassPane[]): Promise<boolean> =>
	invoke<boolean>(COMMANDS.setGlass, { panes });
