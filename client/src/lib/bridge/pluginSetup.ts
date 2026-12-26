// From a widget on the desktop to the page of a plugin in Studio.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { COMMANDS, EVENTS } from './contract';

/** Open Studio, or bring it to the front, at the page of a plugin. */
export function openPluginSetup(plugin: string): void {
	invoke(COMMANDS.openPluginSetup, { plugin }).catch((err) =>
		console.warn('opening the plugin settings failed', err)
	);
}

/** In Studio: `show` the plugin asked for, now and later. Returns the cleanup. */
export function onPluginSetup(show: (plugin: string) => void): () => void {
	let gone = false;
	// Taken, not sent along: a Studio that is only opening isn't listening yet.
	const take = async () => {
		if (gone) return;
		const plugin = await invoke<string | null>(COMMANDS.takePluginSetup);
		if (plugin && !gone) show(plugin);
	};
	const failed = (err: unknown) => console.warn('reading the plugin to set up failed', err);
	const listening = listen(EVENTS.pluginSetup, () => void take().catch(failed));
	listening.then(take).catch(failed);
	return () => {
		gone = true;
		listening.then((stop) => stop()).catch(() => undefined);
	};
}
