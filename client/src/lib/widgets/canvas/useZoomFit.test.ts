// useZoomFit owns the studio world transform: fit() scales+centers the monitor work area into the
// measured stage, an effect auto-fits once per monitor/size key (studio only), and a NATIVE wheel
// listener zooms toward the cursor (gated on the studio.zoom control). The math is pure-testable;
// the wheel/auto-fit paths are exercised by stubbing getBoundingClientRect and dispatching a real
// WheelEvent on a happy-dom element (importing the hook also registers the controls defaults, so the
// studio.zoom gate resolves). See useCanvasPointer.test.ts for the native-listener-on-a-ref pattern.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { boundingBox, useZoomFit, wheelZoom } from './useZoomFit';
import type { ControlOverrides } from '../../core/controls';

type Opts = Parameters<typeof useZoomFit>[0];

// A canvas element with a stubbed bounding rect (happy-dom returns zeros otherwise). `left`/`top`
// become the wheel handler's origin for the cursor→world math.
function makeCanvas(left = 0, top = 0): HTMLDivElement {
	const el = document.createElement('div');
	el.classList.add('canvas');
	el.getBoundingClientRect = () =>
		({
			left,
			top,
			width: 0,
			height: 0,
			right: 0,
			bottom: 0,
			x: left,
			y: top,
			toJSON: () => ({})
		}) as DOMRect;
	document.body.appendChild(el);
	return el;
}

function baseOpts(over: Partial<Opts> = {}): Opts {
	return {
		studio: true,
		myMonitor: 'm1',
		monSize: { w: 1000, h: 500 },
		stageW: 800,
		stageH: 600,
		canvasRef: { current: makeCanvas() },
		...over
	};
}

function wheel(deltaY: number, at: { x: number; y: number }, mods: Partial<WheelEventInit> = {}) {
	const ev = new WheelEvent('wheel', {
		deltaY,
		ctrlKey: false,
		shiftKey: false,
		altKey: false,
		bubbles: true,
		cancelable: true,
		...mods
	});
	// happy-dom's WheelEvent ctor drops clientX/clientY — set them so the cursor→world math runs.
	Object.defineProperty(ev, 'clientX', { value: at.x, configurable: true });
	Object.defineProperty(ev, 'clientY', { value: at.y, configurable: true });
	return ev;
}

let reduced = true;
beforeEach(() => {
	reduced = true; // everything is where it goes at once, except in the tests of the way there
	vi.spyOn(window, 'matchMedia').mockImplementation(() => ({ matches: reduced }) as MediaQueryList);
});
afterEach(() => {
	document.body.innerHTML = '';
	vi.restoreAllMocks();
});

describe('a resized stage', () => {
	const render = (over: Partial<Opts> = {}) =>
		renderHook((o: Opts) => useZoomFit(o), { initialProps: baseOpts(over) });

	it('is fitted again, until the user zooms or pans', () => {
		const opts = baseOpts();
		const { result, rerender } = render(opts);
		rerender({ ...opts, stageW: 400 });
		expect(result.current.zoom).toBeCloseTo(0.38);
		const own = { zoom: 2, panX: 5, panY: 5 };
		act(() => result.current.setPan(own));
		rerender({ ...opts, stageW: 800 });
		expect(result.current).toMatchObject(own);
	});

	it('keeps the world clear of what covers its top', () => {
		const { result } = render({ stageH: 300, coveredTop: 50 });
		// 250 px are left for a world 500 px high.
		expect(result.current.zoom).toBeCloseTo(0.475);
		expect(result.current.panY).toBeCloseTo(50 + (250 - 237.5) / 2);
	});
});

