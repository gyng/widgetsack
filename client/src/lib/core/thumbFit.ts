// How a widget's sample is fitted into the tiny picture beside its name in the Add list.
export type Box = { left: number; top: number; right: number; bottom: number };

/** The box around everything that is drawn, or null when nothing is. */
export function drawnBox(boxes: Box[]): Box | null {
	const drawn = boxes.filter((b) => b.right - b.left >= 1 && b.bottom - b.top >= 1);
	if (!drawn.length) return null;
	return {
		left: Math.min(...drawn.map((b) => b.left)),
		top: Math.min(...drawn.map((b) => b.top)),
		right: Math.max(...drawn.map((b) => b.right)),
		bottom: Math.max(...drawn.map((b) => b.bottom))
	};
}

/** Scale and offset that put `content` at the right of a `w` by `h` box, in the middle of its height. */
export function thumbFit(content: Box, w: number, h: number) {
	const cw = content.right - content.left;
	const ch = content.bottom - content.top;
	const scale = Math.min(1, w / cw, h / ch);
	return {
		scale,
		x: w - cw * scale - content.left * scale,
		y: (h - ch * scale) / 2 - content.top * scale
	};
}
