// Lyrics with a time for each line (the LRC format), and which line is sung now. Pure.
import type { WidgetMeta } from './widget';

/** What is asked for, and sent to the lyrics service. */
export type Song = { artist: string; title: string; album: string; duration: number };

/** Mirrors `Lyrics` in widgetsack/src/lyrics.rs. */
export type Lyrics = { synced: string; instrumental: boolean };

export type LyricLine = {
	/** Seconds from the start of the song. */
	at: number;
	/** '' in a pause. */
	text: string;
};

/** The lines in order. A line can be sung more than once, and so have more than one time. */
export function parseLyrics(lrc: string): LyricLine[] {
	const lines: LyricLine[] = [];
	for (const row of lrc.split(/\r?\n/)) {
		const stamps = /^\s*((?:\[\d+:\d+(?:[.:]\d+)?\]\s*)+)(.*)$/.exec(row);
		if (!stamps) continue;
		// Some have a time for each word too.
		const text = stamps[2]
			.replace(/<\d+:\d+(?:[.:]\d+)?>/g, '')
			.replace(/\s+/g, ' ')
			.trim();
		for (const [, minutes, seconds, part = '0'] of stamps[1].matchAll(
			/\[(\d+):(\d+)(?:[.:](\d+))?\]/g
		))
			lines.push({ at: Number(minutes) * 60 + Number(seconds) + Number(`0.${part}`), text });
	}
	return lines.sort((a, b) => a.at - b.at);
}

/** The line sung at `seconds`; -1 before the first. */
export function lineAt(lines: readonly LyricLine[], seconds: number): number {
	const next = lines.findIndex((line) => line.at > seconds);
	return (next < 0 ? lines.length : next) - 1;
}

/** The song to look up, or null: a video or an unnamed track has no lyrics to find, and its name is
 * nobody's business. */
export function songOf(
	media:
		| {
				title: string;
				artist: string;
				album: { title: string } | null;
				playback_type: string;
		  }
		| null
		| undefined,
	duration: number
): Song | null {
	if (!media || media.playback_type === 'Video' || media.playback_type === 'Image') return null;
	const [title, artist] = [media.title.trim(), media.artist.trim()];
	if (!title || !artist) return null;
	return { title, artist, album: media.album?.title.trim() ?? '', duration: Math.round(duration) };
}

/** For pictures of the widget. */
export const SAMPLE_LINES: LyricLine[] = [
	'Lights come on along the shore',
	'One by one, then many more',
	'And the evening hums a tune',
	'Half a whisper to the moon',
	'Till the tide is at the door'
].map((text, i) => ({ at: i * 4, text }));

export const LYRICS_META: WidgetMeta = {
	type: 'lyrics',
	label: 'Lyrics',
	category: 'Sound and media',
	description: 'The words of the song that is playing, line by line in time with the music.',
	binds: 'none',
	defaultSize: { w: 360, h: 170 },
	defaultConfig: { online: false, lines: 5, offset: 0, align: 'center' },
	configFields: [
		{
			key: 'online',
			label: 'Find lyrics online',
			kind: 'toggle',
			group: 'Data',
			help: 'sends the artist, title, album and length of each song to lrclib.net, a free lyrics service'
		},
		{
			key: 'offset',
			label: 'Show earlier or later',
			kind: 'number',
			min: -10,
			max: 10,
			step: 0.1,
			group: 'Data',
			help: 'in seconds; more than 0 shows each line later'
		},
		{
			key: 'lines',
			label: 'Lines',
			kind: 'number',
			min: 1,
			max: 15,
			step: 1,
			group: 'Appearance',
			help: 'how many to show, with the current one in the middle'
		},
		{
			key: 'align',
			label: 'Alignment',
			kind: 'select',
			options: ['left', 'center', 'right'],
			group: 'Appearance',
			help: 'where the lines are'
		}
	]
};
