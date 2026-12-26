// From a widget on the desktop to where it is set up in Studio.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { COMMANDS, EVENTS } from './contract';

/** The page of a plugin, or the properties of a widget. */
export type SetupTarget = { plugin: string } | { monitor: string; widget: string };

/** Open Studio, or bring it to the front, at what is to be set up. */
export function openSetup(target: SetupTarget): void {
	invoke(COMMANDS.openSetup, { target: JSON.stringify(target) }).catch((err) =>
		console.warn('opening the settings failed', err)
	);
}

/** In Studio: `show` what was asked for, now and later. Returns the cleanup. */
export function onSetup(show: (target: SetupTarget) => void): () => void {
	let gone = false;
	// Taken, not sent along: a Studio that is only opening isn't listening yet.
	const take = async () => {
		if (gone) return;
		const target = await invoke<string | null>(COMMANDS.takeSetup);
		if (target && !gone) show(JSON.parse(target) as SetupTarget);
	};
	const failed = (err: unknown) => console.warn('reading what to set up failed', err);
	const listening = listen(EVENTS.setup, () => void take().catch(failed));
	listening.then(take).catch(failed);
	return () => {
		gone = true;
		listening.then((stop) => stop()).catch(() => undefined);
	};
}
