// Theme requests from an agent: the same choices as the Themes page, checked and turned into token
// edits. Pure.
import { builtinIdOf, builtinName, BUILTIN_THEMES, EFFECT_THEME_CSS } from './builtinThemes';
import {
	effectErrorText,
	effectProblems,
	MAX_SENSORS,
	readEffect,
	writeEffect,
	type Effect,
	type EffectTrial
} from './effect';
import { GOOD_MS, MAX_CHANGE } from './effectGuard';
import { shaderOf } from './traceScene';
import { MAX_PIXEL_SHAPE } from './bundledFonts';
import { didYouMean } from './closest';
import { DESIGN_DENSITIES } from './designPresets';
import { cssProblem, tokenProblem } from './studioOps';
import {
	COLOR_CHOICES,
	composeTheme,
	FONT_CHOICES,
	readThemeOptions,
	SHAPE_CHOICES,
	SIZE_CHOICES,
	STYLE_CHOICES,
	themeOptionEdit,
	themeSettings,
	type Choice,
	type ThemeOptions,
	WEIGHT_CHOICES,
	WIDTH_CHOICES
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
	/** A GPU effect for the theme `name`; null takes it out. */
	effect?: EffectRequest | null;
};
export type EffectRequest = {
	source: string;
	sensors?: string[];
	still?: boolean;
	merged?: boolean;
};
export type ThemeState = { theme: string; css: string; overrides: Tokens; userThemes: string[] };

const CHOICES: Record<keyof ThemeOptions, Choice[]> = {
	font: FONT_CHOICES,
	weight: WEIGHT_CHOICES,
	width: WIDTH_CHOICES,
	shape: SHAPE_CHOICES,
	colors: COLOR_CHOICES,
	style: STYLE_CHOICES,
	size: SIZE_CHOICES
};

const SIZE_TOKENS = Object.keys(DESIGN_DENSITIES[0].tokens);

/** The theme in use, what each option is set to, and what else it can be. */
export function describeTheme({ theme, css, overrides }: ThemeState) {
	const now = readThemeOptions(overrides);
	const composed = composeTheme(theme, css, overrides);
	const settings = themeSettings(composed);
	const effect = readEffect(composed);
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
				([key]) =>
					!/^--np-(theme-|design-|font-(weight|width|shape))/.test(key) && !known.includes(key)
			)
		),
		...(effect && {
			effect: {
				source: effect.source,
				still: effect.still,
				merged: effect.merged,
				sensors: effect.sensors
			}
		})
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
	const asked = request.options ?? {};
	for (const key of Object.keys(asked))
		if (!Object.hasOwn(CHOICES, key))
			throw new Error(`There is no option "${key}". Options: ${Object.keys(CHOICES).join(', ')}`);
	// In their own order: a new font clears the shape, so the font goes first.
	for (const option of Object.keys(CHOICES) as (keyof ThemeOptions)[]) {
		const value = asked[option];
		if (value === undefined) continue;
		const values = CHOICES[option].map((c) => c.value);
		const blend =
			option === 'shape' && /^\d+(\.\d+)?$/.test(value) && Number(value) <= MAX_PIXEL_SHAPE;
		if (value !== '' && !blend && !values.includes(value))
			throw new Error(
				`"${value}" is not a ${option}.${didYouMean(value, values)} Use "" for the theme's own, or: ${values.join(', ')}`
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

/**
 * The stylesheet a request saves and the name it gets, checked, or null when it saves none. An effect
 * without `css` goes into the theme it replaces, else on the default look with text that follows the
 * wallpaper. `read` loads one of the user's themes.
 */
export async function themeToSave(
	request: ThemeRequest,
	userThemes: string[],
	read: (name: string) => Promise<string>
): Promise<{ name: string; css: string; effect: Effect | null } | null> {
	const { effect } = request;
	if (request.css === undefined && effect === undefined) return null;
	if (effect) checkEffect(effect);
	const name = checkThemeCss({ ...request, css: request.css ?? '' }, userThemes);
	const css = request.css ?? (userThemes.includes(name) ? await read(name) : EFFECT_THEME_CSS);
	const next = effect === undefined ? css : writeEffect(css, effect);
	checkThemeCss({ ...request, css: next }, userThemes);
	const found = readEffect(next);
	if (!found && shaderOf(next) === 'custom')
		throw new Error(
			'"css" asks for --np-shader: custom but has no "/* @effect" … "@end */" block. Send the effect as "effect" instead.'
		);
	return { name, css: next, effect: found };
}

function checkEffect({ source, sensors = [] }: EffectRequest) {
	if (typeof source !== 'string' || !source.trim())
		throw new Error('"effect" needs a "source" of GLSL. Read studio_catalog {"topic":"effects"}.');
	const errors = effectProblems(source);
	if (errors.length) throw effectError(effectErrorText(errors));
	if (
		!Array.isArray(sensors) ||
		sensors.length > MAX_SENSORS ||
		!sensors.every((id) => typeof id === 'string' && /^[\w.:/-]{1,80}$/.test(id))
	)
		throw new Error(`"sensors" must be up to ${MAX_SENSORS} sensor ids.`);
}
const effectError = (why: string) =>
	new Error(
		`The effect was not saved and the theme did not change. Lines are those of your source:\n${why}`
	);

/** What to tell an agent about an effect that was tried out. Throws when it can't be used. */
export function effectReport(
	{ source, sensors, still }: Effect,
	trial: EffectTrial,
	knownSensors: string[]
): { msPerFrame: number; changePerSecond: number; warnings: string[] } {
	if ('errors' in trial) throw effectError(effectErrorText(trial.errors));
	if ('refused' in trial)
		throw new Error(`The effect was not saved and the theme did not change. ${trial.refused}`);
	const { msPerFrame, changePerSecond, drawn } = trial;
	const warnings = sensors
		.filter((id) => !knownSensors.includes(id))
		.map((id) => `No sensor "${id}" has been seen, so it reads 0.${didYouMean(id, knownSensors)}`);
	if (!drawn) warnings.push('It draws nothing with a normal widget layout.');
	if (msPerFrame > GOOD_MS)
		warnings.push(`It is heavy: ${msPerFrame} ms per frame. Aim for under ${GOOD_MS}.`);
	if (changePerSecond > MAX_CHANGE)
		warnings.push(
			`It moves too fast to stay in the background: ${changePerSecond}% of the picture changes each second. Aim for under ${MAX_CHANGE}, or make it still.`
		);
	// Judged by what it reads: motion over minutes measures as 0 in the few seconds of a trial.
	if (!still && !sensors.length && !/\b(time|hour)\b/.test(source))
		warnings.push('Nothing in it moves. Pass "still": true so it only draws on a change.');
	return { msPerFrame, changePerSecond, warnings };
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
