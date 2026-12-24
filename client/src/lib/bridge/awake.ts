import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { AwakeStatus } from '../core/awake';
import { COMMANDS, EVENTS } from './contract';

export const keepAwakeStatus = (): Promise<AwakeStatus> =>
	invoke<AwakeStatus>(COMMANDS.keepAwakeStatus);

/** `minutes` 0: until turned off. Rejects when the system refuses. */
export const setKeepAwake = (on: boolean, minutes: number, screen: boolean): Promise<AwakeStatus> =>
	invoke<AwakeStatus>(COMMANDS.setKeepAwake, { on, minutes, screen });

export const onAwakeChanged = (run: (status: AwakeStatus) => void): Promise<UnlistenFn> =>
	listen<AwakeStatus>(EVENTS.awakeChanged, ({ payload }) => run(payload));
