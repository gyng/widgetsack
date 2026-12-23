// The two limits every GPU theme keeps to (Settings: frame rate and resolution), and the pacing and
// canvas sizes that follow from them. Pure: the canvases and timers are in widgets/shader/.

export const GPU_FPS: readonly number[] = [10, 15, 30, 60];
export const GPU_SCALES: readonly number[] = [1, 0.75, 0.5, 0.25];
/** `fps` = most frames per second, `scale` = share of the screen's own resolution, per side. */
export type GpuLimits = { fps: number; scale: number };
export const GPU_DEFAULTS: GpuLimits = { fps: 30, scale: 0.75 };

/** Stored preferences are only text on disk: anything that is not one of the choices is the default. */
export const gpuFpsOf = (raw: unknown): number =>
	GPU_FPS.includes(raw as number) ? (raw as number) : GPU_DEFAULTS.fps;
export const gpuScaleOf = (raw: unknown): number =>
	GPU_SCALES.includes(raw as number) ? (raw as number) : GPU_DEFAULTS.scale;

/** The scale an effect is drawn at. A still one costs nothing between changes, so it is drawn at full
 * sharpness unless the user asked for less than the default. */
export const effectScale = (scale: number, still: boolean): number =>
	still && scale === GPU_DEFAULTS.scale ? 1 : scale;

/** Never draw more than this many pixels across; beyond it only the GPU can tell. */
const MAX_WIDTH = 2560;

/** The canvas pixels for a box of `w` × `h` CSS pixels, and `ratio`, how many of them make one. */
export function drawSize(
	w: number,
	h: number,
	pixelRatio: number,
	scale: number
): { w: number; h: number; ratio: number } {
	const ratio = Math.min(pixelRatio || 1, MAX_WIDTH / w) * scale;
	return {
		w: Math.max(1, Math.round(w * ratio)),
		h: Math.max(1, Math.round(h * ratio)),
		ratio
	};
}

/** Whether the next frame may be drawn. Half a display frame of slack, or 60 fps would drop to 30 on a
 * slightly early callback. */
export const frameDue = (now: number, last: number, fps: number): boolean =>
	now - last >= 1000 / fps - 4;

/** How long to sleep before asking the browser for a frame, in ms. Asking on every display refresh only
 * to skip most of them would keep the page awake; waking a little early still catches the right one. */
export function sleepBefore(now: number, last: number, fps: number): number {
	const left = last + 1000 / fps - now;
	return left > 20 ? left - 12 : 0;
}
