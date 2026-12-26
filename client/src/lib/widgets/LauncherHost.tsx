// Container (AGENTS.md §6) for the App Launcher: finds the icons of what it opens.
import { useMemo } from 'react';
import { launcherItems, SAMPLE_ITEMS } from '../core/launcher';
import type { ControlEvent } from './meterProps';
import Launcher from './meters/Launcher';
import { useAppIcons } from './useAppIcons';

type Props = {
	items?: unknown;
	size?: number;
	labels?: boolean;
	cols?: number;
	previewMode?: boolean;
	onControl?: (e: ControlEvent) => void;
};

// Drawn here, as the real ones belong to the apps of this computer. In the order of SAMPLE_ITEMS.
const SAMPLE_ICONS = Object.fromEntries(
	[
		['#e8a53a', 'M12 17h9l3 4h12v14H12z'],
		['#d8527c', 'M20 14l14-3v18a4 4 0 1 1-3-4V17l-8 2v13a4 4 0 1 1-3-4z'],
		['#3f8fd2', 'M10 35l9-13 6 8 4-5 9 10zM31 13a4 4 0 1 1 0 8 4 4 0 0 1 0-8z'],
		[
			'#6b5bd0',
			'M16 17h16a7 7 0 0 1 7 9l-2 6c-1 3-4 3-6 0l-1-2H18l-1 2c-2 3-5 3-6 0l-2-6a7 7 0 0 1 7-9z'
		]
	].map(([color, path], i) => [
		SAMPLE_ITEMS[i].target,
		`data:image/svg+xml,${encodeURIComponent(
			`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect x="2" y="2" width="44" height="44" rx="10" fill="${color}"/><path d="${path}" fill="#fff"/></svg>`
		)}`
	])
);

export default function LauncherHost({ items, previewMode = false, ...look }: Props) {
	const list = useMemo(() => launcherItems(items), [items]);
	const icons = useAppIcons(list.map((item) => item.target));
	return previewMode && !list.length ? (
		<Launcher {...look} items={SAMPLE_ITEMS} icons={SAMPLE_ICONS} />
	) : (
		<Launcher {...look} items={list} icons={icons} />
	);
}
