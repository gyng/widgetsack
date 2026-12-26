// What an effect may cost, and what happens when it goes wrong. One that hung the app, or keeps losing
// the graphics card, is remembered by its hash and stays off until its source changes or the user retries
// it. One that is only slow rests for a while: a game or a login can keep the card busy.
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

export const LOST = 'The graphics card stopped drawing it.';

/** `slow`: it stayed too slow. `lost`: the browser took the graphics card away. `seen`: the user came
 * back to the page. */
export type TroubleEvent = 'slow' | 'lost';
export type Trouble = { event: TroubleEvent; at: number; until: number };
export type Verdict = { do: 'keep' } | { do: 'pause'; until: number } | { do: 'block' };

const MINUTE = 60_000;
/** Sleep, a driver reset or another app take the card away too, so the first loss is not held against it. */
const REBUILD_AFTER = 2000;
const LOST_AGAIN = MINUTE;
const REST = 5 * MINUTE;
const LONGEST_REST = 60 * MINUTE;
/** Slow spells further back than this no longer lengthen the rest. */
const FORGET_AFTER = 180 * MINUTE;
/** Coming back to the page ends a rest early, but not one that has only begun. */
const SHORTEST_REST = MINUTE / 2;

/** What to do with an effect, given its earlier trouble in this session, oldest first. */
export function judge(event: TroubleEvent | 'seen', now: number, history: Trouble[]): Verdict {
	const last = history.at(-1);
	if (event === 'seen') {
		const until = last ? Math.min(last.until, last.at + SHORTEST_REST) : 0;
		return until > now ? { do: 'pause', until } : { do: 'keep' };
	}
	// The same incident, reported by another canvas.
	if (last && now < last.until) return { do: 'pause', until: last.until };
	if (event === 'lost') {
		// Losses in a row, each soon after it was back. A driver that fails a few times in a row should be done
		// by the end of a rest; an effect that brings the card down does so again.
		let again = 0;
		let back = now;
		for (const t of [...history].reverse()) {
			if (t.event !== 'lost' || back - t.until >= LOST_AGAIN) break;
			again++;
			back = t.at;
		}
		return again > 1
			? { do: 'block' }
			: { do: 'pause', until: now + (again ? REST : REBUILD_AFTER) };
	}
	const before = history.filter((t) => t.event === 'slow' && now - t.at < FORGET_AFTER).length;
	return { do: 'pause', until: now + Math.min(LONGEST_REST, REST * 2 ** before) };
}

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
