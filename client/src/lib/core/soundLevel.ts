// How a level meter moves: up at once, down slowly, with a mark at the recent peak that waits before it
// falls.

export const FLOOR_DB = -60;

/** A 0..1 amplitude as its place on the meter: 0 at -60 dB, 1 at 0 dB. */
export const meterPlace = (amplitude: number): number =>
	amplitude <= 0 ? 0 : Math.min(1, Math.max(0, 1 - (20 * Math.log10(amplitude)) / FLOOR_DB));

export type MeterState = { level: number; peak: number; peakAt: number; at: number };
export const METER_START: MeterState = { level: 0, peak: 0, peakAt: 0, at: 0 };

/** Per second: a level falls 20 dB, and a peak too once it has waited. */
const FALL = 20 / -FLOOR_DB;
const PEAK_WAITS = 1500;

export function moveMeter(
	before: MeterState,
	level: number,
	peak: number,
	now: number
): MeterState {
	const fall = (FALL * Math.max(0, now - before.at)) / 1000;
	const next = { level: Math.max(meterPlace(level), before.level - fall), at: now };
	const place = meterPlace(peak);
	if (place >= before.peak) return { ...next, peak: place, peakAt: now };
	const waiting = now - before.peakAt < PEAK_WAITS;
	return {
		...next,
		peak: waiting ? before.peak : Math.max(place, before.peak - fall),
		peakAt: before.peakAt
	};
}
