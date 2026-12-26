// The media session that the media widgets show: the one that plays, by the user's order of apps.
import { useEffect, useMemo } from 'react';
import { useStore } from '../../../stores/createStore';
import { mediaStore, type SessionRecord } from '../../../stores/stores';
import { filterIgnored, sortSessionsByPriority } from './priority';
import { startMediaSource } from './source';

export function useActiveSession(): SessionRecord | undefined {
	useEffect(() => {
		void startMediaSource();
	}, []);
	const { sessions, ignoreList, sourcePriority } = useStore(mediaStore);
	return useMemo(
		() => sortSessionsByPriority(filterIgnored(sessions, ignoreList), sourcePriority).at(0),
		[sessions, ignoreList, sourcePriority]
	);
}
