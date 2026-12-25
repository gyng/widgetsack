// The PNG of a widget's own tray icon, from an uploaded picture or an agent's SVG code.
import { useEffect, useState } from 'react';
import { menuBarImageFrom } from '../widgets/menuBarImage';

/** '' while there is none, or it can't be read. */
export function useTrayPicture(source: string): string {
	const [drawn, setDrawn] = useState({ source: '', image: '' });
	useEffect(() => {
		if (!source) return;
		let current = true;
		menuBarImageFrom(source).then(
			({ image }) => current && setDrawn({ source, image }),
			(err) => console.warn('tray icon failed', err)
		);
		return () => {
			current = false;
		};
	}, [source]);
	return drawn.source === source ? drawn.image : '';
}
