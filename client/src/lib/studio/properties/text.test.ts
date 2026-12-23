import { expect, it } from 'vitest';
import { optionLabel, sentence, textOf } from './text';

it('writes names in sentence case and keeps abbreviations upper case', () => {
	expect(['max', 'cpu load', 'url', 'identity', 'Label', ''].map(sentence)).toEqual([
		'Max',
		'CPU load',
		'URL',
		'Identity',
		'Label',
		''
	]);
});

it('changes an option only when it is plain words, not a code', () => {
	expect(['compact', 'btt', 'mm:ss', 'no-referrer', 'ab'].map(optionLabel)).toEqual([
		'Compact',
		'btt',
		'mm:ss',
		'no-referrer',
		'ab'
	]);
});

it('shows an unset value as empty', () => {
	expect([undefined, null, 0, false].map(textOf)).toEqual(['', '', '0', 'false']);
});
