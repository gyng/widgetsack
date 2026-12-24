import { describe, expect, it } from 'vitest';
import { ASLEEP, awakeText } from './awake';

describe('awakeText', () => {
	const now = new Date(2026, 0, 5, 14, 0); // a Monday
	const until = (...at: [number, number, number, number, number]) => ({
		active: true,
		screen: true,
		until_ms: new Date(...at).getTime()
	});

	it('says whether it is on, and until when', () => {
		expect(awakeText(ASLEEP, now)).toBe('Off');
		expect(awakeText({ active: true, screen: false, until_ms: null }, now)).toBe('On');
		expect(awakeText(until(2026, 0, 5, 15, 30), now, 'en-GB')).toBe('Until 15:30');
		expect(awakeText(until(2026, 0, 6, 1, 0), now, 'en-GB')).toMatch(/^Until Tue.* 0?1:00$/);
	});
});
