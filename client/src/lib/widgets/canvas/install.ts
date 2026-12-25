// Whether this machine used a version before 0.0.75, for what only a new install should get.
import { earlierWidgets } from '../../core/earlierWidgets';
import type { Leaf } from '../../core/layoutTree';
import { starterWidgets } from '../../core/starterPack';
import { readString, writeString } from '../../../stores/persist';
import { OVERLAY_PREF_DEFAULTS, readOverlayPrefs, writeOverlayPrefs } from './overlayPrefs';

const INSTALL = 'widgetsack.install';
/** Every version writes this as soon as it starts, so only an earlier one has it before the note below. */
const ALWAYS_THERE = '_mediaStore';

/** Note it once, before anything else is stored. */
export function noteInstall(): void {
	if (readString(INSTALL) !== null) return;
	const earlier = readString(ALWAYS_THERE) !== null;
	writeString(INSTALL, earlier ? 'earlier' : 'new');
	// Written down, so that everyone who has a version from before keeps the layer they have.
	if (!earlier && readOverlayPrefs() === OVERLAY_PREF_DEFAULTS)
		writeOverlayPrefs({ ...OVERLAY_PREF_DEFAULTS, overlayLayer: 'desktop' });
}

export const usedEarlier = () => readString(INSTALL) === 'earlier';

/** What the primary monitor shows until a layout is saved. */
export const firstWidgets = (): Leaf[] => (usedEarlier() ? earlierWidgets() : starterWidgets());
