// The desktop picture, read only while something needs it, and again when the user changes it.
import { useEffect, useState } from 'react';
import { DESKTOP_WIDTH } from '../../core/effectScene';
import {
	desktopPicture,
	onDesktopPictureChanged,
	type ScreenAt
} from '../../bridge/desktopPicture';

/** Its URL, null when there is none to read, undefined until that is known. Of this window's screen,
 * unless another one is given. */
export function useDesktopPicture(needed: boolean, at?: ScreenAt): string | null | undefined {
	const { x, y } = at ?? {};
	const [url, setUrl] = useState<string | null>();
	useEffect(() => {
		if (!needed) return;
		let asked = 0; // only the newest answer counts, and none after unmount
		const read = () => {
			const turn = ++asked;
			desktopPicture(DESKTOP_WIDTH, x === undefined || y === undefined ? undefined : { x, y })
				.catch(() => null)
				.then((next) => {
					if (turn === asked) setUrl(next);
				});
		};
		read();
		const off = onDesktopPictureChanged(read);
		return () => {
			asked = -1;
			off();
			setUrl(undefined); // the picture may change while nobody listens
		};
	}, [needed, x, y]);
	return url;
}
