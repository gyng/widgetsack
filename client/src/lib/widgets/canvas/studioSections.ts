// The studio's title-bar tabs: an ordered list of sections (the panel area below shows the selected
// section's panel). Pure data so the order and the stub flags are unit-tested without React.
export type SectionId =
	| 'layouts'
	| 'widget-designer'
	| 'sensors'
	| 'plugins'
	| 'themes'
	| 'background'
	| 'sacks'
	| 'saved-layouts'
	| 'settings';

export type Section = {
	id: SectionId;
	label: string; // full name (accessible name; the tooltip when it differs from `short`)
	short: string; // compact label shown in the title bar
	/** Optional tooltip that adds to the label (e.g. what a "sack" is). Overrides the default. */
	title?: string;
	group: 'main' | 'foot'; // `foot` always comes last (Settings)
	stub?: boolean; // not yet a real panel
};

// The ids are stable (e2e + Ctrl+digit jumps key off them); only the user-facing words follow the
// shared vocabulary: "custom widget" (the designer), "Background", "Share" (sacks = your exports),
// "Presets" (saved layouts).
export const SECTIONS: Section[] = [
	{ id: 'layouts', label: 'Layout', short: 'Layout', group: 'main' },
	{
		id: 'widget-designer',
		label: 'Widget builder',
		short: 'Build',
		group: 'main'
	},
	{ id: 'sensors', label: 'Sensors', short: 'Sensors', group: 'main' },
	{ id: 'plugins', label: 'Plugins', short: 'Plugins', group: 'main' },
	{ id: 'themes', label: 'Themes', short: 'Themes', group: 'main' },
	// The per-monitor full-screen background layer.
	{ id: 'background', label: 'Background', short: 'Background', group: 'main' },
	// Sacks: export your widgets + theme as a shareable bundle, import someone else's.
	{
		id: 'sacks',
		label: 'Share',
		short: 'Share',
		title: 'Sacks — export/import',
		group: 'main'
	},
	// Presets (saved layout profiles: save the current monitor's arrangement, load it back).
	{ id: 'saved-layouts', label: 'Saved layouts', short: 'Saved', group: 'main' },
	// Shortcut remaps moved into Settings → Shortcuts; Settings is the sole foot item now.
	{ id: 'settings', label: 'Settings', short: 'Settings', group: 'foot' }
];

// The sections in the exact top-to-bottom order the NavRail renders them: the `main` group first,
// then the `foot` group after the spacer. Keyboard section-jump (Ctrl+1..8) and Next/Prev cycle index
// THIS, so the numeric/cycle order always tracks the visible rail even if the two groups are
// reordered independently (a unit test pins this to the rail order).
export const RAIL_ORDER: Section[] = [
	...SECTIONS.filter((s) => s.group === 'main'),
	...SECTIONS.filter((s) => s.group === 'foot')
];
