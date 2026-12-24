// The few choices that sit on top of any theme: font, colors, style and size, plus whatever settings
// the theme itself declares. A choice is stored as a marker token among the global token overrides, so
// undo, Save, monitors and sacks carry it like any other override; `composeTheme` turns the markers into
// CSS. Single-token overrides are emitted after all of this and still win. Pure: no React, no Tauri.
import { BUILTIN_THEMES, builtinById, builtinIdOf } from './builtinThemes';
import { PIXEL_FONT, PIXEL_SHAPES } from './bundledFonts';
import {
	applyDesignPreset,
	DESIGN_DENSITIES,
	DESIGN_STYLES,
	type DesignDensity,
	type DesignStyle
} from './designPresets';
import { FONT_WEIGHTS, FONT_WIDTHS } from './fontFace';
import { fontAxisCss, tokensToCss, type Tokens } from './tokens';
import { HAIRLINE_CSS, PIXEL_CSS, READING_FONT_CSS, TYPE_CSS } from './widgetStyles';
import { OVERDRIVE_CSS, VECTORSCOPE_GPU_CSS } from './shaderThemes';
import { VECTORSCOPE_CSS } from './vectorscope';
import type { Choice } from './themeSettings';

export { themeSettings, type Choice, type ThemeSetting } from './themeSettings';

const FONT = '--np-theme-font';
const WEIGHT = '--np-font-weight';
const WIDTH = '--np-font-width';
const SHAPE = '--np-font-shape';
const COLORS = '--np-theme-colors';
const STYLE = '--np-theme-style';
const DENSITY = '--np-design-density';
/** The value of an option that was edited by hand, token by token. It is shown, never picked. */
export const CUSTOM = 'custom';

const FONTS: Record<string, { name: string; family: string }> = {
	geist: { name: 'Geist', family: "'Geist', 'Helvetica Neue', sans-serif" },
	din: {
		name: 'DIN',
		family: "'Bahnschrift', 'DIN Alternate', 'Arial Narrow', sans-serif"
	},
	system: { name: 'System', family: 'system-ui, sans-serif' },
	mono: { name: 'Monospace', family: "'Cascadia Code', 'SF Mono', Menlo, Consolas, monospace" },
	pixel: { name: PIXEL_FONT, family: '' } // see fontTokens
};
const STYLES: Record<string, { name: string; css: string }> = {
	filled: { name: 'Filled', css: '' },
	hairline: { name: 'Hairline', css: HAIRLINE_CSS },
	type: { name: 'Type only', css: TYPE_CSS },
	pixel: { name: 'Pixel', css: PIXEL_CSS },
	vector: { name: 'Vector', css: VECTORSCOPE_CSS },
	'vector-gpu': { name: 'Vector (GPU)', css: VECTORSCOPE_GPU_CSS },
	overdrive: { name: 'Overdrive (GPU)', css: OVERDRIVE_CSS }
};

const FONT_TOKENS = ['--np-font', '--np-font-display'];
const COLOR_TOKENS = Object.keys(BUILTIN_THEMES[0].colors);

export const FONT_CHOICES: Choice[] = Object.entries(FONTS).map(([value, { name }]) => ({
	value,
	label: name
}));
/** The named shapes of the pixel font. Any number between them is a shape too. */
export const SHAPE_CHOICES: Choice[] = PIXEL_SHAPES;
/** Every named weight and width. A font has some of them: see `fontSteps`. */
export const WEIGHT_CHOICES: Choice[] = FONT_WEIGHTS;
export const WIDTH_CHOICES: Choice[] = FONT_WIDTHS;
export const STYLE_CHOICES: Choice[] = Object.entries(STYLES).map(([value, { name }]) => ({
	value,
	label: name
}));
export const SIZE_CHOICES: Choice[] = DESIGN_DENSITIES.map(({ id, name }) => ({
	value: id,
	label: name
}));
// Themes that differ only in font or style share one palette: list it once, under the first name.
export const COLOR_CHOICES: Choice[] = BUILTIN_THEMES.filter(
	(theme, i) =>
		BUILTIN_THEMES.findIndex((t) => JSON.stringify(t.colors) === JSON.stringify(theme.colors)) === i
).map(({ id, name }) => ({ value: id, label: name }));

