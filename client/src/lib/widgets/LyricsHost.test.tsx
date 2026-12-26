import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defaultState, mediaStore, type SessionRecord } from '../../stores/stores';
import { TICKS_PER_SECOND } from '../core/trackTime';
import LyricsHost from './LyricsHost';

const invoke = vi.hoisted(() => vi.fn<(command: string, args?: unknown) => Promise<unknown>>());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }));

const LRC = '[00:01]first\n[00:05]second\n[00:06]\n[00:09]third';
let answer: () => Promise<unknown>;
const asked = () => invoke.mock.calls.filter(([command]) => command === 'song_lyrics');
const session = (
	at: number,
	over: { title?: string; type?: string; status?: string; rate?: number } = {}
) => {
	const model = {
		source: 'player',
		media: {
			title: over.title ?? 'Song',
			artist: 'Band',
			album: null,
			genres: [],
			subtitle: '',
			track_number: null,
			playback_type: over.type ?? 'Music'
		},
		playback: {
			status: over.status ?? 'Playing',
			rate: over.rate ?? 1,
			shuffle: false,
			auto_repeat: 'None'
		},
		timeline: {
			start: 0,
			end: 100 * TICKS_PER_SECOND,
			position: at * TICKS_PER_SECOND,
			last_updated_at_ms: Date.now()
		}
	};
	return {
		session_id: 1,
		source: 'player',
		timestamp_created: null,
		timestamp_updated: null,
		last_media_update: { Media: [model, null] },
		last_model_update: { Model: model }
	} as unknown as SessionRecord;
};
const play = (record: SessionRecord | null) =>
	act(async () => mediaStore.set({ ...defaultState, sessions: record ? { 1: record } : {} }));
const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const now = (root: HTMLElement) => root.querySelector('[data-part="current"]')?.textContent;

beforeEach(() => {
	vi.useFakeTimers();
	invoke.mockReset();
	answer = () => Promise.resolve({ synced: LRC, instrumental: false });
	invoke.mockImplementation((command) =>
		command === 'song_lyrics' ? answer() : Promise.resolve({ sessions: {} })
	);
});
afterEach(() => {
	mediaStore.set(defaultState);
	vi.useRealTimers();
});

it('asks nobody until it is turned on', async () => {
	await play(session(0));
	const { rerender } = render(<LyricsHost />);
	await later(0);
	await play(session(0));
	expect(screen.getByText(/Turn on “Find lyrics online”/)).toBeVisible();
	expect(asked()).toEqual([]);
	rerender(<LyricsHost online />);
	await later(0);
	expect(asked()).toEqual([
		['song_lyrics', { song: { artist: 'Band', title: 'Song', album: '', duration: 100 } }]
	]);
});

it('follows the song, a seek and a pause', async () => {
	const { container } = render(<LyricsHost online />);
	await later(0);
	await play(session(0));
	await later(0);
	expect(now(container)).toBe('');
	await later(1100);
	expect(now(container)).toBe('first');
	await later(4000);
	expect(now(container)).toBe('second');
	await later(1000);
	expect(now(container)).toBe('♪');
	await play(session(9.5));
	expect(now(container)).toBe('third');
	await play(session(2, { status: 'Paused' }));
	await later(20_000);
	expect(now(container)).toBe('first');
	expect(asked()).toHaveLength(1);
});

it('follows a player that gives no speed', async () => {
	const { container } = render(<LyricsHost online />);
	await later(0);
	await play(session(0, { rate: 0 }));
	await later(1100);
	expect(now(container)).toBe('first');
});

it('shows lines later by the time that is set', async () => {
	const { container } = render(<LyricsHost online offset={2} />);
	await later(0);
	await play(session(1.5));
	await later(1000);
	expect(now(container)).toBe('');
	await later(600);
	expect(now(container)).toBe('first');
});

it('says why there are no lines, and asks again when the service was unreachable', async () => {
	render(<LyricsHost online />);
	await later(0);
	expect(screen.getByText('No song playing')).toBeVisible();
	await play(session(0, { type: 'Video' }));
	expect(screen.getByText('No song playing')).toBeVisible();
	answer = () => Promise.resolve(null);
	await play(session(0));
	expect(screen.getByText(/No timed lyrics/)).toBeVisible();
	answer = () => Promise.resolve({ synced: '', instrumental: true });
	await play(session(0, { title: 'Other' }));
	expect(screen.getByText(/Instrumental/)).toBeVisible();
	answer = () => Promise.reject('offline');
	await play(session(0, { title: 'Third' }));
	expect(screen.getByText(/unavailable/)).toBeVisible();
	answer = () => Promise.resolve({ synced: '[00:00]back', instrumental: false });
	await later(60_000);
	expect(screen.getByText('back')).toBeVisible();
});

it('ignores an answer for an earlier song', async () => {
	const { container } = render(<LyricsHost online />);
	await later(0);
	for (const settle of ['resolve', 'reject'] as const) {
		let done = () => {};
		answer = () =>
			new Promise((resolve, reject) => {
				done = () => (settle === 'resolve' ? resolve(null) : reject('no'));
			});
		await play(session(2, { title: `Slow ${settle}` }));
		expect(container.querySelector('[data-part="notice"]')).toHaveTextContent(/^$/);
		answer = () => Promise.resolve({ synced: LRC, instrumental: false });
		await play(session(2, { title: `Next ${settle}` }));
		await act(async () => done());
		expect(now(container)).toBe('first');
	}
});

it('shows a sample in pictures', async () => {
	const { container } = render(<LyricsHost online previewMode lines={3} />);
	await later(0);
	expect(now(container)).toBe('And the evening hums a tune');
	expect(asked()).toEqual([]);
});
