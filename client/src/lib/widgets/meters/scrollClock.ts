export type ScrollClock = { at: number; phase: number; samples?: number };

// Fast Refresh preserves refs created by earlier code; never let an old counter blank the canvas.
const sampleCount = (clock: ScrollClock): number =>
	Number.isFinite(clock.samples) ? Number(clock.samples) : 0;

/** A continuous horizontal phase; an early sample starts just outside the right edge. */
export function scrollAt(clock: ScrollClock, now: number): number {
	const elapsed = Math.max(0, now - clock.at) / 1000;
	return Math.min(1, clock.phase + elapsed * (1 - clock.phase));
}

export function nextScroll(clock: ScrollClock | null, now: number, sameSeries = true): ScrollClock {
	return {
		at: now,
		phase: clock && sameSeries ? Math.max(-1, scrollAt(clock, now) - 1) : 0,
		samples: clock && sameSeries ? sampleCount(clock) + 1 : 0
	};
}

/** Quantize the camera, not each sample's local offset. The absolute sample index keeps
 * antialiasing identical when a fractional-width slot crosses a telemetry boundary. */
export function pixelScrollOffset(clock: ScrollClock, phase: number, slot: number): number {
	const samples = sampleCount(clock);
	return samples * slot - Math.round((samples + phase) * slot);
}

/** From two frames of a 60 Hz screen on, waiting beats asking for every frame. */
const SLOW = 33;

/** How long a frame can stay, in ms: until the picture moved by one of `perPixel` steps. A graph of a
 * minute moves a pixel or two each second, and a frame for every refresh of the screen would mostly
 * draw the same again, on a window as large as the monitor. */
export const frameTime = (slot: number, perPixel: number): number =>
	slot > 0 ? 1000 / (slot * perPixel) : 0;

/** Paint each step until the next sample is due. Returns what stops it. */
export function playScroll(
	clock: ScrollClock,
	every: () => number,
	paint: (phase: number) => void
): () => void {
	let frame = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const step = (now: number) => {
		const phase = scrollAt(clock, now);
		paint(phase);
		if (phase >= 1) return;
		const wait = every();
		// On shared beats, so that graphs side by side change in the same frame of the screen.
		if (wait > SLOW) timer = setTimeout(ask, wait - (now % wait));
		else ask();
	};
	const ask = () => {
		frame = requestAnimationFrame(step);
	};
	step(performance.now());
	return () => {
		cancelAnimationFrame(frame);
		clearTimeout(timer);
	};
}
