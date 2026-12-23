import { expect, it, vi } from 'vitest';
import { publishTrace, TRACE_EVENT, traceOf } from './traces';

it('keeps the line a canvas drew, and tells a running shader about it', () => {
	const root = document.createElement('div');
	const canvas = document.createElement('canvas');
	root.append(canvas);
	const heard = vi.fn();
	root.addEventListener(TRACE_EVENT, heard);
	const trace = { points: [[0, 1]] as [number, number][], width: 4, height: 2 };
	publishTrace(canvas, trace);
	expect(traceOf(canvas)).toBe(trace);
	expect(heard).not.toHaveBeenCalled(); // no shader here: no event per graph per second
	root.dataset.shader = 'scope';
	publishTrace(canvas, trace);
	expect(heard).toHaveBeenCalledOnce();
});
