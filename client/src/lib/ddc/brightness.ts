// The brightness of a monitor (widgetsack/src/brightness.rs), 0-100. `target` is a monitor's identity; ''
// is the primary one.
import { invoke } from '@tauri-apps/api/core';
import { COMMANDS } from '../bridge/contract';

/** Null when the monitor doesn't say. */
export const monitorBrightness = (target: string): Promise<number | null> =>
	invoke<number>(COMMANDS.monitorBrightness, { target }).catch(() => null);

export const setMonitorBrightness = (target: string, percent: number): Promise<void> =>
	invoke(COMMANDS.setMonitorBrightness, { target, percent });
