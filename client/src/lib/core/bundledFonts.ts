// Font families the app ships itself (src/fonts.css). Always available, so the installed-font loader
// (bridge/fonts.ts) must not look for them on the system and warn that they are missing.
export const PIXEL_FONT = 'Geist Pixel';

/** The named stops of Geist Pixel's shape axis (ELSH). Values between two of them blend the shapes. The
 * axis runs on to 100, but past Line it only turns back into Square. */
export const PIXEL_SHAPES = [
	{ value: '0', label: 'Square' },
	{ value: '20', label: 'Circle' },
	{ value: '40', label: 'Grid' },
	{ value: '60', label: 'Triangle' },
	{ value: '80', label: 'Line' }
];
export const MAX_PIXEL_SHAPE = 80;

export const BUNDLED_FONTS: ReadonlySet<string> = new Set(['Geist', PIXEL_FONT]);
