// Whether Studio shows the desktop wallpaper behind the widgets. Kept on this computer: it is about the
// view, not the layout.
import { useCallback, useState } from 'react';
import { readJson, writeJson } from '../../stores/persist';

const KEY = 'widgetsack.studio.wallpaper';

export function useShowWallpaper(): [boolean, () => void] {
	const [on, setOn] = useState(() => readJson(KEY) === true);
	const toggle = useCallback(() => {
		writeJson(KEY, !on);
		setOn(!on);
	}, [on]);
	return [on, toggle];
}
