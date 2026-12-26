// What differs on macOS, as pure data. The backend is Windows-first: widgets whose data or action has
// no macOS implementation yet are kept out of the palette there. A layout that already contains one
// (imported, synced) still renders it, and it simply shows no data.

/** Whether a webview user agent is the macOS app's (WKWebView). Chromium on a Mac is not: that is the
 *  studio in a plain browser, with the Windows-shaped dev mock behind it. */
export function isMacWebview(userAgent: string): boolean {
	return userAgent.includes('Macintosh') && !userAgent.includes('Chrome');
}

/** A shortcut inside the app as its user knows it: Command stands in for Ctrl on a Mac. */
export const appKeys = (keys: string, mac: boolean): string =>
	mac ? keys.replace('Ctrl', 'Cmd').replace('Alt', 'Option') : keys;

/** A shortcut that works from any app. Ctrl is Control on a Mac too; the other names differ. */
export const globalKeys = (keys: string, mac: boolean): string =>
	mac ? keys.replace('Win', 'Cmd').replace('Alt', 'Option') : keys;

/** Widget types with no macOS backend. Remove a type when its Rust side gains one. */
export const MAC_UNSUPPORTED_WIDGETS: ReadonlySet<string> = new Set([
	'bluetooth',
	'audiomixer', // macOS has no per-app volume
	'monitorswitch',
	'brightness',
	'recyclebin', // reading the Trash needs Full Disk Access
	'tempo',
	'pitch',
	'levels',
	'spectrum', // needs the system audio recording permission
	'zone'
]);

/** What Settings calls the parts of the desktop, and what each widget layer does there. On a Mac,
 *  Show Desktop never moves the widgets. */
export function desktopWords(mac: boolean) {
	return mac
		? {
				home: 'menu bar',
				login: 'Starts with widgets only. Open Studio from the menu bar.',
				workArea: 'Keep clear of the Dock and menu bar',
				layers: {
					bottom: 'Behind apps, above desktop icons.',
					desktop: 'Behind apps. Show Desktop keeps the widgets visible.',
					top: 'Above every other window.',
					wallpaper: 'Between your wallpaper and the desktop icons.'
				}
			}
		: {
				home: 'tray',
				login: 'Starts with widgets only. Open Studio from the tray.',
				workArea: 'Keep clear of the taskbar',
				layers: {
					bottom: 'Behind apps, above desktop icons. Show Desktop hides the widgets.',
					desktop: 'Behind apps. Show Desktop keeps the widgets visible and clickable.',
					top: 'Above every other window.',
					wallpaper: 'Under the desktop icons. This Windows feature is experimental.'
				}
			};
}
