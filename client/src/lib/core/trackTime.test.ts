import { expect, it } from 'vitest';
import { TICKS_PER_SECOND, trackTime } from './trackTime';

const NOW = 1_800_000_000_000;
const model = (
	position: number,
	ago: number,
	over: { status?: string; rate?: number; end?: number }
) => ({
	playback: { status: over.status ?? 'Playing', rate: over.rate ?? 1 },
	timeline: {
		start: 0,
		end: (over.end ?? 200) * TICKS_PER_SECOND,
		position: position * TICKS_PER_SECOND,
		last_updated_at_ms: NOW - ago * 1000
	}
});

it.each([
	['moves on while it plays', model(60, 4, {}), 64],
	['at the speed of the player', model(60, 4, { rate: 1.5 }), 66],
	['at normal speed when the player says 0', model(60, 4, { rate: 0 }), 64],
	['not while it is paused', model(60, 4, { status: 'Paused' }), 60],
	['not past the end', model(198, 4, {}), 200],
	['not by a time that cannot be', model(60, 9999, {}), 60],
	['nor by one in the future', model(60, -5, {}), 60],
	['also when the length is unknown', model(60, 4, { end: 0 }), 64]
])('%s', (_name, given, position) => {
	expect(trackTime(given, NOW).position).toBeCloseTo(position);
});

it('measures from where the track starts', () => {
	const given = model(60, 0, {});
	given.timeline.start = 10 * TICKS_PER_SECOND;
	expect(trackTime(given, NOW)).toEqual({ position: 50, duration: 190, playing: true });
});

it('knows nothing without a player', () => {
	const none = { position: 0, duration: 0, playing: false };
	expect(trackTime(undefined, NOW)).toEqual(none);
	expect(trackTime({ playback: null, timeline: null }, NOW)).toEqual(none);
});
