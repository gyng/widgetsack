// Runs a drawing function no faster than the limit, and not at all once it says it is done or the page
// is hidden. The arithmetic is in core/gpuLimits.ts.
import { frameDue, sleepBefore } from '../../core/gpuLimits';

/** `draw` returns whether it has more to draw. `wake` asks for a frame, `end` stops for good. */
export function frameLoop(fps: () => number, draw: (now: number) => boolean) {
	let last = 0;
	let frame = 0;
	let timer = 0;
	let ended = false;
	const wake = () => {
		if (ended || frame || timer || document.hidden) return;
		const sleep = sleepBefore(performance.now(), last, fps());
		if (sleep > 0)
			timer = window.setTimeout(() => {
				timer = 0;
				frame = requestAnimationFrame(tick);
			}, sleep);
		else frame = requestAnimationFrame(tick);
	};
	const tick = (now: number) => {
		frame = 0;
		if (!frameDue(now, last, fps())) return wake();
		last = now;
		if (draw(now)) wake();
	};
	const end = () => {
		ended = true;
		cancelAnimationFrame(frame);
		clearTimeout(timer);
	};
	return { wake, end };
}
