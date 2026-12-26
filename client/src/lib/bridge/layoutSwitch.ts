// The saved layouts that show in place of monitors' own (widgetsack/src/layout_switch.rs), for overlays;
// and the rules for them, for Studio. Studio and edit mode never read a layout through here.
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { LayoutRule } from '../core/layoutRules';
import type { MonitorLayout } from '../core/layoutTree';
import { unpackLayout } from '../core/savedLayout';
import { COMMANDS, EVENTS } from './contract';
import { readLayout } from './layouts';

/** Monitor key → the name of the saved layout there. */
export type ShownNames = Record<string, string>;

export const shownNames = async (): Promise<ShownNames> =>
	(await invoke<ShownNames | null>(COMMANDS.shownLayouts).catch(() => null)) ?? {};

export const onLayoutSwitched = (run: (shown: ShownNames) => void): Promise<UnlistenFn> =>
	listen<ShownNames>(EVENTS.layoutSwitched, ({ payload }) => run(payload));

const read = async (name: string): Promise<MonitorLayout | null> => {
	const raw = await readLayout(name);
	return raw ? unpackLayout(raw) : null;
};

/** The saved layout that is on `monitor` now. Null: its own, also when the saved one can't be read. */
export async function shownLayout(monitor: string): Promise<MonitorLayout | null> {
	const name = (await shownNames())[monitor];
	return name === undefined ? null : read(name);
}

/** All of them, by monitor. */
export async function shownLayouts(): Promise<Record<string, MonitorLayout>> {
	const entries = await Promise.all(
		Object.entries(await shownNames()).map(async ([key, name]) => [key, await read(name)] as const)
	);
	return Object.fromEntries(entries.filter((entry) => entry[1])) as Record<string, MonitorLayout>;
}

export const layoutRules = (): Promise<LayoutRule[]> => invoke<LayoutRule[]>(COMMANDS.layoutRules);

/** Resolves to the shortcuts that another app already has. */
export const setLayoutRules = (rules: LayoutRule[]): Promise<string[]> =>
	invoke<string[]>(COMMANDS.setLayoutRules, { rules });
