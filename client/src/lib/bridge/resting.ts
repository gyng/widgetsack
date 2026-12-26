// Whether this overlay rests because a full-screen app covers it (fullscreen.rs). While it does, nobody
// sees its widgets, so whatever feeds them stops: sensors, sound, GPU effects.
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { createStore } from '../../stores/createStore';
import { COMMANDS, EVENTS } from './contract';

/** Set by the overlay, which knows its preferences and edit mode. */
export const restingStore = createStore(false);

/** Tell `apply` whether a full-screen app covers this window, now and whenever that changes. */
export async function followCovered(
	label: string,
	apply: (covered: boolean) => void
): Promise<UnlistenFn> {
	let heard = false;
	const unlisten = await listen<string[]>(EVENTS.coveredChanged, ({ payload }) => {
		heard = true;
		apply(payload.includes(label));
	});
	const now = await invoke<string[]>(COMMANDS.coveredOverlays).catch(() => null);
	if (!heard && now) apply(now.includes(label));
	return unlisten;
}
