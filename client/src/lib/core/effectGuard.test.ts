import { describe, expect, it } from 'vitest';
import {
	changeBetween,
	parseOffList,
	staysTooSlow,
	tooSlow,
	trialSizes,
	turnOff,
	turnOn,
	withSample
} from './effectGuard';

describe('cost', () => {
	it('tries small sizes first and ends at the real one', () => {
		const sizes = trialSizes(1600, 900);
		expect(sizes[0]).toEqual([100, 56]);
		expect(sizes.at(-1)).toEqual([1600, 900]);
		expect(trialSizes(4, 4)[0]).toEqual([1, 1]);
	});
	it('gives up only when no recent frame was quick', () => {
		const slow = Array.from({ length: 12 }).reduce<number[]>((s) => withSample(s, 90), []);
		expect(staysTooSlow(slow)).toBe(true);
		expect(staysTooSlow(slow.slice(1))).toBe(false); // too few to say
		expect(staysTooSlow(withSample(slow, 5))).toBe(false);
		expect([tooSlow(20), tooSlow(80)]).toEqual([false, true]);
	});
});

describe('the list of effects that stay off', () => {
	it('adds, renews and removes', () => {
		const two = turnOff(turnOff({}, 'a', 'slow'), 'b', 'hung');
		expect(two).toEqual({ a: 'slow', b: 'hung' });
		expect(Object.keys(turnOff(two, 'a', 'again'))).toEqual(['b', 'a']);
		expect(turnOn(two, 'a')).toEqual({ b: 'hung' });
	});
	it('stays short and ignores junk in storage', () => {
		let off = {};
		for (let i = 0; i < 60; i++) off = turnOff(off, `h${i}`, 'slow');
		expect(Object.keys(off)).toHaveLength(50);
		expect(off).not.toHaveProperty('h0');
		expect(parseOffList({ a: 'slow', b: 4 })).toEqual({ a: 'slow' });
		for (const junk of [null, 'x', ['a']]) expect(parseOffList(junk)).toEqual({});
	});
});

it('tells how much moved between two frames', () => {
	expect(changeBetween([0, 0], [255, 0])).toBe(50);
	expect(changeBetween([], [])).toBe(0);
});
