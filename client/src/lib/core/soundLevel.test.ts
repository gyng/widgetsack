import { describe, expect, it } from 'vitest';
import { METER_START, meterPlace, moveMeter } from './soundLevel';

describe('a level meter', () => {
	it('runs from -60 dB to 0 dB', () => {
		expect([0, 0.0001, 1, 2].map(meterPlace)).toEqual([0, 0, 1, 1]);
		expect(meterPlace(0.0316)).toBeCloseTo(0.5, 2);
	});

	it('rises at once, falls slowly, and holds its peak for a while', () => {
		const loud = moveMeter(METER_START, 0.5, 1, 1000);
		expect(loud).toMatchObject({ level: meterPlace(0.5), peak: 1 });
		const soon = moveMeter(loud, 0, 0, 1500);
		expect(soon.level).toBeCloseTo(loud.level - 1 / 6, 5);
		expect(soon.peak).toBe(1);
		const later = moveMeter(soon, 0, 0, 3000);
		expect(later.peak).toBeCloseTo(0.5, 5);
		expect(moveMeter(later, 0, 0, 60_000)).toMatchObject({ level: 0, peak: 0 });
	});
});
