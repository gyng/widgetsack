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
	| 'inbox'
	| 'mcp'
	| 'settings';

/** `gap`: starts a new group: what you build, how it looks, what feeds it, what is kept. `foot`: at the bottom of the column. */
export type Section = { id: SectionId; label: string; gap?: boolean; foot?: boolean };

// The ids are stable (Ctrl+digit jumps and tests key off them); only the words follow the interface.
// Ctrl+1..8 and Ctrl+Tab index this array and Ctrl+9 is the last, so keyboard order is always the visible order.
export const SECTIONS: Section[] = [
	{ id: 'layouts', label: 'Layout' },
	{ id: 'widget-designer', label: 'My widgets' },
	{ id: 'themes', label: 'Themes', gap: true },
	{ id: 'background', label: 'Background' },
	{ id: 'sensors', label: 'Sensors', gap: true },
	{ id: 'plugins', label: 'Plugins' },
	{ id: 'sacks', label: 'Saved and shared', gap: true },
	{ id: 'inbox', label: 'Inbox', foot: true },
	{ id: 'mcp', label: 'MCP', foot: true },
	{ id: 'settings', label: 'Settings', foot: true }
];