describe('fit() — scale + center math', () => {
	it('scales to the limiting axis * 0.95 and centers the world in the stage', () => {
		// limiting axis: 800/1000 = 0.8 vs 600/500 = 1.2 → min 0.8 * 0.95 = 0.76
		const { result } = renderHook(() => useZoomFit(baseOpts()));
		act(() => result.current.fit());
		const zoom = Math.min(800 / 1000, 600 / 500) * 0.95;
		expect(result.current.zoom).toBeCloseTo(0.76, 10);
		expect(result.current.zoom).toBe(zoom);
		expect(result.current.panX).toBeCloseTo((800 - 1000 * zoom) / 2, 10);
		expect(result.current.panY).toBeCloseTo((600 - 500 * zoom) / 2, 10);
	});

	it('is a no-op when the monitor size is zero (nothing to fit yet)', () => {
		// Disable auto-fit (overlay) so only the explicit fit() under test runs.
		const { result } = renderHook(() =>
			useZoomFit(baseOpts({ studio: false, monSize: { w: 0, h: 0 } }))
		);
		const before = { ...result.current };
		act(() => result.current.fit());
		expect(result.current.zoom).toBe(before.zoom);
		expect(result.current.panX).toBe(before.panX);
		expect(result.current.panY).toBe(before.panY);
	});

	it('is a no-op when the stage has not been measured yet (stageW/H = 0)', () => {
		const { result } = renderHook(() =>
			useZoomFit(baseOpts({ studio: false, stageW: 0, stageH: 0 }))
		);
		act(() => result.current.fit());
		expect(result.current).toMatchObject({ zoom: 1, panX: 0, panY: 0 });
	});
});

describe('fitRect() — zoom to content / selection', () => {
	it('zooms so the box fills the stage minus padding and centres it', () => {
		const { result } = renderHook(() => useZoomFit(baseOpts({ studio: false })));
		// stage 800×600, box 400×100 at (100,200): zoom = min(4, 752/400, 552/100) = 1.88
		act(() => result.current.fitRect({ x: 100, y: 200, w: 400, h: 100 }));
		expect(result.current.zoom).toBeCloseTo(1.88, 10);
		expect(result.current.panX).toBeCloseTo(400 - 300 * 1.88, 10);
		expect(result.current.panY).toBeCloseTo(300 - 250 * 1.88, 10);
	});

	it('caps the zoom at 4× for a tiny box', () => {
		const { result } = renderHook(() => useZoomFit(baseOpts({ studio: false })));
		act(() => result.current.fitRect({ x: 0, y: 0, w: 10, h: 10 }));
		expect(result.current.zoom).toBe(4);
	});

	it('preserves the view when a collapsed stage is smaller than the fit padding', () => {
		const { result } = renderHook(() =>
			useZoomFit(baseOpts({ studio: false, stageW: 30, stageH: 48 }))
		);
		act(() => result.current.fitRect({ x: 0, y: 0, w: 100, h: 100 }));
		expect(result.current).toMatchObject({ zoom: 1, panX: 0, panY: 0 });
	});

	it('is a no-op for an empty box or an unmeasured stage', () => {
		const { result } = renderHook(() => useZoomFit(baseOpts({ studio: false })));
		act(() => result.current.fitRect({ x: 0, y: 0, w: 0, h: 50 }));
		expect(result.current).toMatchObject({ zoom: 1, panX: 0, panY: 0 });
		const unmeasured = renderHook(() =>
			useZoomFit(baseOpts({ studio: false, stageW: 0, stageH: 0 }))
		);
		act(() => unmeasured.result.current.fitRect({ x: 0, y: 0, w: 50, h: 50 }));
		expect(unmeasured.result.current).toMatchObject({ zoom: 1, panX: 0, panY: 0 });
	});
});

describe('boundingBox', () => {
	it('is the union of the rects, null for none', () => {
		expect(boundingBox([])).toBeNull();
		expect(
			boundingBox([
				{ x: 10, y: 20, w: 30, h: 40 },
				{ x: 0, y: 50, w: 5, h: 5 }
			])
		).toEqual({ x: 0, y: 20, w: 40, h: 40 });
	});
});

