import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { marqueeSelection, useCanvasPointer, type CanvasPointerDeps } from './useCanvasPointer';
import type { Pan } from './useZoomFit';
import type { Renderable } from '../../core/solve';

const canvasEl = document.createElement('div');
canvasEl.classList.add('canvas');
document.body.append(canvasEl); // isEmptyStagePress walks up to .canvas, so it must be attached
const widgetEl = document.createElement('div'); // a stage item: never an empty-canvas press
widgetEl.classList.add('widget');
canvasEl.append(widgetEl);

const state = { space: false };

const setPan = vi.fn();
const setSelection = vi.fn();
const clearSelection = vi.fn();

const deps: CanvasPointerDeps = {
	editMode: true,
	studio: true,
	overrides: () => ({}),
	spaceDown: () => state.space,
	pan: (): Pan => ({ panX: 0, panY: 0, zoom: 1 }),
	setPan,
	canvasRef: { current: document.createElement('div') },
	renderables: () => [],
	selectedIds: () => [],
	setSelection,
	clearSelection
};

type Over = Partial<{
	button: number;
	target: EventTarget;
	shiftKey: boolean;
	clientX: number;
	clientY: number;
}>;
const ev = (o: Over) =>
	({
		button: 0,
		clientX: 10,
		clientY: 10,
		ctrlKey: false,
		shiftKey: false,
		altKey: false,
		metaKey: false,
		target: canvasEl,
		preventDefault: () => undefined,
		...o
	}) as unknown as React.MouseEvent;

// Release any window listeners a pan/marquee attached, and reset transient state between cases.
function release() {
	act(() => window.dispatchEvent(new MouseEvent('mouseup')));
}

const rend = (selectId: string, rect: { x: number; y: number; w: number; h: number }): Renderable =>
	({ selectId, rect }) as unknown as Renderable;

afterEach(() => {
	release();
	state.space = false;
	vi.clearAllMocks();
});

describe('marqueeSelection (pure)', () => {
	it('replaces selection with intersecting renderables; primary is the last added', () => {
		const rs = [
			rend('a', { x: 0, y: 0, w: 10, h: 10 }),
			rend('b', { x: 100, y: 100, w: 10, h: 10 })
		];
		const box = { x: 0, y: 0, w: 5, h: 5 };
		expect(marqueeSelection(rs, box, false, ['x'])).toEqual({ ids: ['a'], primary: 'a' });
	});

	it('additive merges into the current ids and de-dups', () => {
		const rs = [rend('b', { x: 0, y: 0, w: 10, h: 10 })];
		const box = { x: 0, y: 0, w: 5, h: 5 };
		expect(marqueeSelection(rs, box, true, ['a', 'b'])).toEqual({ ids: ['a', 'b'], primary: 'b' });
	});

	it('an empty hit yields no primary', () => {
		const rs = [rend('a', { x: 100, y: 100, w: 10, h: 10 })];
		expect(marqueeSelection(rs, { x: 0, y: 0, w: 1, h: 1 }, false, [])).toEqual({
			ids: [],
			primary: null
		});
	});
});

