import { describe, it, expect } from 'vitest';
import {
	displayValue,
	filterOptions,
	optionFor,
	typedValue,
	type SelectOption
} from './selectOptions';

const OPTS: SelectOption[] = [
	{ value: 'cpu.total', label: 'CPU total', hint: 'cpu.total' },
	{ value: 'mem.used', label: 'Memory used', hint: 'mem.used' },
	{ value: 'ha.light.kitchen', label: 'Kitchen Light' }
];

describe('filterOptions', () => {
	it('returns every option (in order) for a blank query', () => {
		expect(filterOptions(OPTS, '')).toEqual(OPTS);
		expect(filterOptions(OPTS, '   ')).toEqual(OPTS);
	});

	it('matches the label case-insensitively', () => {
		expect(filterOptions(OPTS, 'kitchen').map((o) => o.value)).toEqual(['ha.light.kitchen']);
	});

	it('matches the value/id', () => {
		expect(filterOptions(OPTS, 'mem.').map((o) => o.value)).toEqual(['mem.used']);
	});
});

describe('optionFor', () => {
	it('finds the option by value, else null', () => {
		expect(optionFor(OPTS, 'mem.used')?.label).toBe('Memory used');
		expect(optionFor(OPTS, 'nope')).toBeNull();
	});
});

describe('displayValue', () => {
	it('shows the raw value in free-text (allowCustom) mode', () => {
		expect(displayValue(OPTS, 'cpu.total', true)).toBe('cpu.total');
		expect(displayValue(OPTS, 'typed.custom.id', true)).toBe('typed.custom.id');
	});

	it('shows the matched label otherwise (empty when unmatched)', () => {
		expect(displayValue(OPTS, 'cpu.total', false)).toBe('CPU total');
		expect(displayValue(OPTS, 'nope', false)).toBe('');
	});

	it('shows names, and what is not listed as it is, where text counts once it is finished', () => {
		expect(displayValue(OPTS, 'cpu.total', true, false)).toBe('CPU total');
		expect(displayValue(OPTS, 'my.sensor', true, false)).toBe('my.sensor');
	});
});

it('reads typed text as an id, a name, or itself', () => {
	expect(typedValue(OPTS, ' cpu.total ')).toBe('cpu.total');
	expect(typedValue(OPTS, 'CPU total')).toBe('cpu.total');
	expect(typedValue(OPTS, 'cpu TOTAL')).toBe('cpu.total');
	expect(typedValue(OPTS, 'my.sensor')).toBe('my.sensor');
	expect(typedValue(OPTS, 'cpu.to')).toBe('cpu.to');
	expect(typedValue(OPTS, 'nothing like it')).toBe('nothing like it');
	expect(typedValue(OPTS, '')).toBe('');
	expect(typedValue(OPTS, 'cpu')).toBeNull();
});

it('finds an option by its other words, from their start', () => {
	const options = [{ value: 'mem', label: 'Memory', words: 'ram usage' }];
	expect(filterOptions(options, 'RA')).toHaveLength(1);
	expect(filterOptions(options, 'sage')).toHaveLength(0);
});
