import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUNDLED_FONTS } from './bundledFonts';
import { BUILTIN_THEMES } from './builtinThemes';
import { extractFontFamilies } from './tokens';

describe('bundled fonts', () => {
	it('lists exactly the families declared in fonts.css', () => {
		const css = readFileSync('src/fonts.css', 'utf8');
		const declared = [...css.matchAll(/font-family: '([^']+)'/g)].map((m) => m[1]);
		expect(new Set(declared)).toEqual(BUNDLED_FONTS);
	});

	it('covers every Geist face a built-in theme asks for', () => {
		const wanted = BUILTIN_THEMES.flatMap((t) => extractFontFamilies(t.css));
		const geist = wanted.filter((family) => family.startsWith('Geist'));
		expect(geist.length).toBeGreaterThan(0);
		for (const family of geist) expect(BUNDLED_FONTS.has(family), family).toBe(true);
	});
});