describe('useCanvasPointer registry-driven gestures', () => {
	it('middle-drag pans', () => {
		const { result } = renderHook(() => useCanvasPointer(deps));
		act(() => result.current.onCanvasMouseDown(ev({ button: 1 })));
		expect(result.current.panning).toBe(true);
	});

	it('Space + left-drag pans', () => {
		const { result } = renderHook(() => useCanvasPointer(deps));
		state.space = true;
		act(() => result.current.onCanvasMouseDown(ev({ button: 0 })));
		expect(result.current.panning).toBe(true);
	});

	it('a pan move translates panX/panY by the pointer delta, and mouseup ends panning', () => {
		const { result } = renderHook(() => useCanvasPointer(deps));
		act(() => result.current.onCanvasMouseDown(ev({ button: 1, clientX: 100, clientY: 50 })));
		act(() => window.dispatchEvent(new MouseEvent('mousemove', { clientX: 130, clientY: 70 })));
		// setPan was called with an updater. The pan origin (0,0) was captured at mousedown from
		// deps.pan(); the updater spreads the base pan only for `zoom`, and writes panX/panY from
		// the captured origin + the pointer delta (30, 20).
		const updater = setPan.mock.calls.at(-1)![0] as (p: Pan) => Pan;
		expect(updater({ panX: 5, panY: 6, zoom: 2 })).toEqual({ panX: 30, panY: 20, zoom: 2 });
		act(() => window.dispatchEvent(new MouseEvent('mouseup')));
		expect(result.current.panning).toBe(false);
	});

	it('tells how fast the canvas was let go, unless it was held still first', () => {
		const fling = vi.fn();
		const { result } = renderHook(() => useCanvasPointer({ ...deps, fling }));
		const event = (type: string, clientX: number, timeStamp: number) => {
			const e = new MouseEvent(type, { clientX, clientY: 0 });
			Object.defineProperty(e, 'timeStamp', { value: timeStamp });
			act(() => window.dispatchEvent(e));
		};
		const drag = (upAt: number) => {
			const down = { ...ev({ button: 1, clientX: 0, clientY: 0 }), timeStamp: 0 };
			act(() => result.current.onCanvasMouseDown(down));
			for (const step of [1, 2, 3, 4, 5, 6]) event('mousemove', step * 20, step * 10);
			event('mouseup', 120, upAt);
		};
		drag(65);
		const [vx, vy] = fling.mock.calls[0];
		expect(vx).toBeGreaterThan(1900); // 20 px in 10 ms
		expect(vy).toBeCloseTo(0);
		drag(400);
		expect(fling).toHaveBeenCalledOnce();
	});

	it('left-drag on the empty canvas starts a marquee', () => {
		const { result } = renderHook(() => useCanvasPointer(deps));
		act(() => result.current.onCanvasMouseDown(ev({ button: 0, target: canvasEl })));
		expect(result.current.marquee).not.toBeNull();
		expect(result.current.panning).toBe(false);
		expect(clearSelection).toHaveBeenCalled();
	});

	describe('outside the monitor', () => {
		const outside = { ...deps, stageSize: () => ({ w: 100, h: 100 }) };
		const press = (over: Over) => {
			const { result } = renderHook(() => useCanvasPointer(outside));
			act(() => result.current.onCanvasMouseDown(ev(over)));
			return result;
		};
		const move = (clientX: number, clientY: number) =>
			act(() => window.dispatchEvent(new MouseEvent('mousemove', { clientX, clientY })));

		it.each([
			[-20, 50],
			[50, -20],
			[150, 50],
			[50, 150]
		])('a drag from %i, %i pans, and keeps the selection', (clientX, clientY) => {
			const result = press({ clientX, clientY });
			expect(result.current.marquee).toBeNull();
			move(clientX + 30, clientY + 5);
			expect(result.current.panning).toBe(true);
			expect(setPan.mock.lastCall![0]({ panX: 0, panY: 0, zoom: 1 })).toMatchObject({
				panX: 30,
				panY: 5
			});
			release();
			expect(result.current.panning).toBe(false);
			expect(clearSelection).not.toHaveBeenCalled();
		});

		it('a click there clears the selection and moves nothing', () => {
			const result = press({ clientX: 150 });
			move(151, 10);
			expect(result.current.panning).toBe(false);
			release();
			expect(setPan).not.toHaveBeenCalled();
			expect(clearSelection).toHaveBeenCalledOnce();
		});

		it('still selects an area from inside it, or with Shift', () => {
			expect(press({}).current.marquee).not.toBeNull();
			release();
			expect(press({ clientX: 150, shiftKey: true }).current.marquee).not.toBeNull();
		});
	});

	it('left-drag that did not land on the canvas does nothing', () => {
		const { result } = renderHook(() => useCanvasPointer(deps));
		act(() => result.current.onCanvasMouseDown(ev({ button: 0, target: widgetEl })));
		expect(result.current.marquee).toBeNull();
		expect(result.current.panning).toBe(false);
	});

	it('left-drag on the flow frame / root FlowNode div INSIDE the monitor still starts a marquee', () => {
		// These cover the whole stage, so an empty point inside the monitor targets one of them —
		// treating only .world/.canvas as "on canvas" made rubber-banding impossible inside the monitor.
		const frame = document.createElement('div');
		frame.className = 'flow-frame';
		const root = document.createElement('div');
		root.setAttribute('data-id', 'root');
		frame.append(root);
		canvasEl.append(frame);
		const { result } = renderHook(() => useCanvasPointer(deps));
		act(() => result.current.onCanvasMouseDown(ev({ button: 0, target: root })));
		expect(result.current.marquee).not.toBeNull();
		release();
		act(() => result.current.onCanvasMouseDown(ev({ button: 0, target: frame })));
		expect(result.current.marquee).not.toBeNull();
		frame.remove();
	});

	it('a real drag updates the marquee rect on move and selects intersecting renderables on up', () => {
		const renderables = [rend('hit', { x: 0, y: 0, w: 200, h: 200 })];
		const { result } = renderHook(() =>
			useCanvasPointer({ ...deps, renderables: () => renderables })
		);
		act(() => result.current.onCanvasMouseDown(ev({ button: 0, clientX: 0, clientY: 0 })));
		act(() => window.dispatchEvent(new MouseEvent('mousemove', { clientX: 100, clientY: 80 })));
		expect(result.current.marquee).toEqual({ x: 0, y: 0, w: 100, h: 80 });
		act(() => window.dispatchEvent(new MouseEvent('mouseup')));
		expect(result.current.marquee).toBeNull();
		expect(setSelection).toHaveBeenCalledWith(['hit'], 'hit');
	});

	it('a sub-3px drag is treated as a click and leaves the selection untouched', () => {
		const { result } = renderHook(() => useCanvasPointer(deps));
		act(() => result.current.onCanvasMouseDown(ev({ button: 0, clientX: 0, clientY: 0 })));
		act(() => window.dispatchEvent(new MouseEvent('mousemove', { clientX: 1, clientY: 1 })));
		act(() => window.dispatchEvent(new MouseEvent('mouseup')));
		expect(setSelection).not.toHaveBeenCalled();
	});

	it('Shift + left-drag is an additive marquee (no clearSelection)', () => {
		const { result } = renderHook(() => useCanvasPointer(deps));
		act(() =>
			result.current.onCanvasMouseDown(ev({ button: 0, shiftKey: true, clientX: 0, clientY: 0 }))
		);
		expect(clearSelection).not.toHaveBeenCalled();
		act(() => window.dispatchEvent(new MouseEvent('mousemove', { clientX: 50, clientY: 50 })));
		act(() => window.dispatchEvent(new MouseEvent('mouseup')));
		expect(setSelection).toHaveBeenCalled();
	});

	it('does nothing when not in edit mode', () => {
		const { result } = renderHook(() => useCanvasPointer({ ...deps, editMode: false }));
		act(() => result.current.onCanvasMouseDown(ev({ button: 0 })));
		expect(result.current.marquee).toBeNull();
		expect(result.current.panning).toBe(false);
	});

	it('a right-click resolves to no gesture and does nothing', () => {
		const { result } = renderHook(() => useCanvasPointer(deps));
		act(() => result.current.onCanvasMouseDown(ev({ button: 2 })));
		expect(result.current.marquee).toBeNull();
		expect(result.current.panning).toBe(false);
	});

	it('falls back to raw client coords when the canvasRef is null', () => {
		const { result } = renderHook(() =>
			useCanvasPointer({ ...deps, canvasRef: { current: null } })
		);
		act(() => result.current.onCanvasMouseDown(ev({ button: 0, clientX: 7, clientY: 9 })));
		// toCanvas with no element returns the raw coords → marquee origin at (7, 9).
		expect(result.current.marquee).toEqual({ x: 7, y: 9, w: 0, h: 0 });
	});

	it('a widget-target press that remaps onto the marquee control is refused off-canvas', () => {
		// Disable move-widget via an override so a left-drag whose target is 'any' (a widget press)
		// resolves to studio.marquee — the guard must still refuse to rubber-band off the canvas.
		const { result } = renderHook(() =>
			useCanvasPointer({ ...deps, overrides: () => ({ 'studio.moveWidget': { disabled: true } }) })
		);
		act(() => result.current.onCanvasMouseDown(ev({ button: 0, target: widgetEl })));
		expect(result.current.marquee).toBeNull();
		expect(clearSelection).not.toHaveBeenCalled();
	});

	it('a stray marquee move from a superseded listener generation is ignored (ref-null guard)', () => {
		// Two marquee listener generations can briefly coexist (mousedown, re-render with fresh deps,
		// mousedown again). Generation A's mouseup handler nulls marqueeStart and only THEN reads
		// renderables() — while generation B's mousemove listener is still attached — so a mousemove
		// dispatched from renderables() drives onMarqueeMove with no start point, which must no-op.
		const trap = (): Renderable[] => {
			window.dispatchEvent(new MouseEvent('mousemove', { clientX: 60, clientY: 60 }));
			return [];
		};
		const mk = (): CanvasPointerDeps => ({
			...deps,
			canvasRef: { current: null },
			renderables: trap
		});
		const { result, rerender } = renderHook((p: CanvasPointerDeps) => useCanvasPointer(p), {
			initialProps: mk()
		});
		act(() => result.current.onCanvasMouseDown(ev({ button: 0, clientX: 0, clientY: 0 })));
		rerender(mk()); // a fresh deps object → new handler identities (generation B)
		act(() => result.current.onCanvasMouseDown(ev({ button: 0, clientX: 0, clientY: 0 })));
		act(() => window.dispatchEvent(new MouseEvent('mousemove', { clientX: 40, clientY: 40 })));
		act(() => window.dispatchEvent(new MouseEvent('mouseup')));
		expect(result.current.marquee).toBeNull(); // the stale move did not restart a marquee
		expect(setSelection).toHaveBeenCalledTimes(1); // generation A's selection still committed
	});

	it('a stray pan move from a superseded listener generation is ignored (ref-null guard)', () => {
		// Same shape as the marquee case: pan generation A + a live marquee + pan generation B. On
		// mouseup A's pan handler nulls panStart first; the marquee handler then reads pan() while
		// generation B's pan-move listener is still attached — a mousemove dispatched there drives
		// onPanMove with no pan origin, which must no-op instead of deriving a delta from null.
		let armed = false;
		const trapPan = (): Pan => {
			if (armed) window.dispatchEvent(new MouseEvent('mousemove', { clientX: 70, clientY: 70 }));
			return { panX: 0, panY: 0, zoom: 1 };
		};
		const mk = (): CanvasPointerDeps => ({ ...deps, canvasRef: { current: null }, pan: trapPan });
		const { result, rerender } = renderHook((p: CanvasPointerDeps) => useCanvasPointer(p), {
			initialProps: mk()
		});
		act(() => result.current.onCanvasMouseDown(ev({ button: 1, clientX: 0, clientY: 0 }))); // pan A
		act(() => result.current.onCanvasMouseDown(ev({ button: 0, clientX: 0, clientY: 0 }))); // marquee
		act(() => window.dispatchEvent(new MouseEvent('mousemove', { clientX: 40, clientY: 40 })));
		rerender(mk()); // a fresh deps object → new pan handler identities (generation B)
		act(() => result.current.onCanvasMouseDown(ev({ button: 1, clientX: 10, clientY: 10 }))); // pan B
		setPan.mockClear();
		armed = true;
		act(() => window.dispatchEvent(new MouseEvent('mouseup')));
		expect(setPan).not.toHaveBeenCalled(); // the stale move produced no pan update
		expect(result.current.panning).toBe(false);
	});
});
