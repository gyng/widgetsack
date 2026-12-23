// The places in Studio: an ordered list shown at the top of the left column. Pure data, so the order
// is unit-tested without React.
export type SectionId =
	| 'layouts'
	| 'widget-designer'
	| 'themes'
	| 'background'
	| 'sensors'
	| 'plugins'
	| 'sacks'
	| 'settings';

export type Section = { id: SectionId; label: string };

// The ids are stable (Ctrl+digit jumps and tests key off them); only the words follow the interface.
// Ctrl+1..8 and Ctrl+Tab index this array, so keyboard order is always the visible order.
export const SECTIONS: Section[] = [
	{ id: 'layouts', label: 'Layout' },
	{ id: 'widget-designer', label: 'My widgets' },
	{ id: 'themes', label: 'Themes' },
	{ id: 'background', label: 'Background' },
	{ id: 'sensors', label: 'Sensors' },
	{ id: 'plugins', label: 'Plugins' },
	{ id: 'sacks', label: 'Saved and shared' },
	{ id: 'settings', label: 'Settings' }
];
