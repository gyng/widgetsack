import { describe, it, expect } from 'vitest';
import {
	BUILTIN_THEMES,
	BUILTIN_GROUP_ORDER,
	BUILTIN_PREFIX,
	DEFAULT_THEME_CSS,
	DEFAULT_THEME_SWATCH,
	builtinById,
	builtinCss,
	builtinGroupLabel,
	builtinGroups,
	builtinIdOf,
	builtinName,
	hexToRgb,
	isBuiltinName
} from './builtinThemes';
import { readableInk } from './palette';
import { cssBraceImbalance } from './style';
import { DEFAULT_TOKENS, tokensToCss } from './tokens';

describe('hexToRgb', () => {
	it('expands #rrggbb and #rgb to an "r, g, b" triple', () => {
		expect(hexToRgb('#77c4d3')).toBe('119, 196, 211');
		expect(hexToRgb('#000000')).toBe('0, 0, 0');
		expect(hexToRgb('#fff')).toBe('255, 255, 255');
		expect(hexToRgb('  #FFA05A  ')).toBe('255, 160, 90');
	});
});

describe('BUILTIN_THEMES catalog', () => {
	it('ships a large grouped library (24+) across every group', () => {
		expect(BUILTIN_THEMES.length).toBeGreaterThanOrEqual(24);
		for (const g of BUILTIN_GROUP_ORDER) {
			expect(BUILTIN_THEMES.some((t) => t.group === g)).toBe(true);
		}
	});

	it('starts with the canonical "app" preset', () => {
		expect(BUILTIN_THEMES[0].id).toBe('app');
		expect(BUILTIN_THEMES[0].group).toBe('classic');
	});

	it("keeps every theme's Studio text readable on its background", () => {
		const unreadable = BUILTIN_THEMES.flatMap(({ id, css }) => {
			const papers = ['bg', 'raised'].map(
				(name) => new RegExp(`--ui-${name}: *(#\\w{6})`).exec(css)![1]
			);
			return [...css.matchAll(/(--ui-[\w-]*fg[\w-]*): *(#\w{6})/g)]
				.filter(([, , ink]) => papers.some((paper) => readableInk(ink, paper) !== ink))
				.map(([, token]) => `${id} ${token}`);
		});
		expect(unreadable).toEqual([]);
	});

	it('has unique kebab-case ids and unique display names', () => {
		const ids = BUILTIN_THEMES.map((t) => t.id);
		const names = BUILTIN_THEMES.map((t) => t.name);
		expect(new Set(ids).size).toBe(ids.length);
		expect(new Set(names).size).toBe(names.length);
		for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
	});

	it('every theme sets at least the widget accent and chrome background, with no @import/url', () => {
		for (const t of BUILTIN_THEMES) {
			expect(BUILTIN_GROUP_ORDER).toContain(t.group);
			expect(t.css).toContain('--np-accent:');
			expect(t.css).toContain('--ui-bg:');
			// Built-ins are authored, but keep them inert: no remote fetches / imports.
			expect(t.css).not.toMatch(/@import|url\(/i);
			// A complete chrome + widget token set (sanity: both vocabularies present).
			expect(t.css).toContain('--ui-accent-rgb:');
			expect(t.css).toContain('--np-font:');
		}
	});
});

describe('built-in name helpers', () => {
	it('round-trips id ⇄ selection string', () => {
		expect(builtinName('nord')).toBe(`${BUILTIN_PREFIX}nord`);
		expect(builtinIdOf('builtin:nord')).toBe('nord');
		expect(isBuiltinName('builtin:nord')).toBe(true);
		// A user theme filename is NOT a built-in.
		expect(isBuiltinName('my-theme')).toBe(false);
		expect(builtinIdOf('my-theme')).toBeNull();
	});

	it('resolves built-in css by selection string and null for non/unknown built-ins', () => {
		const nord = builtinById('nord');
		expect(nord).toBeDefined();
		expect(builtinCss('builtin:nord')).toBe(nord?.css);
		expect(builtinCss('builtin:does-not-exist')).toBeNull();
		expect(builtinCss('my-theme')).toBeNull(); // a user file → resolved from disk elsewhere
	});
});

describe('builtinGroups', () => {
	it('groups themes in the declared order and accounts for every theme', () => {
		const groups = builtinGroups();
		expect(groups.map((g) => g.group)).toEqual(BUILTIN_GROUP_ORDER);
		expect(groups.reduce((n, g) => n + g.themes.length, 0)).toBe(BUILTIN_THEMES.length);
	});
});

describe('vectorscope themes', () => {
	it('keeps amber for selection and red for danger, whatever the beam color', () => {
		for (const id of ['vectorscope', 'vectorscope-blue', 'vectorscope-white']) {
			const { tokens, css } = builtinById(id)!;
			expect(tokens['--ui-accent-fg']).toBe('#ffb347');
			expect(tokens['--np-danger']).toBe('#ff5a41');
			const amber = Object.keys(tokens).filter((key) => tokens[key].includes('ffb347'));
			expect(amber).toEqual(['--ui-accent-fg']); // no widget token uses it
			expect(cssBraceImbalance(css)).toBeNull();
		}
	});
});

describe('minimal widget styles', () => {
	const css = (id: string) => builtinById(id)!.css;

	it('leads the picker with the styles, including one that keeps the original teal look', () => {
		expect(builtinGroups()[0].themes.map((t) => t.id)).toEqual([
			'hairline',
			'hairline-light',
			'type-only',
			'type-only-light',
			'pixel-square',
			'pixel-grid',
			'pixel-circle',
			'pixel-triangle',
			'pixel-line',
			'teal-hairline'
		]);
		expect(css('teal-hairline')).toContain('--np-accent: #77c4d3');
		expect(css('teal-hairline')).toContain("--np-font: 'Bahnschrift'");
	});

	it('varies only the font between the pixel styles', () => {
		const variants = ['Square', 'Grid', 'Circle', 'Triangle', 'Line'];
		const sheets = variants.map((v) => {
			const sheet = css(`pixel-${v.toLowerCase()}`);
			expect(sheet).toContain(`--np-font: 'Geist Pixel ${v}'`);
			expect(sheet).toContain(`--np-font-display: 'Geist Pixel ${v}'`);
			return sheet.replaceAll(`Geist Pixel ${v}`, 'Geist Pixel');
		});
		expect(new Set(sheets).size).toBe(1);
	});

	it('emits balanced rules, so a style cannot swallow the CSS injected after it', () => {
		for (const { css: sheet, name } of BUILTIN_THEMES)
			expect(cssBraceImbalance(sheet), name).toBeNull();
	});

	it('uses Hairline when no theme is selected, and keeps the old default as Original', () => {
		expect(DEFAULT_THEME_CSS).toBe(builtinCss('builtin:hairline'));
		expect(DEFAULT_THEME_SWATCH).toEqual(builtinById('hairline')?.swatch);
		// Every token the bare meters rely on, so choosing it undoes the new default completely.
		expect(builtinCss('builtin:app')).toContain(tokensToCss(DEFAULT_TOKENS));
	});

	it('styles widgets no more heavily than their own CSS does, so per-widget CSS still wins', () => {
		const rules = DEFAULT_THEME_CSS.split('\n').filter((l) => l.startsWith('[data-w][data-w]'));
		expect(rules.length).toBeGreaterThan(5);
		for (const rule of rules) {
			const selector = rule.slice('[data-w][data-w]'.length, rule.indexOf(' {'));
			expect(selector).toMatch(/^( :where\(.*\))+$/);
		}
	});
});

describe('GPU themes', () => {
	const gpu = builtinGroups().find((g) => g.group === 'gpu')!.themes;

	it('has a group of its own, named as people write it', () => {
		expect(builtinGroupLabel('gpu')).toBe('GPU');
		expect(builtinGroupLabel('dark')).toBe('Dark');
		expect(gpu.map((t) => t.id)).toEqual([
			'vectorscope-gpu',
			'overdrive',
			'static-glass',
			'frosted-glass',
			'liquid-glass'
		]);
	});

	it('marks the one that never rests', () => {
		expect(gpu.filter((t) => !t.moves).map((t) => t.id)).toEqual([
			'vectorscope-gpu',
			'static-glass',
			'frosted-glass',
			'liquid-glass'
		]);
		expect(builtinById('hairline')!.moves).toBe(false);
	});
});
