import { expect, it } from 'vitest';
import { BUILTIN_THEMES } from './builtinThemes';
import { readEffect, writeEffect } from './effect';
import {
	checkThemeCss,
	describeTheme,
	effectReport,
	themeNamed,
	themeTokenEdits,
	themeToSave,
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

const source = 'vec3 look(vec2 uv, vec2 p, vec3 bg) { return bg; }';
const own = async () => 'a { color: red; }';

it('puts an effect on the default look, or in the theme it replaces', async () => {
	expect(await themeToSave({ theme: 'nord' }, [], own)).toBeNull();
	const fresh = (await themeToSave({ name: 'Haze', effect: { source, still: true } }, [], own))!;
	expect(fresh.effect).toMatchObject({ source, still: true });
	expect(fresh.css).toContain('data-fx-tone');
	const request = { name: 'night', replace: true, effect: { source } };
	const changed = (await themeToSave(request, ['Night'], own))!;
	expect(changed.name).toBe('Night');
	expect(changed.css).toContain('color: red');
	expect(
		await themeToSave({ ...request, effect: null }, ['Night'], async () => changed.css)
	).toEqual({ name: 'Night', css: 'a { color: red; }', effect: null });
	// A stylesheet that carries its own block counts too.
	const css = writeEffect('', { source });
	expect((await themeToSave({ name: 'Two', css }, [], own))!.effect).toMatchObject({ source });
	expect(describeTheme(state({ theme: 'Two', css })).effect).toMatchObject({ source });
});

it('refuses what could not work before anything is saved', async () => {
	const save = (request: object) => themeToSave({ name: 'Haze', ...request }, ['Night'], own);
	await expect(save({ effect: { source: ' ' } })).rejects.toThrow('needs a "source"');
	await expect(save({ effect: { source: `${source}\n#define A` } })).rejects.toThrow(
		'line 2: no pre'
	);
	await expect(save({ effect: { source, sensors: ['a;b'] } })).rejects.toThrow('"sensors" must be');
	await expect(save({ name: 'Night', effect: { source } })).rejects.toThrow('already exists');
	await expect(save({ css: ':root { --np-shader: custom; }' })).rejects.toThrow('no "/* @effect"');
});

it('reports what an effect costs, and what to improve', () => {
	const effect = readEffect(writeEffect('', { source, sensors: ['cpu.totel'] }))!;
	const good = { msPerFrame: 2, changePerSecond: 0.2, drawn: true };
	expect(effectReport({ ...effect, source: 'x * time', sensors: [] }, good, [])).toEqual({
		msPerFrame: 2,
		changePerSecond: 0.2,
		warnings: []
	});
	const { warnings } = effectReport(effect, { msPerFrame: 20, changePerSecond: 3, drawn: false }, [
		'cpu.total'
	]);
	expect(warnings).toEqual([
		expect.stringContaining('cpu.total'),
		expect.stringContaining('draws nothing'),
		expect.stringContaining('20 ms'),
		expect.stringContaining('too fast')
	]);
	const slow = { ...good, changePerSecond: 0 };
	const none = { ...effect, sensors: [] };
	expect(effectReport({ ...none, source: 'x * time' }, slow, []).warnings).toEqual([]);
	expect(effectReport({ ...none, source: 'x * 2.0' }, slow, []).warnings).toEqual([
		expect.stringContaining('"still": true')
	]);
	expect(() => effectReport(effect, { errors: [{ line: 4, message: 'x' }] }, [])).toThrow(
		'line 4: x'
	);
	expect(() => effectReport(effect, { refused: 'It is too slow.' }, [])).toThrow('It is too slow.');
});

it('takes a named shape of the pixel font or a blend of two', () => {
	const state = { theme: '', css: '', overrides: {}, userThemes: [] };
	const shape = (value: string) => themeTokenEdits({ options: { shape: value } }, state);
	expect(shape('20')).toEqual({ '--np-font-shape': '20' });
	expect(shape('32.5')).toEqual({ '--np-font-shape': '32.5' });
	for (const bad of ['90', '-1', 'circle']) expect(() => shape(bad)).toThrow('is not a shape');
	expect(describeTheme({ ...state, overrides: { '--np-font-shape': '30' } })).toMatchObject({
		options: { shape: { value: '30' } },
		tokens: {}
	});
});
