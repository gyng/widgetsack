import { describe, expect, it } from 'vitest';
import { isNewBeat, keyName, noteOf } from './music';

describe('music', () => {
	it('names notes, and says how far off they are', () => {
		expect(noteOf(440)).toEqual({ name: 'A', octave: 4, cents: 0 });
		expect(noteOf(261.63)).toMatchObject({ name: 'C', octave: 4 });
		expect(noteOf(446)).toEqual({ name: 'A', octave: 4, cents: 23 });
		expect(noteOf(432, 432)).toEqual({ name: 'A', octave: 4, cents: 0 });
		expect(noteOf(7.9)).toMatchObject({ name: 'B', octave: -2 });
	});

	it('names keys', () => {
		expect([0, 11, 12, 21].map(keyName)).toEqual(['C major', 'B major', 'C minor', 'A minor']);
	});

	it('sees a beat begin, but not a small correction', () => {
		expect(isNewBeat(0.95, 0.02)).toBe(true);
		expect(isNewBeat(0.4, 0.38)).toBe(false);
		expect(isNewBeat(0.4, 0.45)).toBe(false);
	});
});
