// The Stream Deck plugin (widgetsack/src/streamdeck.rs).
import { invoke } from '@tauri-apps/api/core';
import { COMMANDS } from './contract';

/** Let the plugin connect, or stop. Resolves to the setting as it is now. */
export const setStreamDeck = (on: boolean): Promise<boolean> =>
	invoke(COMMANDS.setStreamDeck, { on });

/** Hand the plugin to the Stream Deck app, which asks before it installs. */
export const installStreamDeckPlugin = (): Promise<void> =>
	invoke(COMMANDS.installStreamDeckPlugin);
