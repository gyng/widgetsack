import { expect, it } from 'vitest';
import { optionLabel, selectOptions, sentence, textOf } from './text';

it('shows a duration by name while keeping its seconds', () => {
	expect(
		selectOptions({
			kind: 'select',
			key: 'time',
			label: 'Time',
			options: ['auto', '6'],
			optionLabels: { 6: 'Long' }
		})
	).toEqual([
		{ value: 'auto', label: 'Auto' },
		{ value: '6', label: 'Long' }
	]);
});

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
