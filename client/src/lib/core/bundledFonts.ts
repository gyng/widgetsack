// Font families the app ships itself (src/fonts.css). Always available, so the installed-font loader
// (bridge/fonts.ts) must not look for them on the system and warn that they are missing.
export const PIXEL_VARIANTS = ['Square', 'Grid', 'Circle', 'Triangle', 'Line'] as const;
export type PixelVariant = (typeof PIXEL_VARIANTS)[number];

export const pixelFont = (variant: PixelVariant): string => `Geist Pixel ${variant}`;

export const BUNDLED_FONTS: ReadonlySet<string> = new Set([
	'Geist',
	...PIXEL_VARIANTS.map(pixelFont)
]);