describe('initial pan + auto-fit effect', () => {
	it('overlay (studio=false) stays at the identity transform — no auto-fit', () => {
		const { result } = renderHook(() => useZoomFit(baseOpts({ studio: false })));
		expect(result.current).toMatchObject({ zoom: 1, panX: 0, panY: 0 });
	});

	it('studio auto-fits on first real measure', () => {
		const { result } = renderHook(() => useZoomFit(baseOpts()));
		// The mount effect fit()s immediately because studio + sizes are all > 0.
		expect(result.current.zoom).toBeCloseTo(Math.min(800 / 1000, 600 / 500) * 0.95, 10);
	});

	it('does not auto-fit again for the SAME monitor/size key after a manual zoom', () => {
		const opts = baseOpts();
		const { result, rerender } = renderHook((p: Opts) => useZoomFit(p), { initialProps: opts });
		// Manually drift the zoom, then rerender with the SAME key — the effect must not re-fit.
		act(() => result.current.setPan({ zoom: 2, panX: 11, panY: 22 }));
		rerender({ ...opts });
		expect(result.current).toMatchObject({ zoom: 2, panX: 11, panY: 22 });
	});

	it('does not re-fit when the effect re-runs on a stage resize with the SAME key', () => {
		const opts = baseOpts();
		const { result, rerender } = renderHook((p: Opts) => useZoomFit(p), { initialProps: opts });
		act(() => result.current.setPan({ zoom: 2, panX: 11, panY: 22 }));
		// stageW is an effect dep but NOT part of the fit key — the effect re-runs and must bail.
		rerender({ ...opts, stageW: 900 });
		expect(result.current).toMatchObject({ zoom: 2, panX: 11, panY: 22 });
	});

	it('auto-fits AGAIN when the monitor key changes (different monitor)', () => {
		const opts = baseOpts();
		const { result, rerender } = renderHook((p: Opts) => useZoomFit(p), { initialProps: opts });
		act(() => result.current.setPan({ zoom: 2, panX: 11, panY: 22 }));
		// Switch monitors → new key → re-fit.
		rerender({ ...opts, myMonitor: 'm2' });
		expect(result.current.zoom).toBeCloseTo(Math.min(800 / 1000, 600 / 500) * 0.95, 10);
		expect(result.current.zoom).not.toBe(2);
	});
});

