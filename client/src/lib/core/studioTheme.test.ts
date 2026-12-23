import { expect, it } from 'vitest';
import { BUILTIN_THEMES } from './builtinThemes';
import {
	checkThemeCss,
	describeTheme,
	themeNamed,
	themeTokenEdits,
	type ThemeState
} from './studioTheme';

const state = (more: Partial<ThemeState> = {}): ThemeState => ({
	theme: 'builtin:vectorscope',
	css: BUILTIN_THEMES.find((t) => t.id === 'vectorscope')!.css!,
	overrides: {},
	userThemes: ['Night'],
	...more
});

it('describes the theme with every choice and only the loose tokens', () => {
	const size = themeTokenEdits({ options: { size: 'large' } }, state());
	const theme = describeTheme(
		state({ overrides: { ...size, '--np-accent': 'red', '--scope-fade': '9s' } })
	);
	expect(theme.theme).toBe('vectorscope');
	expect(theme.options.size).toMatchObject({ value: 'large' });
	expect(theme.settings.find((s) => s.label === 'Persistence')).toMatchObject({ value: 'custom' });
	expect(theme.tokens).toEqual({ '--np-accent': 'red' });
	expect(describeTheme(state({ theme: '' })).theme).toBe('hairline');
	expect(describeTheme(state({ theme: 'Night' })).theme).toBe('Night');
	const persistence = describeTheme(state()).settings.find((s) => s.label === 'Persistence');
	expect(persistence!.choices).toContain(persistence!.value);
});

it('finds a theme by id or name', () => {
	expect(themeNamed('default', [])).toBe('');
	expect(themeNamed('night', ['Night'])).toBe('Night');
	expect(themeNamed('Vectorscope', [])).toBe('builtin:vectorscope');
	expect(themeNamed('builtin:vectorscope', [])).toBe('builtin:vectorscope');
	expect(() => themeNamed('vectrscope', [])).toThrow('Did you mean "vectorscope"');
});

it('turns choices into tokens and explains what cannot be chosen', () => {
	const edits = themeTokenEdits(
		{
			options: { font: 'mono' },
			settings: { persistence: 'long' },
			tokens: { '--np-accent': 'red' }
		},
		state()
	);
	expect(edits).toMatchObject({ '--np-accent': 'red', '--scope-fade': '2s' });
	expect(Object.keys(edits).length).toBeGreaterThan(2);
	const edit = (request: object) => () => themeTokenEdits(request, state());
	expect(edit({ options: { fnt: 'mono' } })).toThrow('no option "fnt"');
	expect(edit({ options: { font: 'comic' } })).toThrow('not a font');
	expect(edit({ options: { font: '' } })).not.toThrow();
	expect(edit({ settings: { Zoom: '1' } })).toThrow('It has: Glow, Persistence');
	expect(edit({ settings: { Glow: 'Huge' } })).toThrow('Glow must be one of Off');
	expect(edit({ tokens: { accent: 'red' } })).toThrow('"tokens" has a bad entry');
	expect(() =>
		themeTokenEdits({ settings: { Glow: 'Off' } }, state({ theme: 'Night', css: '' }))
	).toThrow('It has: none');
});

it('checks a stylesheet before it is saved, and never overwrites without being told', () => {
	const css = ':root { --np-accent: red; }';
	expect(checkThemeCss({ css, name: ' Dusk ' }, ['Night'])).toBe('Dusk');
	expect(() => checkThemeCss({ css }, [])).toThrow('"name"');
	expect(() => checkThemeCss({ css, name: '../x' }, [])).toThrow('"name"');
	expect(() => checkThemeCss({ css: '@import "https://x.y/z.css";', name: 'A' }, [])).toThrow(
		'"css"'
	);
	expect(() => checkThemeCss({ css, name: 'night' }, ['Night'])).toThrow('already exists');
	expect(checkThemeCss({ css, name: 'night', replace: true }, ['Night'])).toBe('Night');
});
