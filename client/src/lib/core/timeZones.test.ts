import { describe, expect, it } from 'vitest';
import { formatClock } from './format';
import { cityList, resolveZone, wallClock, worldTimes, zoneOffset } from './timeZones';

const NOON = new Date('2026-06-08T12:00:00.250Z');

describe('resolveZone', () => {
	it('knows cities, other names for them, and time zones', () => {
		expect(resolveZone('Tokyo')).toBe('Asia/Tokyo');
		expect(resolveZone(' new york ')).toBe('America/New_York');
		expect(resolveZone('San Francisco')).toBe('America/Los_Angeles');
		expect(resolveZone('Europe/Paris')).toBe('Europe/Paris');
		expect(resolveZone('UTC')).toBe('UTC');
	});
	it('has none for a place it does not know', () => {
		expect(resolveZone('')).toBeNull();
		expect(resolveZone('Atlantis')).toBeNull();
		expect(resolveZone('Nowhere/Atlantis')).toBeNull();
	});
});

describe('wallClock', () => {
	it('reads as the time there, daylight saving included', () => {
		expect(zoneOffset(NOON.getTime(), 'Asia/Tokyo')).toBe(9 * 3_600_000);
		expect(formatClock(NOON, 'HH:mm', 'en', 'Asia/Kolkata')).toBe('17:30');
		expect(formatClock(NOON, 'HH:mm', 'en', 'Europe/London')).toBe('13:00');
		expect(formatClock(new Date('2026-01-08T12:00:00Z'), 'HH:mm', 'en', 'Europe/London')).toBe(
			'12:00'
		);
		expect(wallClock(NOON, 'Asia/Tokyo').getUTCMilliseconds()).toBe(250);
	});
	it('is this computer’s time without a zone', () => {
		const local = new Date(2026, 5, 8, 13, 37);
		expect(wallClock(local).getUTCHours()).toBe(13);
	});
});

describe('worldTimes', () => {
	it('says which places are on another day, and how far ahead', () => {
		const late = new Date(2026, 5, 8, 23, 30);
		const [ahead, behind, unknown] = worldTimes(
			'Pacific/Kiritimati, Pacific/Pago_Pago; Atlantis,',
			late
		);
		expect(ahead).toMatchObject({ name: 'Kiritimati', day: 'Tomorrow' });
		expect(ahead.ahead).toMatch(/^\+[\d.]+ h$/);
		expect(behind.name).toBe('Pago Pago');
		expect(behind.ahead).toMatch(/^−[\d.]+ h$/);
		expect(unknown).toEqual({ name: 'Atlantis', zone: null, day: '', ahead: '' });
		expect(worldTimes('Pacific/Pago_Pago', new Date(2026, 5, 8, 0, 5))[0].day).toBe('Yesterday');
	});
	it('says so when it is the same time', () => {
		const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
		expect(worldTimes(here.includes('/') ? here : 'UTC', NOON)[0].ahead).toBe('Same time');
	});
});

it('reads a list of places however it is separated', () => {
	expect(cityList('London, New York;\n Asia/Tokyo ,')).toEqual([
		'London',
		'New York',
		'Asia/Tokyo'
	]);
});
