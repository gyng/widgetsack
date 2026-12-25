import { expect, it } from 'vitest';
import {
	aboutBuiltin,
	BUILTIN_LAYOUT_NAMES,
	builtinLayout,
	isBuiltinLayout,
	plainName
} from './builtinLayouts';
import { unpackLayout } from './savedLayout';

it('offers every set with widgets, then the one from before them', () => {
	expect(BUILTIN_LAYOUT_NAMES.map(plainName)).toEqual([
		'Starter',
		'Desktop',
		'Work',
		'Gaming',
		'Home',
		'Minimal',
		'Local desktop (legacy)'
	]);
	for (const name of BUILTIN_LAYOUT_NAMES) {
		expect(isBuiltinLayout(name)).toBe(true);
		expect(aboutBuiltin(name)).toBeTruthy();
		expect(unpackLayout(builtinLayout(name)!)).not.toBeNull();
	}
});

it('knows nothing of a layout someone saved', () => {
	expect(isBuiltinLayout('Mine')).toBe(false);
	expect(aboutBuiltin('Mine')).toBeUndefined();
	expect(builtinLayout('Mine')).toBeNull();
	expect(plainName('Mine')).toBe('Mine');
});
