// How far into a track the player is. A player says it once in a while, in its own unit; in between, a
// playing track moves on by itself. Pure.

/** The unit of the times in `TimelineModel`: 100 ns. */
export const TICKS_PER_SECOND = 10_000_000;

type Model = {
	playback: { rate: number; status: string } | null;
	timeline: { start: number; end: number; position: number; last_updated_at_ms: number } | null;
};

export type TrackTime = {
	/** Seconds from the start of the track. */
	position: number;
	/** Its length in seconds; 0 when the player doesn't say. */
	duration: number;
	playing: boolean;
};

export function trackTime(model: Model | null | undefined, now: number): TrackTime {
	const playing = model?.playback?.status === 'Playing';
	const timeline = model?.timeline;
	if (!timeline) return { position: 0, duration: 0, playing };
	const duration = Math.max(0, (timeline.end - timeline.start) / TICKS_PER_SECOND);
	const said = (timeline.position - timeline.start) / TICKS_PER_SECOND;
	const since = (now - timeline.last_updated_at_ms) / 1000;
	// Some players never say when: then what they said is all there is.
	const known = timeline.last_updated_at_ms > 0 && since > 0 && (!duration || since <= duration);
	const moved = playing && known ? since * (model.playback!.rate || 1) : 0;
	const position = Math.max(0, said + moved);
	return { position: duration ? Math.min(position, duration) : position, duration, playing };
}
