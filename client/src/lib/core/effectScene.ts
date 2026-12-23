// The decisions around an effect a theme draws behind the widgets: which picture lies under it, where the
// widgets are, and whether text should be light or dark. Pure; the WebGL and the page
// reading are in widgets/shader/.
import type { BackgroundFit, BackgroundSpec } from './layoutTree';

/** Seconds on the effect's clock. It wraps once a day: a shader loses precision in large numbers. */
export const effectTime = (ms: number): number => (ms / 1000) % 86_400;

// --- the picture under the effect ------------------------------------------------------------------

/** Ask for the desktop picture this wide: the widest canvas an effect draws. */
export const DESKTOP_WIDTH = 2560;

export type PictureLayer =
	| { kind: 'color'; color: string; opacity: number }
	/** `desktop`: its address does not last, so ask for a new one when it can't be loaded. */
	| { kind: 'image'; src: string; fit: BackgroundFit; opacity: number; desktop?: true };
/** Bottom layer first; `dim` darkens the result. */
export type Picture = { layers: PictureLayer[]; dim: number };

/**
 * What lies under the widgets: the monitor's own background, else the desktop picture. null = nothing
 * that can be read (no picture, a video or a web page), so the effect is drawn as a transparent overlay.
 * undefined = not known yet. `desktop` follows the same convention.
 */
export function pictureFor(
	background: BackgroundSpec | undefined,
	resolve: (name: string) => string,
	desktop: string | null | undefined
): Picture | null | undefined {
	const under: PictureLayer[] = desktop
		? [{ kind: 'image', src: desktop, fit: 'cover', opacity: 1, desktop: true }]
		: [];
	if (!background?.src) return desktop ? { layers: under, dim: 0 } : (desktop as null | undefined);
	const { kind, src, fit = 'cover', opacity = 1, dim = 0 } = background;
	if (kind === 'video' || kind === 'web') return null;
	const color = kind === 'color';
	const url = color ? src : resolve(src);
	if (!url) return undefined;
	const covers = opacity === 1 && (color || fit === 'cover' || fit === 'fill' || fit === 'tile');
	if (!covers && desktop === undefined) return undefined;
	return {
		layers: [
			...(covers ? [] : under),
			color ? { kind, color: url, opacity } : { kind: 'image', src: url, fit, opacity }
		],
		dim
	};
}

/** Where an image of `iw` × `ih` goes in a box, as CSS would place it. `unit` = box pixels per CSS pixel.
 * For 'tile' this is the first tile. */
export function placePicture(
	fit: BackgroundFit,
	iw: number,
	ih: number,
	w: number,
	h: number,
	unit: number
): Box {
	if (fit === 'fill') return { x: 0, y: 0, w, h };
	if (fit === 'tile') return { x: 0, y: 0, w: iw * unit, h: ih * unit };
	const k =
		fit === 'center'
			? unit
			: fit === 'contain'
				? Math.min(w / iw, h / ih)
				: Math.max(w / iw, h / ih);
	return { x: (w - iw * k) / 2, y: (h - ih * k) / 2, w: iw * k, h: ih * k };
}

// --- the widgets ------------------------------------------------------------------------------------

export type Box = { x: number; y: number; w: number; h: number };
/** The shader has room for this many boxes. */
export const MAX_BOXES = 32;

const around = (a: Box, b: Box): Box => {
	const x = Math.min(a.x, b.x);
	const y = Math.min(a.y, b.y);
	return {
		x,
		y,
		w: Math.max(a.x + a.w, b.x + b.w) - x,
		h: Math.max(a.y + a.h, b.y + b.h) - y
	};
};

/** How far apart two boxes are, along the axis that separates them. Negative when they overlap. */
const gap = (a: Box, b: Box): number =>
	Math.max(b.x - a.x - a.w, a.x - b.x - b.w, b.y - a.y - a.h, a.y - b.y - b.h);
/** Widgets less than this apart, in CSS pixels, count as neighbours. */
export const NEAR = 24;

/** The boxes an effect is told about, from those of the widgets in CSS pixels. Above `max` the closest
 * pairs join; `merge` also joins neighbours. */
export function effectBoxes(widgets: Box[], merge: boolean, max = MAX_BOXES): Box[] {
	const boxes = widgets.filter((b) => b.w > 0 && b.h > 0);
	for (;;) {
		const tooMany = boxes.length > max;
		if (!tooMany && !merge) return boxes;
		let best = { cost: Infinity, i: 0, j: 0 };
		for (let i = 0; i < boxes.length; i++)
			for (let j = i + 1; j < boxes.length; j++) {
				const cost = gap(boxes[i], boxes[j]);
				if (cost < best.cost) best = { cost, i, j };
			}
		if (!tooMany && best.cost >= NEAR) return boxes;
		const [other] = boxes.splice(best.j, 1);
		boxes[best.i] = around(boxes[best.i], other);
	}
}

/** How far each box can grow before it meets another that grows as far, or the edge of the screen. One
 * that is docked to an edge already may run over that edge. */
export const roomAround = (boxes: Box[], w: number, h: number): number[] =>
	boxes.map((b) => {
		const edges = [b.x, b.y, w - b.x - b.w, h - b.y - b.h].filter((space) => space > 4);
		const others = boxes.filter((other) => other !== b).map((other) => gap(b, other) / 2);
		return Math.max(0, Math.min(...edges, ...others, 1000));
	});

export const sameBoxes = (a: Box[], b: Box[]): boolean =>
	a.length === b.length &&
	a.every((p, i) =>
		(['x', 'y', 'w', 'h'] as const).every((key) => Math.abs(p[key] - b[i][key]) < 1)
	);

// --- light or dark text ----------------------------------------------------------------------------

/** 'light' = a bright picture, so dark text. */
export type Tone = 'light' | 'dark';

/** The mean brightness (0..1, linear light) of RGBA `pixels`, a small copy of the picture `cols` wide,
 * under the widgets. Boxes are shares of the picture, 0..1. */
export function brightnessUnder(
	pixels: ArrayLike<number>,
	cols: number,
	rows: number,
	boxes: Box[]
): number {
	const linear = (at: number) => (pixels[at] / 255) ** 2.2;
	const mean = (inside: (x: number, y: number) => boolean) => {
		let [sum, count] = [0, 0];
		for (let y = 0; y < rows; y++)
			for (let x = 0; x < cols; x++) {
				if (!inside((x + 0.5) / cols, (y + 0.5) / rows)) continue;
				const at = (y * cols + x) * 4;
				sum += 0.2126 * linear(at) + 0.7152 * linear(at + 1) + 0.0722 * linear(at + 2);
				count++;
			}
		return count ? sum / count : null;
	};
	const covered = mean((x, y) =>
		boxes.some((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)
	);
	return covered ?? mean(() => true) ?? 0;
}

/** Text changes sides only well past the middle, so a small move cannot make it flicker. */
export const toneFor = (brightness: number, before: Tone | null): Tone =>
	brightness > (before === 'light' ? 0.27 : before === 'dark' ? 0.37 : 0.32) ? 'light' : 'dark';
