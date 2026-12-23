import { describe, expect, it } from 'vitest';
import { drawSize, effectScale, frameDue, gpuFpsOf, gpuScaleOf, sleepBefore } from './gpuLimits';

describe('stored limits', () => {
	it('keeps a listed choice and turns anything else into the default', () => {
		expect([gpuFpsOf(10), gpuFpsOf(60)]).toEqual([10, 60]);
		expect([gpuScaleOf(1), gpuScaleOf(0.25)]).toEqual([1, 0.25]);
		for (const junk of [undefined, null, 0, -30, 1000, '30', NaN, {}]) {
			expect(gpuFpsOf(junk)).toBe(30);
			expect(gpuScaleOf(junk)).toBe(0.75);
		}
	});
});

describe('canvas size', () => {
	it('is full for a still effect, unless the user went below the default', () => {
		expect([effectScale(0.75, true), effectScale(0.75, false)]).toEqual([1, 0.75]);
		expect([effectScale(0.5, true), effectScale(1, false)]).toEqual([0.5, 1]);
	});
	it('follows the screen resolution and the chosen share of it', () => {
		expect(drawSize(1000, 500, 2, 0.75)).toEqual({ w: 1500, h: 750, ratio: 1.5 });
		expect(drawSize(1000, 500, 0, 1)).toEqual({ w: 1000, h: 500, ratio: 1 });
	});
	it('stops at 2560 pixels across, then takes the share, and never reaches zero', () => {
		expect(drawSize(3840, 2160, 2, 0.5)).toMatchObject({ w: 1280, h: 720 });
		expect(drawSize(1, 1, 1, 0.25)).toMatchObject({ w: 1, h: 1 });
	});
});

describe('frame pacing', () => {
	/** Frames drawn in one second on a display that refreshes `hz` times. */
	const drawn = (hz: number, fps: number) => {
		let [count, last, asked] = [0, 0, 0];
		for (let i = 1; i <= hz; i++) {
			const now = (i * 1000) / hz;
			if (now < last + sleepBefore(last, last, fps)) continue; // still asleep
			asked++;
			if (!frameDue(now, last, fps)) continue;
			count++;
			last = now;
		}
		return { count, asked };
	};
	it.each([
		[60, 60, 60],
		[60, 30, 30],
		[60, 15, 15],
		[60, 10, 10],
		[120, 30, 30]
	])('on a %i Hz display a limit of %i draws %i frames a second', (hz, fps, frames) => {
		expect(drawn(hz, fps).count).toBe(frames);
	});
	it('sleeps through the refreshes it would skip', () => {
		expect(drawn(60, 10).asked).toBe(10);
		expect(sleepBefore(0, 0, 60)).toBe(0);
	});
});
