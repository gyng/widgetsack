import { describe, expect, it } from 'vitest';
import { WELCOME_SETS } from './welcome';

describe('sets to start from', () => {
	it.each(WELCOME_SETS.filter(({ id }) => id !== 'empty'))('$name has widgets', ({ make }) => {
		expect(make(false).floating.length).toBeGreaterThan(0);
	});

	it('gives new ids each time, so a set can be picked again', () => {
		const ids = () => WELCOME_SETS[2].make(false).floating.map(({ id }) => id);
		expect(ids()).not.toEqual(ids());
	});

	it('leaves out what a Mac cannot do', () => {
		const desktop = WELCOME_SETS.find(({ id }) => id === 'desktop')!;
		expect(desktop.make(true).floating.length).toBeLessThan(desktop.make(false).floating.length);
	});

	it('can start empty', () => {
		const empty = WELCOME_SETS.find(({ id }) => id === 'empty')!;
		expect(empty.make(false).floating).toEqual([]);
	});
});
