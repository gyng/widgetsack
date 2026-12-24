// An image/video background's `src` is a wallpapers/ filename; this resolves it to an asset URL (async,
// cached by name, '' until known). Color/web kinds use `src` verbatim.
import { useCallback, useEffect, useState } from 'react';
import { isMediaKind } from '../../core/background';
import type { BackgroundSpec } from '../../core/layoutTree';
import { wallpaperAssetUrl } from '../../bridge/wallpapers';

export function useWallpaper(bg: BackgroundSpec | undefined): (name: string) => string {
	const name = bg && isMediaKind(bg.kind) ? bg.src : undefined;
	const [urls, setUrls] = useState<Record<string, string>>({});
	useEffect(() => {
		if (!name || urls[name]) return;
		let cancelled = false;
		wallpaperAssetUrl(name).then((url) => {
			if (!cancelled && url) setUrls((known) => ({ ...known, [name]: url }));
		});
		return () => {
			cancelled = true;
		};
	}, [name, urls]);
	return useCallback((wanted: string) => urls[wanted] ?? '', [urls]);
}
