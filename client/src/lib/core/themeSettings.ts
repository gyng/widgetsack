// The settings a theme declares for itself, in comment lines of its stylesheet. Pure.
import { parseTokens, safeTokenEntry } from './tokens';

export type Choice = { value: string; label: string };
/** A setting a theme declares: `value` is what the theme itself uses. */
export type ThemeSetting = { key: string; label: string; choices: Choice[]; value: string };

const SETTING = /@setting\s+(--[\w-]+)\s+"([^"\n]+)"([^\n*]*)/g;

/**
 * The settings a theme declares, one comment line each:
 * `@setting --scope-glow "Glow" Off=0px | Normal=4px`, with the default in an ordinary declaration
 * of the same token. A choice whose value could not be written back as a token is left out.
 */
export function themeSettings(css: string): ThemeSetting[] {
	const tokens = parseTokens(css.replace(/\/\*[\s\S]*?\*\//g, ''));
	return [...css.matchAll(SETTING)].flatMap(([, key, label, list]) => {
		const choices = list.split('|').flatMap((item) => {
			const [name, value] = item.split('=').map((part) => part.trim());
			return name && value && safeTokenEntry(key, value) ? [{ label: name, value }] : [];
		});
		return choices.length ? [{ key, label, choices, value: tokens[key] ?? choices[0].value }] : [];
	});
}
