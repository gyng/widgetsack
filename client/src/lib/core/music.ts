// What the backend hears in the music. Mirrors `Music` in crates/telemetry/src/music.rs.

import { t } from './i18n';

export type Music = {
	/** Beats per minute, once it is steady. */
	bpm: number | null;
	/** How far along the current beat is, 0 (just now) to 1. */
	beat: number;
	/** In Hz, when one note stands out. */
	pitch: number | null;
	/** 0 to 11 is C to B major, 12 to 23 is C to B minor. */
	key: number | null;
};

const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

export const keyName = (key: number): string =>
	key < 12 ? t('{0} major', NOTES[key]) : t('{0} minor', NOTES[key - 12]);

/** The note a pitch is closest to, and how far off it is in cents (-50..50). `a4` is what it is tuned to. */
export function noteOf(hz: number, a4 = 440): { name: string; octave: number; cents: number } {
	const exact = 69 + 12 * Math.log2(hz / a4);
	const note = Math.round(exact);
	return {
		name: NOTES[((note % 12) + 12) % 12],
		octave: Math.floor(note / 12) - 1,
		cents: Math.round((exact - note) * 100)
	};
}

/** Whether a new beat began between two readings of `Music.beat`. */
export const isNewBeat = (before: number, now: number): boolean => now < before - 0.5;