describe('wheel zoom (native listener)', () => {
	it('zooms a notch at a time with a mouse, and in proportion with a trackpad', () => {
		expect(wheelZoom(-240)).toBeCloseTo(1.1);
		expect(wheelZoom(100)).toBeCloseTo(1 / 1.1);
		expect(wheelZoom(-2) ** 50).toBeCloseTo(1.1);
		expect(wheelZoom(0)).toBe(1); // a sideways scroll
	});

	it('zooms IN toward the cursor on a negative deltaY and preventDefaults', () => {
		const canvas = makeCanvas(10, 20);
		const { result } = renderHook(() => useZoomFit(baseOpts({ canvasRef: { current: canvas } })));
		// Reset to a known transform so the cursor→world math is checkable.
		act(() => result.current.setPan({ zoom: 1, panX: 0, panY: 0 }));

		const ev = wheel(-100, { x: 110, y: 220 }); // cursor at (cx=100, cy=200) inside the canvas
		act(() => {
			canvas.dispatchEvent(ev);
		});
		// next zoom = 1 * 1.1; world point under the cursor is preserved, so panX = cx - wx*next where
		// wx = (cx - 0)/1 = 100, cx = 110-10 = 100.
		const next = 1.1;
		expect(result.current.zoom).toBeCloseTo(next, 10);
		expect(result.current.panX).toBeCloseTo(100 - 100 * next, 10);
		expect(result.current.panY).toBeCloseTo(200 - 200 * next, 10);
		expect(ev.defaultPrevented).toBe(true);
	});

	it('zooms OUT on a positive deltaY (1/1.1)', () => {
		const canvas = makeCanvas();
		const { result } = renderHook(() => useZoomFit(baseOpts({ canvasRef: { current: canvas } })));
		act(() => result.current.setPan({ zoom: 1, panX: 0, panY: 0 }));
		act(() => {
			canvas.dispatchEvent(wheel(100, { x: 0, y: 0 }));
		});
		expect(result.current.zoom).toBeCloseTo(1 / 1.1, 10);
	});

	it('clamps zoom-in at the 4x ceiling', () => {
		const canvas = makeCanvas();
		const { result } = renderHook(() => useZoomFit(baseOpts({ canvasRef: { current: canvas } })));
		act(() => result.current.setPan({ zoom: 4, panX: 0, panY: 0 }));
		act(() => {
			canvas.dispatchEvent(wheel(-100, { x: 0, y: 0 }));
		});
		expect(result.current.zoom).toBe(4);
	});

	it('clamps zoom-out at the 0.05x floor', () => {
		const canvas = makeCanvas();
		const { result } = renderHook(() => useZoomFit(baseOpts({ canvasRef: { current: canvas } })));
		act(() => result.current.setPan({ zoom: 0.05, panX: 0, panY: 0 }));
		act(() => {
			canvas.dispatchEvent(wheel(100, { x: 0, y: 0 }));
		});
		expect(result.current.zoom).toBe(0.05);
	});

	it('leaves the wheel to a panel that lies over the stage', () => {
		const canvas = makeCanvas();
		const rail = document.createElement('div');
		rail.classList.add('st');
		canvas.appendChild(rail);
		const { result } = renderHook(() => useZoomFit(baseOpts({ canvasRef: { current: canvas } })));
		act(() => result.current.setPan({ zoom: 1, panX: 0, panY: 0 }));
		const ev = wheel(-100, { x: 0, y: 0 });
		// Dispatch ON the rail child; the listener (on .canvas, via bubbling) should bail.
		act(() => {
			rail.dispatchEvent(ev);
		});
		expect(result.current.zoom).toBe(1);
		expect(ev.defaultPrevented).toBe(false);
	});

	it('does not zoom in the overlay (studio=false → studio.zoom gate fails)', () => {
		const canvas = makeCanvas();
		const { result } = renderHook(() =>
			useZoomFit(baseOpts({ studio: false, canvasRef: { current: canvas } }))
		);
		act(() => result.current.setPan({ zoom: 1, panX: 0, panY: 0 }));
		const ev = wheel(-100, { x: 0, y: 0 });
		act(() => {
			canvas.dispatchEvent(ev);
		});
		expect(result.current.zoom).toBe(1);
		expect(ev.defaultPrevented).toBe(false);
	});

	it('a disabling override on studio.zoom suppresses the wheel zoom (read live via ref)', () => {
		const canvas = makeCanvas();
		// overrides() returns a fresh fn each render; the hook reads it through a ref without
		// re-subscribing. Disabling studio.zoom drops it from the matcher → no zoom.
		const overrides = (): ControlOverrides => ({ 'studio.zoom': { disabled: true } });
		const { result } = renderHook(() =>
			useZoomFit(baseOpts({ canvasRef: { current: canvas }, overrides }))
		);
		act(() => result.current.setPan({ zoom: 1, panX: 0, panY: 0 }));
		const ev = wheel(-100, { x: 0, y: 0 });
		act(() => {
			canvas.dispatchEvent(ev);
		});
		expect(result.current.zoom).toBe(1);
		expect(ev.defaultPrevented).toBe(false);
	});

	it('is inert when the canvas ref is null (effect bails, hook still usable)', () => {
		// The wheel effect early-returns with no element to attach to; the hook must still render and
		// expose a working transform.
		const { result } = renderHook(() =>
			useZoomFit(baseOpts({ studio: false, canvasRef: { current: null } }))
		);
		expect(result.current).toMatchObject({ zoom: 1, panX: 0, panY: 0 });
		act(() => result.current.setPan({ zoom: 2, panX: 0, panY: 0 }));
		expect(result.current.zoom).toBe(2);
	});

	it('removes the wheel listener on unmount (no zoom after teardown)', () => {
		const canvas = makeCanvas();
		const { result, unmount } = renderHook(() =>
			useZoomFit(baseOpts({ canvasRef: { current: canvas } }))
		);
		act(() => result.current.setPan({ zoom: 1, panX: 0, panY: 0 }));
		const zoomBefore = result.current.zoom;
		unmount();
		// After unmount the cleanup detached the listener; dispatching must not change anything observable.
		canvas.dispatchEvent(wheel(-100, { x: 0, y: 0 }));
		expect(result.current.zoom).toBe(zoomBefore);
	});
});

