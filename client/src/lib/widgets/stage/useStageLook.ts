// How a stage looks: one stylesheet from the theme, the token overrides and every widget's own CSS, the
// fonts it names, the wallpaper, and the GPU layer behind the widgets.
import { useEffect, useMemo } from 'react';
import {
	emptyMonitorLayout,
	type BackgroundSpec,
	type Library,
	type MonitorLayout
} from '../../core/layoutTree';
import { DEFAULT_THEME_CSS } from '../../core/builtinThemes';
import { readEffect, type Effect } from '../../core/effect';
import { glassEffect, glassIn, type GlassStyle } from '../../core/glass';
import { pictureFor, type Picture } from '../../core/effectScene';
import { assembleStyles } from '../../core/style';
import { composeTheme } from '../../core/themeOptions';
import { extractFontFamilies, tokensToCss } from '../../core/tokens';
import { shaderOf } from '../../core/traceScene';
import type { ScreenAt } from '../../bridge/desktopPicture';
import { ensureFont } from '../../bridge/fonts';
import { useDesktopPicture } from '../canvas/useDesktopPicture';
import { useWallpaper } from '../canvas/useWallpaper';
import type { OverlayPrefs } from '../canvas/overlayPrefs';
import type { GpuView } from '../shader/GpuLayer';

type Options = {
	monitor: MonitorLayout;
	library: Library | undefined;
	selectedTheme: string;
	themeCss: string;
	tokenOverrides: Record<string, string>;
	prefs: Pick<OverlayPrefs, 'gpuFps' | 'gpuScale'>;
	/** False on an overlay above other windows, where a full background would cover the user's apps. */
	showBackground: boolean;
	/** The window puts the system's own glass behind widgets, unless a wallpaper would cover it. */
	nativeGlass?: boolean;
	/** The screen this is for, where the window can be on another one. */
	at?: ScreenAt;
	/** Show the desktop's own wallpaper under it all, which an overlay lets through by itself. */
	showDesktop?: boolean;
	/** The theme editor is open: draw its draft instead of the theme's own effect, if it has one. */
	trial?: { effect: Effect | null };
};

export type StageLook = {
	/** Everything the stage's one <style> holds. */
	styleCss: string;
	/** The selected theme with the simple options (font, colors, style) applied. */
	composedTheme: string;
	/** The wallpaper to show, if any. */
	background: BackgroundSpec | undefined;
	/** wallpapers/ filename → asset URL ('' until resolved). */
	resolveWallpaper: (name: string) => string;
	gpu: GpuView | null;
	/** Glass behind single widgets that has to be drawn here. */
	glass: GpuView[];
	/** Some widget wants the window's own glass. */
	nativeGlass: boolean;
	/** The desktop's own wallpaper to show: a URL. */
	desktop: string | null;
	/** What an effect falls on: null = none can be read, undefined = not known yet. */
	picture: Picture | null | undefined;
};

const NO_WIDGETS = emptyMonitorLayout();
const warnRejected = (selector: string, reason: string) =>
	console.warn(`[style] dropped css for ${selector}: ${reason}`);

export function useStageLook({
	monitor,
	library,
	selectedTheme,
	themeCss,
	tokenOverrides,
	prefs: { gpuFps, gpuScale },
	showBackground,
	nativeGlass = false,
	at,
	showDesktop = false,
	trial
}: Options): StageLook {
	const tokenCss = useMemo(
		() => (Object.keys(tokenOverrides).length ? tokensToCss(tokenOverrides) : ''),
		[tokenOverrides]
	);
	const composedTheme = useMemo(
		() => composeTheme(selectedTheme, selectedTheme ? themeCss : DEFAULT_THEME_CSS, tokenOverrides),
		[selectedTheme, themeCss, tokenOverrides]
	);
	// In two parts, so that moving a widget does not read the whole theme again. Widget CSS that would
	// escape its scope wrapper (unbalanced braces) is dropped by assembleStyles; say so, or a sack's CSS
	// silently does nothing.
	const sharedCss = useMemo(
		() =>
			assembleStyles({
				// The DEFAULT_TOKENS :root base makes the token vocabulary the real runtime source of truth:
				// meters resolve bare var(--np-*) to a defined value, and the theme + overrides (appended
				// after) still win via the cascade.
				// The token overrides go separately so a broken theme (dropped) can't take them with it.
				themeCss: composedTheme,
				tokenCss,
				library,
				monitor: NO_WIDGETS,
				includeDefaults: true,
				onRejectCss: warnRejected
			}),
		[composedTheme, tokenCss, library]
	);
	const ownCss = useMemo(() => assembleStyles({ monitor, onRejectCss: warnRejected }), [monitor]);
	const styleCss = ownCss ? `${sharedCss}\n${ownCss}` : sharedCss;
	// Load every font family named ANYWHERE in the assembled stylesheet — the font tokens AND any
	// font-family set by raw theme/def/instance CSS — so a themed font actually @font-faces instead of
	// silently rendering as a fallback. ensureFont is idempotent, so re-scanning on each change is cheap.
	useEffect(() => {
		for (const family of extractFontFamilies(styleCss)) ensureFont(family);
	}, [styleCss]);

	const { background } = monitor;
	const resolveWallpaper = useWallpaper(background);
	const { shader, own } = useMemo(() => {
		const css = `${composedTheme}\n${tokenCss}`;
		return { shader: shaderOf(css), own: readEffect(css) };
	}, [composedTheme, tokenCss]);
	const kinds = useMemo(() => glassIn(styleCss), [styleCss]);
	const native = nativeGlass && !(showBackground && background?.src);
	const drawn = kinds.length > 0 && !native && showBackground;
	const effect = trial?.effect ?? own;
	const desktop = useDesktopPicture(
		showDesktop || (showBackground && (!!effect || !!trial || drawn)),
		at
	);
	const shownDesktop = (showDesktop && desktop) || null;
	const picture = useMemo(
		() => pictureFor(background, resolveWallpaper, desktop),
		[background, resolveWallpaper, desktop]
	);
	const gpu = useMemo((): GpuView | null => {
		const limits = { fps: gpuFps, scale: gpuScale };
		// Like the background, an effect would cover the user's apps when the widgets are on top.
		if (effect) return showBackground ? { kind: 'custom', effect, limits, picture } : null;
		return shader && shader !== 'custom' ? { kind: shader, limits } : null;
	}, [effect, gpuFps, gpuScale, picture, shader, showBackground]);

	const glass = useMemo(
		(): GpuView[] =>
			(drawn ? kinds : []).map((style: GlassStyle) => ({
				kind: 'custom',
				effect: glassEffect(style),
				limits: { fps: gpuFps, scale: gpuScale },
				picture,
				glass: style
			})),
		[drawn, kinds, gpuFps, gpuScale, picture]
	);
	const wantsNative = native && kinds.length > 0;

	return useMemo(
		() => ({
			styleCss,
			composedTheme,
			background: showBackground ? background : undefined,
			resolveWallpaper,
			desktop: shownDesktop,
			gpu,
			glass,
			nativeGlass: wantsNative,
			picture
		}),
		[
			styleCss,
			composedTheme,
			showBackground,
			background,
			resolveWallpaper,
			shownDesktop,
			gpu,
			glass,
			wantsNative,
			picture
		]
	);
}
