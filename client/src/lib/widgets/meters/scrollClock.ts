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
const SLOW = 30;

/** How long a frame can stay, in ms: until the picture moved by about one of `perPixel` steps. A graph
 * of a minute moves a pixel or two each second, and a frame for every refresh of the screen would mostly
 * draw the same again, on a window as large as the monitor. It is a second split in halves, so that
 * graphs of different widths change together: each time any of them does, all of the window is put
 * together again. A step can be up to twice as long for that. */
export const frameTime = (slot: number, perPixel: number): number =>
	slot > 0 ? Math.min(1000, 1000 / 2 ** Math.floor(Math.log2(slot * perPixel))) : 1000;

/** False for a graph that is there but not shown: in a hidden container, or behind a page of Studio.
 * It looks again with each sample. */
export const isShown = (canvas: HTMLCanvasElement | null): boolean =>
	canvas?.checkVisibility?.({ visibilityProperty: true }) ?? true;

/** Paint each step until the next sample is due. Returns what stops it. */
export function playScroll(
	clock: ScrollClock,
	every: () => number,
	paint: (phase: number) => void
): () => void {
	let frame = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const end = clock.at + 1000;
	/** The beat that the next frame is for. */
	let due = 0;
	const step = (now: number, waited: boolean) => {
		// A fast screen has frames between the beats too.
		if (!waited && now < due - 1) return ask(false);
		// `now` is when the screen began the frame, so after waiting often just before the beat.
		const at = Math.max(now, due);
		const phase = scrollAt(clock, at);
		paint(phase);
		if (phase >= 1) return;
		const wait = every();
		// On shared beats, so that graphs side by side change in the same frame of the screen.
		due = Math.min(at + wait - (at % wait), end);
		if (wait > SLOW) timer = setTimeout(() => ask(true), due - now);
		else ask(false);
	};
	const ask = (waited: boolean) => {
		frame = requestAnimationFrame((now) => step(now, waited));
	};
	step(performance.now(), true);
	return () => {
		cancelAnimationFrame(frame);
		clearTimeout(timer);
	};
}
