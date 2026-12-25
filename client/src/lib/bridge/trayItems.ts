import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import type { ActiveTrayItem, TrayRegistry, TrayWidget } from '../core/trayItems';
import { COMMANDS, EVENTS } from './contract';

/** Show the registry's items in the tray menu and pass their clicks on. Returns the way to stop. */
export async function connectTrayItems(registry: TrayRegistry): Promise<() => void> {
	const unlisten = await getCurrentWebviewWindow().listen<string>(EVENTS.trayItem, ({ payload }) =>
		registry.select(payload)
	);
	const stop = registry.connect((items) => {
		invoke(COMMANDS.setTrayItems, { items }).catch((err) =>
			console.warn('set_tray_items failed', err)
		);
	});
	return () => {
		stop();
		unlisten();
	};
}

export const listTrayItems = (): Promise<ActiveTrayItem[]> => invoke(COMMANDS.listTrayItems);
/** Show or hide one, whatever its widget asks for. Returns the new list. */
export const showTrayItem = (
	{ id, icon }: ActiveTrayItem,
	shown: boolean
): Promise<ActiveTrayItem[]> => invoke(COMMANDS.showTrayItem, { id, icon, shown });
export const onTrayChanged = (run: (items: ActiveTrayItem[]) => void): Promise<UnlistenFn> =>
	listen<ActiveTrayItem[]>(EVENTS.trayChanged, ({ payload }) => run(payload));

/** Widgets that are only in the tray. The list itself is in the app's preferences (appUpdate.ts). */
export const setTrayWidgets = (widgets: TrayWidget[]): Promise<void> =>
	invoke(COMMANDS.setTrayWidgets, { widgets });
export const onTrayWidgets = (run: () => void): Promise<UnlistenFn> =>
	getCurrentWebviewWindow().listen(EVENTS.trayWidgets, run);
