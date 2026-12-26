// Container (AGENTS.md §6) for Lyrics: finds the lyrics of the song that plays, and wakes at each line.
import { useEffect, useMemo, useState } from 'react';
import { songLyrics } from '../bridge/lyrics';
import { liveModel } from '../components/NowPlaying/priority';
import { useActiveSession } from '../components/NowPlaying/useActiveSession';
import { lineAt, parseLyrics, SAMPLE_LINES, songOf, type Lyrics } from '../core/lyrics';
import { trackTime } from '../core/trackTime';
import LyricsView from './meters/Lyrics';
import SetupLink from './meters/SetupLink';

type Props = {
	online?: boolean;
	lines?: number;
	offset?: number;
	align?: string;
	previewMode?: boolean;
};

/** After the service could not be reached. */
const RETRY_MS = 60_000;

type Answer = { key: string; lyrics: Lyrics | null | 'failed' };

export default function LyricsHost({
	online = false,
	lines: count,
	offset = 0,
	align,
	previewMode = false
}: Props) {
	const session = useActiveSession();
	const media = session?.last_media_update?.Media[0];
	const model = liveModel(session);
	const { duration, playing } = trackTime(model, 0);
	const song = songOf(media?.media, duration);
	// The song as text, so that a new position is not a new song. Also null when nothing may be asked.
	const key = online && !previewMode && song ? JSON.stringify(song) : null;

	const [answer, setAnswer] = useState<Answer | null>(null);
	const [attempt, setAttempt] = useState(0);
	useEffect(() => {
		if (key === null) return;
		let current = true;
		let retry: ReturnType<typeof setTimeout> | undefined;
		songLyrics(JSON.parse(key)).then(
			(lyrics) => current && setAnswer({ key, lyrics }),
			() => {
				if (!current) return;
				setAnswer({ key, lyrics: 'failed' });
				retry = setTimeout(() => setAttempt((n) => n + 1), RETRY_MS);
			}
		);
		return () => {
			current = false;
			clearTimeout(retry);
		};
	}, [key, attempt]);

	const found = answer?.key === key ? answer?.lyrics : undefined;
	const synced = found && found !== 'failed' ? found.synced : '';
	const lines = useMemo(() => parseLyrics(synced), [synced]);

	const [current, setCurrent] = useState(-1);
	useEffect(() => {
		if (!lines.length) return;
		let timer: ReturnType<typeof setTimeout>;
		const follow = () => {
			const at = trackTime(model, Date.now()).position - offset;
			const line = lineAt(lines, at);
			setCurrent(line);
			const next = lines[line + 1];
			// A little late rather than early, which would find the same line again.
			if (playing && next)
				timer = setTimeout(follow, ((next.at - at) / (model!.playback!.rate || 1)) * 1000 + 5);
		};
		follow();
		return () => clearTimeout(timer);
	}, [lines, model, offset, playing]);

	if (previewMode)
		return <LyricsView lines={SAMPLE_LINES} current={2} count={count} align={align} />;
	const notice = !online ? (
		<SetupLink>Turn on “Find lyrics online”</SetupLink>
	) : !song ? (
		'No song playing'
	) : found === undefined ? (
		''
	) : found === 'failed' ? (
		'Lyrics are unavailable. Check your connection.'
	) : found?.instrumental ? (
		'♪ Instrumental'
	) : (
		'No timed lyrics for this song'
	);
	return <LyricsView lines={lines} current={current} notice={notice} count={count} align={align} />;
}
