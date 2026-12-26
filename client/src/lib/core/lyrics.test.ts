import { expect, it } from 'vitest';
import { lineAt, parseLyrics, songOf } from './lyrics';

it('reads the lines with their times, in order', () => {
	expect(
		parseLyrics(
			'[ar:Someone]\n[00:12.50]One  two\r\n[01:02.345] <01:02.3>Word <01:03.1>by word\n[00:05]\nno time\n[00:30.1][00:20:25] Again'
		)
	).toEqual([
		{ at: 5, text: '' },
		{ at: 12.5, text: 'One two' },
		{ at: 20.25, text: 'Again' },
		{ at: 30.1, text: 'Again' },
		{ at: 62.345, text: 'Word by word' }
	]);
	expect(parseLyrics('')).toEqual([]);
});

it('finds the line that is sung', () => {
	const lines = parseLyrics('[00:05]a\n[00:10]b');
	expect([0, 5, 9.9, 10, 99].map((at) => lineAt(lines, at))).toEqual([-1, 0, 0, 1, 1]);
});

it('asks about songs only', () => {
	const media = { title: ' Song ', artist: 'Band', album: { title: 'LP' }, playback_type: 'Music' };
	const song = { title: 'Song', artist: 'Band', album: 'LP', duration: 200 };
	expect(songOf(media, 200.4)).toEqual(song);
	expect(songOf({ ...media, playback_type: 'Unknown', album: null }, 0)).toEqual({
		...song,
		album: '',
		duration: 0
	});
	for (const other of [
		null,
		{ ...media, playback_type: 'Video' },
		{ ...media, playback_type: 'Image' },
		{ ...media, title: ' ' },
		{ ...media, artist: '' }
	])
		expect(songOf(other, 200)).toBeNull();
});
