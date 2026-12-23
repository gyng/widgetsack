// A graph drawn on a canvas has no shape a shader could read back, so it leaves its line here.
import type { Point } from '../../core/traceScene';

/** `points` are in the canvas's own pixels, `width` × `height` of them. */
export type Trace = { points: Point[]; width: number; height: number };

export const TRACE_EVENT = 'np-trace';
const traces = new WeakMap<Element, Trace>();

export const traceOf = (canvas: Element): Trace | undefined => traces.get(canvas);

export function publishTrace(canvas: Element, trace: Trace): void {
	traces.set(canvas, trace);
	// Only a shader layer listens, and it marks the part of the page it draws.
	if (canvas.closest('[data-shader]'))
		canvas.dispatchEvent(new CustomEvent(TRACE_EVENT, { bubbles: true }));
}
