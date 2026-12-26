import { describe, expect, it } from 'vitest';
import {
	changeBetween,
	judge,
	parseOffList,
	staysTooSlow,
	tooSlow,
	trialSizes,
	turnOff,
	turnOn,
	withSample,
	type Trouble,
	type TroubleEvent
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

describe('trouble', () => {
	const MIN = 60_000;
	/** Report each event at its minute, the way the app does, and return the last verdict. */
	const after = (...events: [TroubleEvent, number][]) => {
		const history: Trouble[] = [];
		let verdict = judge('seen', 0, history);
		for (const [event, minute] of events) {
			const at = minute * MIN;
			verdict = judge(event, at, history);
			if (verdict.do === 'pause') history.push({ event, at, until: verdict.until });
		}
		return { verdict, history };
	};
	const rest = (...events: [TroubleEvent, number][]) => {
		const { verdict } = after(...events);
		return verdict.do === 'pause' ? verdict.until / MIN - events.at(-1)![1] : verdict.do;
	};

	it('never blocks a slow effect, but rests it longer each time', () => {
		expect(rest(['slow', 0])).toBe(5);
		expect(rest(['slow', 0], ['slow', 6])).toBe(10);
		expect(rest(['slow', 0], ['slow', 6], ['slow', 17], ['slow', 38], ['slow', 80])).toBe(60);
		expect(rest(['slow', 0], ['slow', 200])).toBe(5); // long ago
	});
	it('rebuilds after a loss, rests after another and blocks after a third in a row', () => {
		expect(after(['lost', 0]).verdict).toEqual({ do: 'pause', until: 2000 });
		expect(rest(['lost', 0], ['lost', 0.5])).toBe(5);
		expect(rest(['lost', 0], ['lost', 0.5], ['lost', 6])).toBe('block');
		// It ran for longer than a minute in between, so the count starts over.
		expect(after(['lost', 0], ['lost', 0.5], ['lost', 7]).verdict.do).toBe('pause');
		expect(after(['lost', 0], ['lost', 5]).verdict.do).toBe('pause');
		expect(after(['slow', 0], ['lost', 5.1]).verdict.do).toBe('pause');
	});
	it('takes two canvases that fail together for one incident', () => {
		expect(after(['lost', 0], ['lost', 0.001]).verdict).toEqual({ do: 'pause', until: 2000 });
		expect(after(['slow', 0], ['slow', 0.02]).verdict).toEqual({ do: 'pause', until: 5 * MIN });
	});
	it('ends a rest when the user comes back, unless it has only begun', () => {
		const { history } = after(['slow', 0]);
		expect(judge('seen', 10_000, history)).toEqual({ do: 'pause', until: 30_000 });
		expect(judge('seen', 40_000, history)).toEqual({ do: 'keep' });
		expect(judge('seen', 0, [])).toEqual({ do: 'keep' });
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
