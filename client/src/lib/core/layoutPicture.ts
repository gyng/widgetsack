// Where the widgets of a layout are, for a small picture of it. Pure.
import type { Rect } from './layout';
import { fitted, floatingBox, modeOf } from './layoutMode';
import { isContainer, type LayoutNode, type Library, type MonitorLayout } from './layoutTree';
import { gridDimensions } from './gridDimensions';
import { intrinsicSize } from './solve';

const sum = (sizes: number[]) => sizes.reduce((a, b) => a + b, 0);

/** The widgets of rows and columns, sharing the room they have by how large they are. */
function flowRects(node: LayoutNode, box: Rect, library?: Library): Rect[] {
	if (!isContainer(node)) return [box];
	const { kind, children } = node;
	const cols = kind === 'grid' ? gridDimensions(node).cols : 1;
	const rows = Math.ceil(children.length / cols);
	const sizes = children.map((child) => intrinsicSize(child, library));
	const along = kind === 'row' ? sizes.map(({ w }) => w) : sizes.map(({ h }) => h);
	const scale = Math.min(1, (kind === 'row' ? box.w : box.h) / (sum(along) || 1));
	let at = 0;
	return children.flatMap((child, i) => {
		const { x, y, w, h } = box;
		const long = along[i] * scale;
		const from = at;
		at += long;
		const cell =
			kind === 'grid'
				? {
						x: x + ((i % cols) * w) / cols,
						y: y + (Math.floor(i / cols) * h) / rows,
						w: w / cols,
						h: h / rows
					}
				: kind === 'row'
					? { x: x + from, y, w: long, h: Math.min(h, sizes[i].h) }
					: { x, y: y + from, w: Math.min(w, sizes[i].w), h: long };
		return flowRects(child, cell, library);
	});
}

const SCREEN = { w: 1920, h: 1080 };
/** The size of the drawing (ScreenPicture in studio/kit.tsx). */
export const PICTURE = { w: 64, h: 40 };

/** Where its widgets are on a drawing of the monitor. What is placed by hand can be from a larger one. */
export function layoutPicture(monitor: MonitorLayout, library?: Library): Rect[] {
	const area = { x: 0, y: 0, ...SCREEN };
	const grid = modeOf(monitor) === 'grid';
	const { root, floating } = grid ? fitted(monitor, { area, library }) : monitor;
	const boxes = floating.map((node) => floatingBox(node, library));
	const right = Math.max(SCREEN.w, ...boxes.map(({ x, w }) => x + w));
	const bottom = Math.max(SCREEN.h, ...boxes.map(({ y, h }) => y + h));
	const across = PICTURE.w / right;
	const down = PICTURE.h / bottom;
	return [...flowRects(root, { x: 0, y: 0, w: right, h: bottom }, library), ...boxes].map(
		({ x, y, w, h }) => ({ x: x * across, y: y * down, w: w * across, h: h * down })
	);
}
