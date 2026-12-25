// Apart from savedLayout.ts, which the built-in layouts load while layoutEdit.ts is still loading.
import { withoutLinks } from './layoutEdit';
import type { Library, MonitorLayout } from './layoutTree';

/** The layout with the custom widgets it uses written into it, so it works where they don't exist. */
export function standalone(monitor: MonitorLayout, library?: Library): MonitorLayout {
	return {
		...monitor,
		root: withoutLinks(monitor.root, library),
		floating: monitor.floating.map((leaf) => withoutLinks(leaf, library))
	};
}
