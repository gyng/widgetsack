import { describe, expect, it } from 'vitest';
import { pictureAt, pictures, slideMs } from './slideshow';

describe('slideshow', () => {
	it('shows pictures only', () => {
		expect(pictures(['a.PNG', 'b.mp4', 'c.jpeg', 'notes.txt'])).toEqual(['a.PNG', 'c.jpeg']);
	});

	it('goes through the pictures in order, and starts over', () => {
		const at = (turn: number) => pictureAt(['a', 'b', 'c'], turn * 1000 + 5, 1000, false);
		expect([0, 1, 2, 3].map(at)).toEqual(['a', 'b', 'c', 'a']);
		expect(pictureAt([], 0, 1000, true)).toBe('');
	});

	it('shuffles each round, and still shows every picture once', () => {
		const names = ['a', 'b', 'c', 'd', 'e', 'f'];
		const round = (n: number) =>
			names.map((_, i) => pictureAt(names, (n * names.length + i) * 1000, 1000, true));
		const rounds = [0, 1, 2, 3].map(round);
		for (const shown of rounds) expect([...shown].sort()).toEqual(names);
		expect(new Set(rounds.map(String)).size).toBeGreaterThan(1);
		expect(round(2)).toEqual(rounds[2]);
	});

	it('gives every picture a turn in each place of a round', () => {
		const names = ['a', 'b', 'c', 'd'];
		const start = 150_000_000 * names.length * 3000; // in 2027
		for (const place of [0, 1, 2, 3]) {
			const shown = Array.from({ length: 40 }, (_, round) =>
				pictureAt(names, start + (round * names.length + place) * 3000, 3000, true)
			);
			expect([...new Set(shown)].sort()).toEqual(names);
		}
	});

	it('keeps a sensible pace', () => {
		expect([slideMs(60), slideMs(0.1), slideMs(''), slideMs(1e9)]).toEqual([
			60_000, 3000, 30_000, 86_400_000
		]);
	});
});
