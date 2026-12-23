// What differs on macOS, as pure data. The backend is Windows-first: widgets whose data or action has
// no macOS implementation yet are kept out of the palette there. A layout that already contains one
// (imported, synced) still renders it, and it simply shows no data.

/** Whether a webview user agent is the macOS app's (WKWebView). Chromium on a Mac is not: that is the
 *  studio in a plain browser, with the Windows-shaped dev mock behind it. */
export function isMacWebview(userAgent: string): boolean {
	return userAgent.includes('Macintosh') && !userAgent.includes('Chrome');
}

/** Widget types with no macOS backend. Remove a type when its Rust side gains one. */
export const MAC_UNSUPPORTED_WIDGETS: ReadonlySet<string> = new Set([
	'audioswitch',
	'battery',
	'command', // runs PowerShell
	'disks', // sensors are keyed by drive letter
	'gpu', // NVIDIA only
	'monitorswitch',
	'netconn',
	'nowplaying',
	'ping',
	'recyclebin',
	'spectrum',
	'volume',
	'wifi',
	'zone'
]);
