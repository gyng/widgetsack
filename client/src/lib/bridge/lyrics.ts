// Lyrics from the lyrics service (widgetsack/src/lyrics.rs). Call it only for someone who asked for that.
import { invoke } from '@tauri-apps/api/core';
import type { Lyrics, Song } from '../core/lyrics';
import { COMMANDS } from './contract';

/** Null: it has none for this song. Rejects when it can't be reached. */
export const songLyrics = (song: Song): Promise<Lyrics | null> =>
	invoke<Lyrics | null>(COMMANDS.songLyrics, { song });
