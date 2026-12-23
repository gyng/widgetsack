// Theme requests from an agent: the same choices as the Themes page, checked and turned into token
// edits. Pure.
import { builtinIdOf, builtinName, BUILTIN_THEMES } from './builtinThemes';
import { didYouMean } from './closest';
import { DESIGN_DENSITIES } from './designPresets';
import { cssProblem, tokenProblem } from './studioOps';
import {
	COLOR_CHOICES,
	composeTheme,
	FONT_CHOICES,
	FONT_VARIANTS,
	readThemeOptions,
	SIZE_CHOICES,
	STYLE_CHOICES,
	themeOptionEdit,
	themeSettings,
	type Choice,
	type ThemeOptions
} from './themeOptions';
import type { Tokens } from './tokens';

export type ThemeRequest = {
	theme?: string;
	options?: Partial<Record<keyof ThemeOptions, string>>;
	settings?: Record<string, string>;
	tokens?: Tokens;
	css?: string;
	name?: string;
	replace?: boolean;
};
export type ThemeState = { theme: string; css: string; overrides: Tokens; userThemes: string[] };

const CHOICES: Record<keyof ThemeOptions, Choice[]> = {
	font: FONT_CHOICES,
	variant: FONT_VARIANTS,
	colors: COLOR_CHOICES,
	style: STYLE_CHOICES,
	size: SIZE_CHOICES
};

const SIZE_TOKENS = Object.keys(DESIGN_DENSITIES[0].tokens);

/** The theme in use, what each option is set to, and what else it can be. */
export function describeTheme({ theme, css, overrides }: ThemeState) {
	const now = readThemeOptions(overrides);
	const settings = themeSettings(composeTheme(theme, css, overrides));
	// Listed as an option or a setting already, so not again as loose tokens.
	const known = [...settings.map((s) => s.key), ...(now.size ? SIZE_TOKENS : [])];
	return {
		theme: builtinIdOf(theme) ?? (theme || 'hairline'),
		options: Object.fromEntries(
			Object.entries(CHOICES).map(([key, choices]) => [
				key,
				{ value: now[key as keyof ThemeOptions], choices: choices.map((c) => c.value) }
			])
		),
		settings: settings.map((s) => ({
			label: s.label,
			value: s.choices.find((c) => c.value === (overrides[s.key] || s.value))?.label ?? 'custom',
			choices: s.choices.map((c) => c.label)
		})),
		tokens: Object.fromEntries(
			Object.entries(overrides).filter(
				([key]) => !/^--np-(theme-|design-)/.test(key) && !known.includes(key)
			)
		)
	};
}

/** The theme name a request means, '' for the default look. Accepts ids and display names. */
export function themeNamed(name: string, userThemes: string[]): string {
	if (name === '' || name === 'default') return '';
	const wanted = name.toLowerCase();
	const own = userThemes.find((t) => t.toLowerCase() === wanted);
	if (own) return own;
	const id = (builtinIdOf(name) ?? name).toLowerCase();
	const builtin = BUILTIN_THEMES.find((t) => t.id === id || t.name.toLowerCase() === wanted);
	if (builtin) return builtinName(builtin.id);
	const names = [...userThemes, ...BUILTIN_THEMES.map((t) => t.id)];
	throw new Error(`There is no theme "${name}".${didYouMean(name, names)}`);
}

/** The token edits a request asks for ('' clears one). `css` is the CSS of the theme it applies to. */
export function themeTokenEdits(request: ThemeRequest, state: ThemeState): Tokens {
	let edits: Tokens = {};
	const now = () => ({ ...state.overrides, ...edits });
	for (const [key, value] of Object.entries(request.options ?? {})) {
		if (!Object.hasOwn(CHOICES, key))
			throw new Error(`There is no option "${key}". Options: ${Object.keys(CHOICES).join(', ')}`);
		const option = key as keyof ThemeOptions;
		const values = CHOICES[option].map((c) => c.value);
		if (value !== '' && !values.includes(value))
			throw new Error(
				`"${value}" is not a ${key}.${didYouMean(value, values)} Use "" for the theme's own, or: ${values.join(', ')}`
			);
		edits = { ...edits, ...themeOptionEdit(now(), option, value) };
	}
	if (request.settings) {
		const known = themeSettings(composeTheme(state.theme, state.css, now()));
		for (const [label, value] of Object.entries(request.settings)) {
			const setting = known.find((s) => s.label.toLowerCase() === label.toLowerCase());
			const choice = setting?.choices.find((c) => c.label.toLowerCase() === value.toLowerCase());
			if (!setting)
				throw new Error(
					`This theme has no setting "${label}". It has: ${known.map((s) => s.label).join(', ') || 'none'}`
				);
			if (!choice)
				throw new Error(
					`${setting.label} must be one of ${setting.choices.map((c) => c.label).join(', ')}`
				);
			edits[setting.key] = choice.value;
		}
	}
	const problem = request.tokens && tokenProblem(request.tokens);
	if (problem) throw new Error(`"tokens" ${problem}`);
	return { ...edits, ...request.tokens };
}

/** Check a stylesheet to save as one of the user's themes. */
export function checkThemeCss({ css, name, replace }: ThemeRequest, userThemes: string[]): string {
	const wanted = name?.trim() ?? '';
	if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,63}$/u.test(wanted))
		throw new Error('Give the theme a "name" of letters, digits, spaces, - or _.');
	const problem = cssProblem(css);
	if (problem) throw new Error(`"css" ${problem}`);
	const taken = userThemes.find((t) => t.toLowerCase() === wanted.toLowerCase());
	if (taken && !replace)
		throw new Error(`"${taken}" already exists. Pass "replace": true to overwrite it.`);
	return taken ?? wanted;
}
