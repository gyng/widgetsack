import { afterEach, expect, it, vi } from 'vitest';
import {
	frameTime,
	isShown,
	nextScroll,
	playScroll,
	scrollAt,
	pixelScrollOffset
} from './scrollClock';
import { sparklinePoints } from './sparklineMath';

it('preserves the position of recorded points across early, on-time and late arrivals', () => {
	for (const arrival of [900, 1000, 1150]) {
		const clock = nextScroll(null, 0);
		const before = sparklinePoints([10, 20], 100, 50, 0, 100, 2, scrollAt(clock, arrival))[1];
		const next = nextScroll(clock, arrival);
		const after = sparklinePoints([20, 30], 100, 50, 0, 100, 2, scrollAt(next, arrival))[0];
		expect(after).toEqual(before);
		expect(scrollAt(next, arrival + 500)).toBeGreaterThan(next.phase);
		expect(scrollAt(next, arrival + 1000)).toBe(1);
	}
});

it('resets changed series and tolerates paused or backwards clocks', () => {
	expect(nextScroll({ at: 0, phase: 0.5, samples: 4 }, 100, false)).toEqual({
		at: 100,
		phase: 0,
		samples: 0
	});
	expect(scrollAt({ at: 100, phase: -0.1, samples: 0 }, 0)).toBe(-0.1);
	expect(nextScroll({ at: 100, phase: -2, samples: 0 }, 100).phase).toBe(-1);
});

it('recovers counters retained by a development hot reload instead of drawing NaN coordinates', () => {
	for (const clock of [
		{ at: 0, phase: 0 },
		{ at: 0, phase: 0, samples: NaN }
	]) {
		expect(pixelScrollOffset(clock, 0.5, 2.2)).toBe(-1);
		expect(nextScroll(clock, 500).samples).toBe(1);
	}
});

it('moves narrow core traces by whole physical pixels without changing alignment on a sample boundary', () => {
	const slot = 2.2;
	let clock = nextScroll(null, 0);
	let previous = 10 * slot;
	for (const now of [100, 300, 600, 900]) {
		const x = 10 * slot + pixelScrollOffset(clock, scrollAt(clock, now), slot);
		expect(x - previous).toBeCloseTo(Math.round(x - previous));
		previous = x;
	}
	clock = nextScroll(clock, 900);
	const after = 9 * slot + pixelScrollOffset(clock, scrollAt(clock, 900), slot);
	expect(after).toBeCloseTo(previous);
	const next = 9 * slot + pixelScrollOffset(clock, scrollAt(clock, 1100), slot);
	expect(next - after).toBeCloseTo(Math.round(next - after));
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('keeps a frame until the picture has moved', () => {
	expect(frameTime(2, 4)).toBe(125);
	expect(frameTime(100, 1)).toBeLessThan(17);
	// Nothing to see, or almost: once for each sample.
	expect(frameTime(0, 4)).toBe(1000);
	expect(frameTime(0.1, 4)).toBe(1000);
});

it('lets graphs of different widths change in the same frames', () => {
	const waits = [2.3, 2.5, 3.1, 4.9, 9].map((slot) => frameTime(slot, 4));
	expect(waits).toEqual([125, 125, 125, 62.5, 31.25]);
	// Never more than half a pixel at once.
	for (const slot of [0.4, 1.9, 2.3, 7])
		expect((slot * frameTime(slot, 4)) / 1000).toBeLessThan(0.5);
});

const paints = (wait: number, stopAt?: number) => {
	vi.useFakeTimers();
	vi.stubGlobal('requestAnimationFrame', (step: FrameRequestCallback) =>
		setTimeout(() => step(performance.now()), 16)
	);
	vi.stubGlobal('cancelAnimationFrame', clearTimeout);
	const phases: number[] = [];
	const stop = playScroll(
		nextScroll(null, performance.now()),
		() => wait,
		(p) => phases.push(p)
	);
	vi.advanceTimersByTime(stopAt ?? 1500);
	stop();
	vi.advanceTimersByTime(1500);
	return phases;
};

it('paints a slow graph a few times a second and a fast one every frame, to the end', () => {
	const slow = paints(125);
	expect(slow.length).toBeGreaterThan(6);
	expect(slow.length).toBeLessThan(11);
	expect(slow.at(-1)).toBe(1);
	expect(paints(10).length).toBeGreaterThan(50);
});

it('stops painting when told, whether it waits or animates', () => {
	expect(paints(125, 300).length).toBeLessThan(5);
	expect(paints(10, 300).at(-1)).toBeLessThan(0.5);
});

/** When a graph paints whose sample arrives at `from`, on a screen that refreshes every `refresh` ms. */
function beats(wait: number, from: number, refresh = 16) {
	vi.useFakeTimers({ now: 0 });
	vi.stubGlobal('requestAnimationFrame', (step: FrameRequestCallback) => {
		// The frame that is asked for is the next one, and it says when the screen began it.
		const next = refresh - (performance.now() % refresh);
		const began = performance.now() + next;
		return setTimeout(() => step(began), next);
	});
	vi.stubGlobal('cancelAnimationFrame', clearTimeout);
	vi.advanceTimersByTime(from);
	const at: number[] = [];
	const phases: number[] = [];
	const stop = playScroll(
		nextScroll(null, performance.now()),
		() => wait,
		(phase) => {
			at.push(performance.now());
			phases.push(phase);
		}
	);
	vi.advanceTimersByTime(1100);
	stop();
	return { at, phases };
}

it.each([0, 140, 600, 995])('keeps to the beat and ends in time from %i ms on', (from) => {
	for (const wait of [62.5, 125, 250, 1000]) {
		const { at, phases } = beats(wait, from);
		const gaps = at.slice(1).map((time, i) => time - at[i]!);
		expect(Math.max(...gaps)).toBeLessThanOrEqual(wait + 32);
		// The first one, one for each beat, and the end.
		expect(at.length).toBeLessThanOrEqual(1000 / wait + 2);
		expect(phases.at(-1)).toBe(1);
		expect(at.at(-1)! - from).toBeLessThan(1040);
	}
});

it('does not draw more often because the screen is faster', () => {
	expect(beats(15.625, 0, 4).at.length).toBeLessThanOrEqual(66);
	expect(beats(15.625, 0, 16).at.length).toBeGreaterThan(55);
});

it('counts a frame that began just before its beat as the one for it', () => {
	vi.useFakeTimers({ now: 0 });
	vi.stubGlobal('requestAnimationFrame', (step: FrameRequestCallback) =>
		setTimeout(() => step(performance.now() - 12), 4)
	);
	vi.stubGlobal('cancelAnimationFrame', clearTimeout);
	const paint = vi.fn();
	const stop = playScroll(nextScroll(null, 0), () => 125, paint);
	vi.advanceTimersByTime(990);
	stop();
	expect(paint).toHaveBeenCalledTimes(8);
});

it('takes a graph for shown where that cannot be told', () => {
	expect(isShown(null)).toBe(true);
	expect(isShown({} as HTMLCanvasElement)).toBe(true);
	const checkVisibility = vi.fn(() => false);
	expect(isShown({ checkVisibility } as unknown as HTMLCanvasElement)).toBe(false);
});
