// The desktop picture behind this window's screen, for GPU effects that tint, blur or refract it. The
// backend (desktop_picture.rs) draws it as the desktop shows it and serves it over its own scheme: an
// opaque URL, never a path. One backend subscription per window serves every callback, and ends with
// the last one.
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { COMMANDS, EVENTS } from './contract';

/** The top left corner of a screen, in the physical pixels Tauri gives. */
export type ScreenAt = { x: number; y: number };

/** The URL of the picture on the screen `at`, or else on this window's, in the screen's shape and at most `maxWidth` pixels wide (the backend
 * clamps it); `null` when there is no usable still picture. Load it with
 * `<img crossOrigin="anonymous">`. It differs whenever the picture does; load it promptly and ask
 * again rather than keeping it, since the backend holds only the last few. Never rejects. */
export async function desktopPicture(maxWidth: number, at?: ScreenAt): Promise<string | null> {
	try {
		return (
			(await invoke<string | null>(COMMANDS.desktopPicture, {
				maxWidth,
				at: at ? [at.x, at.y] : null
			})) ?? null
		);
	} catch {
		return null;
	}
}

const callbacks = new Map<symbol, () => void>();
let unlisten: UnlistenFn | null = null;
let settled: Promise<void> = Promise.resolve();

/** Bring the subscription in line with `callbacks`. One at a time, so that a quick off and on can't
 * reach the backend in the wrong order. */
function sync(): void {
	settled = settled.then(async () => {
		const active = callbacks.size > 0;
		if (active === (unlisten !== null)) return;
		try {
			if (active) {
				unlisten = await listen(EVENTS.desktopPictureChanged, () => {
					for (const callback of callbacks.values()) callback();
				});
			} else {
				unlisten?.();
				unlisten = null;
			}
			await invoke(COMMANDS.watchDesktopPicture, { active });
		} catch (err) {
			console.warn('desktop picture changes unavailable', err);
		}
	});
}

/** Call `cb` when the picture may have changed: ask for it again. Returns the unsubscribe. */
export function onDesktopPictureChanged(cb: () => void): () => void {
	const id = Symbol();
	callbacks.set(id, cb);
	sync();
	return () => {
		if (callbacks.delete(id)) sync();
	};
}
