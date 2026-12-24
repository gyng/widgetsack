import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import type { TrayRegistry } from '../core/trayItems';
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
