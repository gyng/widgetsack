// What an effect may cost, and which ones are kept off. An effect that hung the graphics card, or stays
// far too slow, is remembered by its hash and stays off until its source changes or the user retries it.
// Pure; the measuring and the storage are in widgets/shader/.

/** Aim for this many ms per frame; an agent is told when its effect takes more. */
export const GOOD_MS = 8;
/** An ambient effect changes at most this share of the picture in a second, in percent. */
export const MAX_CHANGE = 0.5;
/** Keep one off that never gets below this. */
const TOO_SLOW_MS = 33;
/** Stop trying one out at a size where a single frame takes this long. */
export const GIVE_UP_MS = 150;
const SAMPLES = 8;

/** The sizes to try an effect at, each four times the pixels of the last, so a very slow one is caught
 * while a frame is still short. */
export const trialSizes = (w: number, h: number): [number, number][] =>
	[16, 8, 4, 2, 1].map((by) => [Math.max(1, Math.round(w / by)), Math.max(1, Math.round(h / by))]);

/** The last frame times with a new one. */
export const withSample = (samples: number[], ms: number): number[] =>
	[...samples, ms].slice(-SAMPLES);
/** Whether every recent frame was too slow. One quick frame means the card was only busy elsewhere. */
export const staysTooSlow = (samples: number[]): boolean =>
	samples.length === SAMPLES && Math.min(...samples) > TOO_SLOW_MS;
export const tooSlow = (ms: number): boolean => ms > TOO_SLOW_MS;

/** Why each effect is off, by hash. */
export type OffList = Record<string, string>;
export const parseOffList = (raw: unknown): OffList =>
	raw && typeof raw === 'object' && !Array.isArray(raw)
		? Object.fromEntries(
				Object.entries(raw).filter(
					(entry): entry is [string, string] => typeof entry[1] === 'string'
				)
			)
		: {};
/** Oldest first; the list stays short because an edited effect never comes back to its old hash. */
export const turnOff = (off: OffList, hash: string, why: string): OffList =>
	Object.fromEntries(
		[...Object.entries(off).filter(([key]) => key !== hash), [hash, why]].slice(-50)
	);
export const turnOn = (off: OffList, hash: string): OffList =>
	Object.fromEntries(Object.entries(off).filter(([key]) => key !== hash));

/** How much of the picture changes from one frame to a later one, in percent. Both are RGBA bytes. */
export function changeBetween(a: ArrayLike<number>, b: ArrayLike<number>): number {
	let sum = 0;
	for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
	return a.length ? (sum / a.length / 255) * 100 : 0;
}
