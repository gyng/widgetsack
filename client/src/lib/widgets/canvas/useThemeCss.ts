// The CSS of the selected theme, for every window. The SELECTED name stays in the editor state (it
// persists with the layout); this resolves its stylesheet, and only ever shows the newest request.
import { useCallback, useEffect, useRef, useState } from 'react';
import { resolveThemeCss } from '../../bridge/themes';

export type ThemeCss = {
	/** The active theme's resolved CSS. */
	themeCss: string;
	/** Latest selection, for callbacks that run outside the render (listeners / async). */
	themeRef: React.RefObject<string>;
	/** Resolve the CSS of the CURRENT selection again (startup / themes_changed / cancel). */
	applyTheme: () => Promise<void>;
	/** Show `name` without dispatching, for callers whose dispatch already selects it (load / import). */
	adoptTheme: (name: string) => Promise<void>;
};

export function useThemeCss(selectedTheme: string): ThemeCss {
	const [themeCss, setThemeCss] = useState('');
	const themeRef = useRef(selectedTheme);
	const request = useRef(0);
	useEffect(
		() => () => {
			request.current++;
		},
		[]
	);
	const adoptTheme = useCallback(async (name: string) => {
		themeRef.current = name;
		const mine = ++request.current;
		const css = await resolveThemeCss(name);
		if (mine === request.current && themeRef.current === name) setThemeCss(css);
	}, []);
	const applyTheme = useCallback(() => adoptTheme(themeRef.current), [adoptTheme]);
	// The live CSS must FOLLOW the selection, not just the picker: an undo/redo of a theme switch (the
	// theme is part of the undo snapshot) changes it without going through adoptTheme. A change
	// adoptTheme already announced reads as current here, so each one is resolved exactly once.
	useEffect(() => {
		if (themeRef.current !== selectedTheme) void adoptTheme(selectedTheme);
	}, [selectedTheme, adoptTheme]);
	useEffect(() => {
		themeRef.current = selectedTheme;
	});

	return { themeCss, themeRef, applyTheme, adoptTheme };
}