/** What each option is set to: '' = the theme's own, `CUSTOM` = its tokens were edited one by one. */
export type ThemeOptions = {
	font: string;
	weight: string;
	width: string;
	/** Of the pixel font: 0 to MAX_PIXEL_SHAPE. */
	shape: string;
	colors: string;
	style: string;
	size: string;
};

export function readThemeOptions(overrides: Tokens): ThemeOptions {
	const edited = (keys: string[]) => keys.some((key) => overrides[key]);
	return {
		font: edited(FONT_TOKENS) ? CUSTOM : (overrides[FONT] ?? ''),
		weight: overrides[WEIGHT] ?? '',
		width: overrides[WIDTH] ?? '',
		shape: overrides[SHAPE] ?? '',
		colors: edited(COLOR_TOKENS) ? CUSTOM : (overrides[COLORS] ?? ''),
		style: overrides[STYLE] ?? '',
		size: overrides[DENSITY] ?? ''
	};
}

const cleared = (keys: readonly string[]): Tokens =>
	Object.fromEntries(keys.map((key) => [key, '']));

/** The token edits ('' clears) for one choice. Picking a font or palette replaces hand-edited tokens
 * of the same kind, or the choice would seem to do nothing. */
export function themeOptionEdit(
	overrides: Tokens,
	option: keyof ThemeOptions,
	value: string
): Tokens {
	switch (option) {
		case 'font':
			return { ...cleared([...FONT_TOKENS, SHAPE]), [FONT]: value };
		case 'weight':
			return { [WEIGHT]: value };
		case 'width':
			return { [WIDTH]: value };
		case 'shape':
			return { [SHAPE]: value };
		case 'colors':
			return { ...cleared(COLOR_TOKENS), [COLORS]: value };
		case 'style':
			return { [STYLE]: value };
		case 'size': {
			if (!value) return cleared([DENSITY, ...Object.keys(DESIGN_DENSITIES[0].tokens)]);
			const surface = overrides['--np-design-style'] as DesignStyle | undefined;
			const next = applyDesignPreset(overrides, surface ?? 'transparent', value as DesignDensity);
			if (surface) return next;
			// Size alone must not restyle surfaces: leave the theme its own backgrounds and corners.
			const styled = ['--np-design-style', ...Object.keys(DESIGN_STYLES[0].tokens)];
			return Object.fromEntries(
				Object.entries(next).filter(([key]) => !styled.includes(key) || key in overrides)
			);
		}
	}
}

/** The font a choice puts in place, or undefined for the theme's own (or an unknown id from a newer version). */
function fontTokens(choice: string): Tokens | undefined {
	// Pixels are for titles and numbers. Small text stays in Geist, where it can be read.
	if (choice === 'pixel')
		return {
			'--np-font': FONTS.geist.family,
			'--np-font-display': `'${PIXEL_FONT}', ${FONTS.geist.family}`
		};
	const family = Object.hasOwn(FONTS, choice) ? FONTS[choice].family : undefined;
	return family === undefined ? undefined : { '--np-font': family, '--np-font-display': family };
}

/** The theme's CSS with the chosen options applied. `name` is the theme selection ('' = default). */
export function composeTheme(name: string, css: string, overrides: Tokens): string {
	const parts: string[] = [];
	const style = overrides[STYLE] ?? '';
	if (Object.hasOwn(STYLES, style)) {
		// A built-in's own rules make way for the chosen style; a user's CSS is one piece and stays.
		const id = name === '' ? 'hairline' : builtinIdOf(name);
		const builtin = id === null ? undefined : builtinById(id);
		parts.push(builtin ? tokensToCss(builtin.tokens) : css, STYLES[style].css);
	} else parts.push(css);
	const colors = builtinById(overrides[COLORS] ?? '');
	if (colors) parts.push(tokensToCss(colors.colors));
	const font = fontTokens(overrides[FONT] ?? '');
	if (font) parts.push(tokensToCss(font), READING_FONT_CSS);
	const composed = parts.filter(Boolean).join('\n');
	const axes = fontAxisCss(`${composed}${tokensToCss(overrides)}`);
	return axes ? `${composed}\n${axes}` : composed;
}
