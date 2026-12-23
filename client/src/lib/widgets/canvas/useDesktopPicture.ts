// The desktop picture, read only while something needs it, and again when the user changes it.
import { useEffect, useState } from 'react';
import { DESKTOP_WIDTH } from '../../core/effectScene';
import { desktopPicture, onDesktopPictureChanged } from '../../bridge/desktopPicture';

/** Its URL, null when there is none to read, undefined until that is known. */
export function useDesktopPicture(needed: boolean): string | null | undefined {
	const [url, setUrl] = useState<string | null>();
	useEffect(() => {
		if (!needed) return;
		let asked = 0; // only the newest answer counts, and none after unmount
		const read = () => {
			const turn = ++asked;
			desktopPicture(DESKTOP_WIDTH)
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
	}, [needed]);
	return url;
}
