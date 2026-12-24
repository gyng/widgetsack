import { describe, expect, it } from 'vitest';
import { BUILTIN_THEMES, builtinById, DEFAULT_THEME_CSS } from './builtinThemes';
import { cssBraceImbalance } from './style';
import {
	COLOR_CHOICES,
	composeTheme,
	CUSTOM,
	FONT_CHOICES,
	FONT_VARIANTS,
	readThemeOptions,
	SIZE_CHOICES,
	STYLE_CHOICES,
	themeOptionEdit,
	themeSettings,
	type ThemeOptions,
	WEIGHT_CHOICES,
	WIDTH_CHOICES
} from './themeOptions';
import { parseTokens, type Tokens } from './tokens';

/** Merge an edit the way the editor's setTokens does: '' clears. */
const pick = (overrides: Tokens, option: keyof ThemeOptions, value: string): Tokens =>
	Object.fromEntries(
		Object.entries({ ...overrides, ...themeOptionEdit(overrides, option, value) }).filter(
			([, v]) => v
		)
	);
const last = (css: string, token: string) => parseTokens(css)[token];

describe('theme options', () => {
	it('puts a chosen weight on all widget text, after the rules of the theme', () => {
		const css = composeTheme('', 'x{}', { '--np-font-weight': '600' });
		expect(css).toMatch(/^x\{\}\n\[data-w\]\[data-w\].*font-weight: var\(--np-font-weight\); \}$/);
	});

	it('leaves a theme alone until something is chosen', () => {
		expect(composeTheme('', DEFAULT_THEME_CSS, {})).toBe(DEFAULT_THEME_CSS);
		expect(composeTheme('mine', '.x{}', { '--np-accent': '#123456' })).toBe('.x{}');
		expect(readThemeOptions({})).toEqual({
			font: '',
			variant: '',
			weight: '',
			width: '',
			colors: '',
			style: '',
			size: ''
		});
	});

	it('round-trips every listed choice, and clears back to nothing', () => {
		const lists = {
			font: FONT_CHOICES,
			colors: COLOR_CHOICES,
			style: STYLE_CHOICES,
			weight: WEIGHT_CHOICES,
			width: WIDTH_CHOICES,
			size: SIZE_CHOICES
		} as const;
		for (const [option, choices] of Object.entries(lists) as [
			keyof typeof lists,
			typeof FONT_CHOICES
		][])
			for (const { value } of choices) {
				const chosen = pick({}, option, value);
				expect(readThemeOptions(chosen)[option]).toBe(value);
				expect(cssBraceImbalance(composeTheme('', DEFAULT_THEME_CSS, chosen))).toBeNull();
				expect(readThemeOptions(pick(chosen, option, ''))[option]).toBe('');
			}
	});

	it('keeps small text in Geist under a pixel variant', () => {
		const chosen = pick(pick({}, 'font', 'pixel'), 'variant', 'circle');
		expect(readThemeOptions(chosen)).toMatchObject({ font: 'pixel', variant: 'circle' });
		const css = composeTheme('', DEFAULT_THEME_CSS, chosen);
		expect(last(css, '--np-font-display')).toMatch(/^'Geist Pixel Circle'/);
		expect(last(css, '--np-font')).toMatch(/^'Geist'/);
		expect(FONT_VARIANTS).toHaveLength(5);
	});

	it('takes the palette of one theme and the style of another', () => {
		const chosen = pick(pick({}, 'colors', 'nord'), 'style', 'filled');
		const css = composeTheme('', DEFAULT_THEME_CSS, chosen);
		expect(last(css, '--np-accent')).toBe(builtinById('nord')!.colors['--np-accent']);
		expect(last(css, '--ui-bg')).toBe(builtinById('nord')!.colors['--ui-bg']);
		expect(css).not.toContain('stroke-width'); // Hairline's rules are gone
	});

	it('swaps the rules of a built-in theme but adds to a user theme', () => {
		const chosen = pick({}, 'style', 'vector');
		expect(composeTheme('builtin:pixel-line', 'ignored', chosen)).not.toContain('repeating-linear');
		expect(composeTheme('mine', '.mine{}', chosen)).toMatch(/^\.mine\{\}[\s\S]*--scope-fade/);
		// A selection from a newer version falls back to whatever CSS came with it.
		expect(composeTheme('builtin:future', '.f{}', chosen)).toContain('.f{}');
	});

	it('shows hand-edited values as custom, and lets a new choice replace them', () => {
		const edited = { '--np-accent': '#ff0000', '--np-font': 'Impact' };
		expect(readThemeOptions(edited)).toMatchObject({ font: CUSTOM, colors: CUSTOM });
		expect(pick(pick(edited, 'colors', 'nord'), 'font', 'geist')).toEqual({
			'--np-theme-colors': 'nord',
			'--np-theme-font': 'geist'
		});
	});

	it('ignores choices this version does not know', () => {
		const unknown = {
			'--np-theme-font': 'toString',
			'--np-theme-colors': 'gone',
			'--np-theme-style': 'constructor'
		};
		expect(composeTheme('mine', '.x{}', unknown)).toBe('.x{}');
	});

	it('lists each palette once', () => {
		const names = COLOR_CHOICES.map((c) => c.label);
		expect(names).toContain('Hairline');
		expect(names).not.toContain('Pixel Grid');
		expect(COLOR_CHOICES.length).toBeLessThan(BUILTIN_THEMES.length);
	});

	it('keeps an existing surface when the text size changes', () => {
		const chosen = pick({ '--np-design-style': 'soft' }, 'size', 'large');
		expect(chosen).toMatchObject({ '--np-design-style': 'soft', '--np-text-body': '20px' });
	});
});

describe('settings a theme declares', () => {
	it('reads the Vectorscope glow and persistence with their defaults', () => {
		const settings = themeSettings(builtinById('vectorscope')!.css);
		expect(settings.map(({ label, value }) => [label, value])).toEqual([
			['Glow', '4px'],
			['Persistence', '0.7s']
		]);
		expect(settings[1].choices.map((c) => c.label)).toEqual(['Off', 'Short', 'Normal', 'Long']);
		for (const { choices, value } of settings)
			expect(choices.some((choice) => choice.value === value)).toBe(true);
	});

	it('drops unusable choices, and starts at the first when the theme sets no default', () => {
		const css = `/* @setting --gap "Gap" Small=2px | Broken | Evil=1px;} | Wide=9px */
/* @setting --none "Nothing" nope */`;
		expect(themeSettings(css)).toEqual([
			{
				key: '--gap',
				label: 'Gap',
				choices: [
					{ label: 'Small', value: '2px' },
					{ label: 'Wide', value: '9px' }
				],
				value: '2px'
			}
		]);
	});
});
