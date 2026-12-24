// A pane of glass behind a single widget or group, chosen by the token `--np-glass`. A macOS overlay
// uses the system's own glass (macos.rs); everywhere else a still effect draws it. Pure.
import { roomAround, type Box } from './effectScene';
import type { Effect } from './effect';
import { LIQUID_GLASS } from './glassEffects';

export type GlassStyle = 'regular' | 'clear';
export const GLASS_TOKEN = '--np-glass';
/** How far the glass reaches past what it lies behind, and how round it is, in CSS pixels. */
export const GLASS_MARGIN = 16;
export const GLASS_CORNER = 28;

export const glassOf = (value: string): GlassStyle | null => {
	const style = value.trim();
	return style === 'regular' || style === 'clear' ? style : null;
};

/** The kinds of glass a stylesheet asks for anywhere. */
export const glassIn = (css: string): GlassStyle[] =>
	(['regular', 'clear'] as const).filter((style) =>
		new RegExp(`${GLASS_TOKEN}\\s*:\\s*${style}\\b`).test(css)
	);

/** The built-in effect that draws one kind. Without its edge light, as macOS shows none. */
export const glassEffect = (style: GlassStyle): Effect => ({
	source: LIQUID_GLASS,
	still: true,
	merged: false,
	sensors: [],
	values: { fx_clear: Number(style === 'clear'), fx_shine: 0 },
	hash: 'glass'
});

/** Dark glass goes under light text. `color` is a computed one: `rgb(…)`, 0..255. */
export function wantsDarkGlass(color: string): boolean {
	const [r = 255, g = 255, b = 255] = (/^rgba?\(([^)]*)/.exec(color)?.[1] ?? '')
		.split(/[\s,/]+/)
		.filter(Boolean)
		.map(Number);
	return 0.2126 * r + 0.7152 * g + 0.0722 * b > 127;
}

export type GlassItem = { box: Box; style: GlassStyle; dark: boolean };
/** Mirrors GlassPane in widgetsack/src/macos.rs: CSS pixels from the window's top left. */
export type GlassPane = Box & { radius: number; clear: boolean; dark: boolean };

/** The panes for a window of `w` × `h`. Neighbours keep a gap, as in the effect. */
export function glassPanes(items: GlassItem[], w: number, h: number): GlassPane[] {
	const room = roomAround(
		items.map(({ box }) => box),
		w,
		h
	);
	return items.map(({ box, style, dark }, i) => {
		const grow = Math.max(0, Math.min(GLASS_MARGIN, room[i] - 2));
		const size = { w: box.w + 2 * grow, h: box.h + 2 * grow };
		return {
			x: box.x - grow,
			y: box.y - grow,
			...size,
			radius: Math.min(GLASS_CORNER, size.w / 2, size.h / 2),
			clear: style === 'clear',
			dark
		};
	});
}
