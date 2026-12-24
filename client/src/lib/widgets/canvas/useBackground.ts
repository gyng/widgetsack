// Studio's Background page: the file list, and the patch/kind/clear helpers. The spec itself lives on
// the monitor (editor model) and rides the normal commit/undo path via handleOp('setBackground').
// Showing it, in any window, is stage/useStageLook.
import { useCallback, useEffect, useState } from 'react';
import type { BackgroundKind, BackgroundSpec, MonitorLayout } from '../../core/layoutTree';
import { listWallpapers } from '../../bridge/wallpapers';
import type { LayoutOp } from '../ops';
import type { SectionId } from './studioSections';

type Deps = {
	navSection: SectionId;
	monitor: MonitorLayout;
	handleOp: (op: LayoutOp) => void;
};

export type Background = {
	/** The current monitor's background spec (undefined = none). */
	bg: BackgroundSpec | undefined;
	/** The wallpapers/ folder contents (the Background section's image/video picker). */
	wallpaperFiles: string[];
	refreshWallpapers: () => Promise<void>;
	patchBg: (patch: Partial<BackgroundSpec>) => void;
	setBgKind: (kind: BackgroundKind) => void;
	clearBg: () => void;
};

export function useBackground({ navSection, monitor, handleOp }: Deps): Background {
	const bg = monitor.background;
	// The wallpapers/ folder contents (the Background section's image/video picker). Refreshed when
	// the section opens — so a file dropped into the folder appears after a re-open or ↻.
	const [wallpaperFiles, setWallpaperFiles] = useState<string[]>([]);
	const refreshWallpapers = useCallback(async () => {
		setWallpaperFiles(await listWallpapers());
	}, []);
	useEffect(() => {
		if (navSection === 'background') void refreshWallpapers();
	}, [navSection, refreshWallpapers]);
	// Merge a patch into the current background spec (creating a default 'color' base if none yet),
	// or switch kind (which resets `src`, since a colour, a filename and a URL aren't interchangeable).
	const patchBg = useCallback(
		(patch: Partial<BackgroundSpec>) => {
			const base: BackgroundSpec = bg ?? { kind: 'color' };
			handleOp({
				op: 'setBackground',
				spec: { ...base, ...patch },
				burst: Object.keys(patch).join()
			});
		},
		[bg, handleOp]
	);
	const setBgKind = useCallback(
		(kind: BackgroundKind) => {
			handleOp({ op: 'setBackground', spec: { kind, src: bg?.kind === kind ? bg.src : '' } });
		},
		[bg, handleOp]
	);
	const clearBg = useCallback(() => handleOp({ op: 'setBackground', spec: undefined }), [handleOp]);

	return { bg, wallpaperFiles, refreshWallpapers, patchBg, setBgKind, clearBg };
}
