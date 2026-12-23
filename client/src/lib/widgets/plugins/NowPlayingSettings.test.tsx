import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

// Stub the Tauri-backed media source; resolve a known MediaCaps for an active source so the
// capabilities grid renders, and null for no source (mirrors the off-Windows / no-session case).
vi.mock('../../components/NowPlaying/source', () => ({
	startMediaSource: () => undefined,
	getMediaCapabilities: vi.fn((source?: string) =>
		Promise.resolve(
			source
				? {
						play: true,
						pause: true,
						playpause: true,
						stop: false,
						next: true,
						previous: true,
						shuffle: false,
						repeat: false,
						seek: true
					}
				: null
		)
	)
}));
vi.mock('../../overlay', () => ({ copyToClipboard: vi.fn(() => Promise.resolve(true)) }));

import NowPlayingSettings from './NowPlayingSettings';
import { defaultState, mediaStore, type SessionRecord } from '../../../stores/stores';
import { copyToClipboard } from '../../overlay';
import { getMediaCapabilities } from '../../components/NowPlaying/source';

const session = (source: string, title: string): SessionRecord => ({
	session_id: 1,
	source,
	timestamp_created: null,
	timestamp_updated: null,
	last_media_update: {
		Media: [
			{
				source,
				playback: {
					auto_repeat: 'None',
					rate: 1,
					shuffle: false,
					status: 'Playing',
					type: 'Music'
				},
				timeline: { start: 0, end: 100, position: 25, last_updated_at_ms: 0 },
				media: {
					album: null,
					artist: 'A',
					genres: [],
					playback_type: 'Music',
					subtitle: '',
					title,
					track_number: null
				}
			},
			null
		]
	},
	last_model_update: { Model: { playback: null, timeline: null, media: null, source: '' } }
});

// Opens one of the form's nested sections.
const open = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
	vi.clearAllMocks();
	// Most tests do not exercise capabilities. Keep that effect pending so it cannot update after a
	// synchronous assertion; the one capabilities test opts into a resolved result and awaits it.
	vi.mocked(getMediaCapabilities).mockImplementation(() => new Promise(() => undefined));
	mediaStore.set({
		...defaultState,
		sourcePriority: '',
		ignoreList: 'blocked',
		sessions: { 1: session('spotify.exe', 'Track'), 2: session('blocked.exe', 'Nope') }
	});
});

