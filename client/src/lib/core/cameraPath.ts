// How the view of the canvas travels from one place to another.
export type Pan = { panX: number; panY: number; zoom: number };

/** Fast away, then slower and slower. */
export const easeOut = (t: number) => 1 - (1 - t) ** 4;

/** The view at `t` (0 to 1) on the way. Zooming goes in even steps to the eye, about one fixed point. */
export function viewBetween(from: Pan, to: Pan, t: number): Pan {
	if (t >= 1) return to;
	const zoom = from.zoom * (to.zoom / from.zoom) ** t;
	const change = to.zoom - from.zoom;
	const part = Math.abs(change) < 1e-4 ? t : (zoom - from.zoom) / change;
	return {
		zoom,
		panX: from.panX + (to.panX - from.panX) * part,
		panY: from.panY + (to.panY - from.panY) * part
	};
}

/** How far the canvas slides on after it was let go at `speed` px/s. A slow drag stops where it is. */
export const coast = (speed: number) =>
	Math.abs(speed) < 250 ? 0 : Math.max(-900, Math.min(900, speed * 0.18));
