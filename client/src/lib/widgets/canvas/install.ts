// Whether this machine used a version before 0.0.75, for what only a new install should get.
import { earlierWidgets } from '../../core/earlierWidgets';
import type { Leaf } from '../../core/layoutTree';
import { starterWidgets } from '../../core/starterPack';
import { readString, writeString } from '../../../stores/persist';

const INSTALL = 'widgetsack.install';
/** Every version writes this as soon as it starts, so only an earlier one has it before the note below. */
const ALWAYS_THERE = '_mediaStore';

/** Note it once, before anything else is stored. */
export function noteInstall(): void {
	if (readString(INSTALL) === null)
		writeString(INSTALL, readString(ALWAYS_THERE) === null ? 'new' : 'earlier');
}

export const usedEarlier = () => readString(INSTALL) === 'earlier';

/** What the primary monitor shows until a layout is saved. */
export const firstWidgets = (): Leaf[] => (usedEarlier() ? earlierWidgets() : starterWidgets());