describe('NowPlayingSettings', () => {
	it('renders the editable lists + the live bindable-sensor values', async () => {
		vi.mocked(getMediaCapabilities).mockResolvedValue({
			play: true,
			pause: true,
			playpause: true,
			stop: false,
			next: true,
			previous: true,
			shuffle: false,
			repeat: false,
			seek: true
		});
		const { getByText, findByText } = render(<NowPlayingSettings />);
		expect(getByText('Showing spotify.exe')).toBeVisible();
		open(/^Sensors/);
		// np.* live values reflect the active (non-ignored) session.
		expect(getByText('np.title')).toBeTruthy();
		expect(getByText('Track')).toBeTruthy();
		expect(getByText('np.progress')).toBeTruthy();
		// The supported controls appear once the (mocked) query resolves.
		expect(
			await findByText('This app supports: play, pause, playpause, next, previous, seek.')
		).toBeVisible();
		expect(getByText('Not supported: stop, shuffle, repeat.')).toBeVisible();
	});

	it('normalizes list input to lowercase on blur (not per keystroke)', () => {
		render(<NowPlayingSettings />);
		open(/^Edit as text/);
		const ignore = screen.getByLabelText('Ignore list, one id per line');
		fireEvent.change(ignore, { target: { value: 'FooBar2000' } });
		expect(mediaStore.getSnapshot().ignoreList).toBe('FooBar2000'); // raw until blur
		fireEvent.blur(ignore);
		expect(mediaStore.getSnapshot().ignoreList).toBe('foobar2000');
	});

	it('disables the Ignore button for an already-ignored source', () => {
		const { getByLabelText } = render(<NowPlayingSettings />);
		expect(
			(getByLabelText('Add blocked.exe to the ignore list') as HTMLButtonElement).disabled
		).toBe(true);
		expect(
			(getByLabelText('Add spotify.exe to the ignore list') as HTMLButtonElement).disabled
		).toBe(false);
	});

	it('requires two clicks to reset (guards against an accidental wipe)', () => {
		mediaStore.set({ ...mediaStore.getSnapshot(), sourcePriority: 'zzz' });
		render(<NowPlayingSettings />);
		const reset = screen.getByRole('button', { name: 'Reset both lists' });
		fireEvent.click(reset);
		expect(mediaStore.getSnapshot().sourcePriority).toBe('zzz'); // armed, not yet reset
		fireEvent.click(reset);
		expect(mediaStore.getSnapshot().sourcePriority).toBe(defaultState.sourcePriority);
	});

	it('removes an ignore entry via its Remove action', () => {
		const { getByLabelText } = render(<NowPlayingSettings />); // beforeEach: ignoreList = 'blocked'
		fireEvent.click(getByLabelText('Remove blocked from the ignore list'));
		expect(mediaStore.getSnapshot().ignoreList).toBe('');
	});

	it('reorders the priority list with the Up action', () => {
		mediaStore.set({ ...mediaStore.getSnapshot(), sourcePriority: 'a\nb\nc' });
		const { getByLabelText } = render(<NowPlayingSettings />);
		fireEvent.click(getByLabelText('Move b up'));
		expect(mediaStore.getSnapshot().sourcePriority).toBe('b\na\nc');
	});

	it('says which list entries are running, and that empty lists hold nothing', () => {
		mediaStore.set({ ...mediaStore.getSnapshot(), sourcePriority: 'spotify\ngone' });
		const { getByText, rerender } = render(<NowPlayingSettings />);
		expect(getByText('spotify').closest('li')).toHaveTextContent('Running');
		expect(getByText('gone').closest('li')).not.toHaveTextContent('Running');
		expect(getByText('blocked').closest('li')).toHaveTextContent('Running');
		act(() =>
			mediaStore.set({
				...mediaStore.getSnapshot(),
				sourcePriority: '',
				ignoreList: 'gone'
			})
		);
		rerender(<NowPlayingSettings />);
		expect(getByText('None. The most recently active app shows.')).toBeVisible();
		expect(getByText('gone').closest('li')).not.toHaveTextContent('Running');
		act(() => mediaStore.set({ ...mediaStore.getSnapshot(), ignoreList: '' }));
		expect(getByText('None.')).toBeVisible();
	});

	it.each([true, false])(
		'names the controls when all are supported or none are: %s',
		async (on) => {
			vi.mocked(getMediaCapabilities).mockResolvedValue({
				play: on,
				pause: on,
				playpause: on,
				stop: on,
				next: on,
				previous: on,
				shuffle: on,
				repeat: on,
				seek: on
			});
			render(<NowPlayingSettings />);
			open(/^Sensors/);
			expect(screen.getByText('This app’s controls are unknown.')).toBeVisible();
			const all = 'play, pause, playpause, stop, next, previous, shuffle, repeat, seek';
			expect(
				await screen.findByText(`This app supports: ${on ? all : 'no controls'}.`)
			).toBeVisible();
			if (on) expect(screen.queryByText(/Not supported/)).toBeNull();
			else expect(screen.getByText(`Not supported: ${all}.`)).toBeVisible();
		}
	);

	it('ignores a capabilities result that resolves after unmount', async () => {
		let resolveCaps!: (value: Awaited<ReturnType<typeof getMediaCapabilities>>) => void;
		vi.mocked(getMediaCapabilities).mockImplementationOnce(
			() => new Promise((resolve) => (resolveCaps = resolve))
		);
		const { unmount } = render(<NowPlayingSettings />);
		unmount();
		await act(async () => resolveCaps(null));
	});

	it('formats a fractional scalar sensor to one decimal place', () => {
		// position 1 / end 3 → progress 33.333… → np.progress reads "33.3" (the toFixed(1) arm).
		// The timeline is read from the LIVE model update (the one play/pause/seek moves), so set it there.
		const s = session('spotify.exe', 'Track');
		const model = s.last_model_update!.Model;
		model.timeline = { start: 0, end: 3, position: 1, last_updated_at_ms: 0 };
		mediaStore.set({ ...defaultState, sourcePriority: '', ignoreList: '', sessions: { 1: s } });
		render(<NowPlayingSettings />);
		open(/^Sensors/);
		expect(screen.getByRole('button', { name: 'Copy sensor id np.progress' })).toHaveTextContent(
			'33.3'
		);
	});

	it('reorders the priority list by drag-and-drop', () => {
		mediaStore.set({ ...mediaStore.getSnapshot(), sourcePriority: 'a\nb\nc' });
		const { container } = render(<NowPlayingSettings />);
		const rows = container.querySelectorAll('ul[aria-label="Source priority order"] li');
		// Drag the first row (a) onto the third (c).
		fireEvent.dragStart(rows[0]);
		fireEvent.dragOver(rows[2]);
		fireEvent.drop(rows[2]);
		expect(mediaStore.getSnapshot().sourcePriority).toBe('b\nc\na');
	});

	it('ignores a drop onto the same row (no reorder)', () => {
		mediaStore.set({ ...mediaStore.getSnapshot(), sourcePriority: 'a\nb\nc' });
		const { container } = render(<NowPlayingSettings />);
		const rows = container.querySelectorAll('ul[aria-label="Source priority order"] li');
		fireEvent.dragStart(rows[1]);
		fireEvent.dragOver(rows[1]);
		fireEvent.drop(rows[1]); // same index → early return, list unchanged
		fireEvent.dragEnd(rows[1]); // clears the recorded drag origin (rows stay attached here)
		expect(mediaStore.getSnapshot().sourcePriority).toBe('a\nb\nc');
	});

	it('does nothing on a drop without a recorded drag origin', () => {
		mediaStore.set({ ...mediaStore.getSnapshot(), sourcePriority: 'a\nb\nc' });
		const { container } = render(<NowPlayingSettings />);
		const rows = container.querySelectorAll('ul[aria-label="Source priority order"] li');
		fireEvent.drop(rows[2]); // dragIndex.current is null → early return
		expect(mediaStore.getSnapshot().sourcePriority).toBe('a\nb\nc');
	});

	it('moves a priority entry down and removes one', () => {
		mediaStore.set({ ...mediaStore.getSnapshot(), sourcePriority: 'a\nb\nc' });
		const { getByLabelText } = render(<NowPlayingSettings />);
		fireEvent.click(getByLabelText('Move a down'));
		expect(mediaStore.getSnapshot().sourcePriority).toBe('b\na\nc');
		fireEvent.click(getByLabelText('Remove a from priority'));
		expect(mediaStore.getSnapshot().sourcePriority).toBe('b\nc');
	});

	it('edits the priority list as text and normalizes on blur', () => {
		mediaStore.set({ ...mediaStore.getSnapshot(), sourcePriority: 'a' });
		render(<NowPlayingSettings />);
		open(/^Edit as text/);
		const priority = screen.getByLabelText('Source priority list, one id per line');
		fireEvent.change(priority, { target: { value: 'X\nY' } });
		expect(mediaStore.getSnapshot().sourcePriority).toBe('X\nY'); // raw until blur
		fireEvent.blur(priority);
		expect(mediaStore.getSnapshot().sourcePriority).toBe('x\ny');
	});

	it('quick-adds a detected source to the priority and ignore lists', () => {
		mediaStore.set({ ...mediaStore.getSnapshot(), sourcePriority: '', ignoreList: '' });
		const { getByLabelText } = render(<NowPlayingSettings />);
		fireEvent.click(getByLabelText('Add spotify.exe to the priority list'));
		expect(mediaStore.getSnapshot().sourcePriority).toBe('spotify.exe');
		fireEvent.click(getByLabelText('Add spotify.exe to the ignore list'));
		expect(mediaStore.getSnapshot().ignoreList).toContain('spotify.exe');
	});

	it('says which detected app is showing and which is ignored', () => {
		const { getByLabelText } = render(<NowPlayingSettings />); // spotify.exe is the active session
		const rows = getByLabelText('Detected media sources').querySelectorAll('li');
		expect(rows[0]).toHaveTextContent(/spotify\.exe.*Showing/);
		expect(rows[1]).toHaveTextContent(/blocked\.exe.*Ignored/);
	});

	it('copies a live sensor id to the clipboard', () => {
		const { getByLabelText } = render(<NowPlayingSettings />);
		open(/^Sensors/);
		fireEvent.click(getByLabelText('Copy sensor id np.title'));
		expect(copyToClipboard).toHaveBeenCalledWith('np.title');
	});

	it('shows the empty-state hint when no media source is detected', () => {
		mediaStore.set({ ...defaultState, sourcePriority: '', ignoreList: '', sessions: {} });
		const { getByText } = render(<NowPlayingSettings />);
		expect(getByText(/Nothing is playing/)).toBeTruthy();
	});

	it('auto-disarms the two-step reset after 3s (an abandoned first click does not linger)', () => {
		vi.useFakeTimers();
		try {
			mediaStore.set({ ...mediaStore.getSnapshot(), sourcePriority: 'zzz' });
			render(<NowPlayingSettings />);
			const reset = screen.getByRole('button', { name: 'Reset both lists' });
			fireEvent.click(reset);
			expect(reset.textContent).toContain('Click again to reset');
			act(() => {
				vi.advanceTimersByTime(3000); // the arm window lapses
			});
			expect(reset.textContent).toContain('Reset both lists');
			// A click after the lapse only re-arms — it must NOT reset.
			fireEvent.click(reset);
			expect(mediaStore.getSnapshot().sourcePriority).toBe('zzz');
		} finally {
			vi.useRealTimers();
		}
	});

	it('tolerates a session record with no source field (treated as sourceless)', () => {
		// A malformed/legacy record whose `source` is missing entirely — the detected-source
		// derivations must fall back to '' and skip it rather than crash.
		const { source: _drop, ...noSource } = session('x.exe', 'T');
		void _drop;
		mediaStore.set({
			...defaultState,
			sourcePriority: 'x',
			ignoreList: '',
			sessions: { 1: noSource as SessionRecord }
		});
		const { getByText } = render(<NowPlayingSettings />);
		// Nothing detected (the record has no source) → the empty-state hint renders.
		expect(getByText(/Nothing is playing/)).toBeTruthy();
	});
});
