// STUB: the real adapter (and its Rust side) is written on another branch with this same signature.

/** A CORS-clean URL of this monitor's desktop picture, at most `maxWidth` pixels wide, or null. */
export async function desktopPicture(_maxWidth: number): Promise<string | null> {
	return null;
}

/** Call `cb` when the desktop picture changes. Returns the unsubscribe function. */
export function onDesktopPictureChanged(_cb: () => void): () => void {
	return () => undefined;
}