describe('setPan passthrough', () => {
	it('exposes setPan to drive the world transform directly (Fit button / drag math)', () => {
		const { result } = renderHook(() => useZoomFit(baseOpts({ studio: false })));
		act(() => result.current.setPan({ zoom: 3, panX: 5, panY: 7 }));
		expect(result.current).toMatchObject({ zoom: 3, panX: 5, panY: 7 });
	});
});

describe('on the way', () => {
	let frames: Map<number, FrameRequestCallback>;
	beforeEach(() => {
		reduced = false;
		frames = new Map();
		let id = 0;
		vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => {
			frames.set(++id, run);
			return id;
		});
		vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((n) => void frames.delete(n));
	});
	const frame = (time: number) =>
		act(() => {
			const due = [...frames.values()];
			frames.clear();
			for (const run of due) run(time);
		});
	const all = { x: 0, y: 0, w: 2100, h: 500 };
	const first = { key: 'a', at: { x: 0, y: 0, scale: 1 }, all };
	const second = { key: 'b', at: { x: 1100, y: 0, scale: 1 }, all };
	const setup = (over: Partial<Opts> = {}) => {
		const opts = baseOpts({ screens: first, ...over });
		const view = renderHook((o: Opts) => useZoomFit(o), { initialProps: opts });
		return { ...view, opts };
	};
	const place = ({ panX, panY, zoom }: { panX: number; panY: number; zoom: number }) => ({
		panX,
		panY,
		zoom
	});

	it('glides, and stops where it is when it is held', () => {
		const { result, opts } = setup();
		const { style } = opts.canvasRef.current!;
		const fitted = place(result.current);
		act(() => result.current.fitAll(400));
		expect(place(result.current)).toEqual(fitted);
		frame(1000);
		frame(1200);
		// Painted, and only that: rendering waits for the end.
		const zoom = Number(style.getPropertyValue('--zoom'));
		expect(zoom).toBeLessThan(fitted.zoom);
		expect(result.current.now().zoom).toBe(zoom);
		expect(place(result.current)).toEqual(fitted);
		act(() => result.current.hold());
		frame(1300);
		expect(result.current.zoom).toBe(zoom);
		expect(style.getPropertyValue('--pan-x')).toBe(`${result.current.panX}px`);
		act(() => result.current.fit(400));
		frame(2000);
		frame(2400);
		expect(place(result.current)).toEqual(fitted);
		expect(frames.size).toBe(0);
	});

	it('does not coast when motion is reduced', () => {
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
		const { result } = setup();
		const at = place(result.current);
		act(() => result.current.fling(3000, 0));
		expect(place(result.current)).toEqual(at);
		vi.unstubAllGlobals();
	});

	it('paints every step of a pan, and renders now and then', () => {
		vi.useFakeTimers();
		const { result, opts, unmount } = setup();
		const { style } = opts.canvasRef.current!;
		const to = (panX: number) => act(() => result.current.setPan((p) => ({ ...p, panX })));
		for (const x of [1, 2, 3]) to(x);
		expect(style.getPropertyValue('--pan-x')).toBe('3px');
		expect(result.current.panX).toBeCloseTo(1);
		act(() => vi.advanceTimersByTime(150));
		expect(result.current.panX).toBeCloseTo(3);
		to(4);
		act(() => result.current.hold()); // what is grabbed now is where it looks to be
		expect(result.current.panX).toBeCloseTo(4);
		act(() => result.current.hold()); // nothing moves
		expect(result.current.panX).toBeCloseTo(4);
		act(() => vi.advanceTimersByTime(500));
		to(5);
		act(() => vi.advanceTimersByTime(500));
		to(6);
		expect(result.current.panX).toBeCloseTo(6);
		unmount();
		expect(vi.getTimerCount()).toBe(0);
		vi.useRealTimers();
	});

	it('goes to another screen that is opened, and stays if all of it shows', () => {
		const { result, rerender, opts } = setup();
		const { zoom } = result.current;
		rerender({ ...opts, screens: second, myMonitor: 'm2' });
		// Nothing jumps: the second one is where it was, to the right.
		expect(result.current.panX).toBeCloseTo(20 + 1100 * zoom);
		frame(0);
		frame(1000);
		expect(result.current.panX).toBeCloseTo(20);
		act(() => result.current.fitAll());
		const seen = result.current.panX;
		rerender({ ...opts, screens: first, myMonitor: 'm1' });
		expect(frames.size).toBe(0);
		expect(result.current.panX).toBeCloseTo(seen - 1100 * result.current.zoom);
		// Asked for, it fills the stage anyway.
		act(() => result.current.enterNext());
		rerender({ ...opts, screens: second, myMonitor: 'm2' });
		frame(0);
		frame(1000);
		expect(result.current.zoom).toBeCloseTo(zoom);
		// An agent goes there at once.
		act(() => result.current.enterNext(0));
		rerender({ ...opts, screens: first, myMonitor: 'm1' });
		expect(frames.size).toBe(0);
		expect(result.current.panX).toBeCloseTo(20);
	});

	it('shows a scaled screen in its own px, and holds still when it is opened', () => {
		const { result, rerender, opts } = setup();
		act(() => result.current.fitAll());
		const { panX, panY, zoom } = result.current;
		const dense = { key: 'b', at: { x: 1100, y: 40, scale: 2 }, all };
		const size = { w: 500, h: 250 };
		rerender({ ...opts, screens: dense, myMonitor: 'm2', monSize: size });
		expect(frames.size).toBe(0);
		expect(result.current.zoom).toBeCloseTo(zoom * 2);
		expect(result.current.panX).toBeCloseTo(panX + 1100 * zoom);
		expect(result.current.panY).toBeCloseTo(panY + 40 * zoom);
		act(() => result.current.setPan({ panX: 7, panY: 8, zoom: 0.5 }));
		expect(place(result.current.now())).toEqual({ panX: 7, panY: 8, zoom: 0.5 });
	});

	it('shows them all again when the stage changes', () => {
		const { result, rerender, opts } = setup();
		act(() => result.current.fitAll());
		rerender({ ...opts, stageW: 1600 });
		expect(result.current.zoom).toBeCloseTo((1600 - 48) / 2100);
	});

	it('has nothing to show at once with one screen or no room', () => {
		for (const over of [{ screens: undefined }, { stageW: 0 }, { stageH: 60 }]) {
			const { result } = setup(over);
			const before = place(result.current);
			act(() => result.current.fitAll());
			expect(place(result.current)).toEqual(before);
		}
	});

	it('slides on after a throw', () => {
		const { result } = setup();
		const { panX } = result.current;
		act(() => result.current.fling(100, 0));
		expect(frames.size).toBe(0);
		act(() => result.current.fling(1000, 0));
		frame(0);
		frame(1000);
		expect(result.current.panX).toBeCloseTo(panX + 180);
	});

	it('follows a mouse wheel, notch upon notch, and a trackpad at once', () => {
		const canvas = makeCanvas();
		const { result } = setup({ canvasRef: { current: canvas } });
		const { zoom } = result.current;
		act(() => void canvas.dispatchEvent(wheel(-10, { x: 0, y: 0 })));
		const pinched = result.current.zoom;
		expect(pinched).toBeGreaterThan(zoom);
		act(() => void canvas.dispatchEvent(wheel(-120, { x: 0, y: 0 })));
		act(() => void canvas.dispatchEvent(wheel(-120, { x: 0, y: 0 })));
		expect(result.current.zoom).toBe(pinched);
		frame(0);
		frame(1000);
		expect(result.current.zoom).toBeCloseTo(pinched * wheelZoom(-120) ** 2);
	});
});
