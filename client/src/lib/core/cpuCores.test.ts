import { expect, it } from 'vitest';
import { coreHistories } from './cpuCores';

it('averages the threads of a core, lined up at the newest sample', () => {
	const threads = [[9, 10, 20], [30, 40], [5], [7]];
	expect(coreHistories(threads, [0, 0, 1, 2])).toEqual([[20, 30], [5], [7]]);
});

it('shows threads when the map is missing or does not match', () => {
	const threads = [[1], [2]];
	expect(coreHistories(threads, null)).toBe(threads);
	expect(coreHistories(threads, [0])).toBe(threads);
});
