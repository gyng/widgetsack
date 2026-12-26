import { afterEach, expect, it, vi } from 'vitest';
import { defaultState, mediaStore, type SessionRecord } from '../../../stores/stores';
import { createTelemetryHub } from '../../core/telemetry';
import { TICKS_PER_SECOND } from '../../core/trackTime';
import { npSource } from './np-source';

vi.mock('./source', () => ({ startMediaSource: async () => {} }));

const session = (status: string) =>
	({
		session_id: 1,
		source: 'player',
		last_media_update: null,
		last_model_update: {
			Model: {
				playback: { status, rate: 1 },
				timeline: {
					start: 0,
					end: 100 * TICKS_PER_SECOND,
					position: 10 * TICKS_PER_SECOND,
					last_updated_at_ms: Date.now()
				}
			}
		}
	}) as unknown as SessionRecord;

afterEach(() => {
	mediaStore.set(defaultState);
	vi.useRealTimers();
});

it('moves the position on while a track plays, and rests otherwise', async () => {
	vi.useFakeTimers({ now: 1_800_000_000_000 });
	const hub = createTelemetryHub();
	const position = () => (hub.sensor('np.position').getSnapshot().value as { value: number }).value;
	const stop = await npSource.start(hub);
	expect(vi.getTimerCount()).toBe(0);
	const show = (status: string) =>
		mediaStore.set({ ...defaultState, sessions: { 1: session(status) } });
	show('Playing');
	expect(position()).toBe(10);
	vi.advanceTimersByTime(3000);
	expect(position()).toBe(13);
	show('Paused');
	expect(vi.getTimerCount()).toBe(0);
	show('Playing');
	stop();
	expect(vi.getTimerCount()).toBe(0);
});
