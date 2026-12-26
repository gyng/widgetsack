import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import Sparkline from './Sparkline';

// The chart is drawn into a <canvas>, which has no queryable DOM and no 2D context under happy-dom.
// Stub getContext with a recording context so the MODE WIRING is observable — which draw calls run
// for line vs histogram, fill on/off, axis on/off — while the geometry itself stays covered by the
// pure sparklineMath tests. (The full draw glue is coverage-excluded like CpuCoresCanvas.)
const ctx = {
	clearRect: vi.fn(),
	fillRect: vi.fn(),
	beginPath: vi.fn(),
	moveTo: vi.fn(),
	lineTo: vi.fn(),
	closePath: vi.fn(),
	fill: vi.fn(),
	stroke: vi.fn(),
	fillStyle: '',
	strokeStyle: '',
	globalAlpha: 1,
	lineWidth: 1,
	lineJoin: '',
	lineCap: ''
};

beforeEach(() => {
	vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
		ctx as unknown as CanvasRenderingContext2D
	);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	for (const v of Object.values(ctx)) if (typeof v === 'function') v.mockClear();
});

/** Wide enough that a second of it moves many pixels: every frame of the screen is drawn. */
const wide = () => {
	vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(200);
	vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200);
};

describe('Sparkline (canvas)', () => {
	it('scrolls samples linearly between ticks without changing their recorded heights', () => {
		wide();
		const frames = new Map<number, FrameRequestCallback>();
		let next = 0;
		vi.spyOn(performance, 'now').mockReturnValue(0);
		vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
			frames.set(++next, cb);
			return next;
		});
		vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
			frames.delete(id);
		});
		const frame = (time: number) =>
			act(() => {
				const pending = [...frames.values()];
				frames.clear();
				pending.forEach((cb) => cb(time));
			});
		const { rerender, unmount } = render(
			<Sparkline history={[0, 20]} min={0} max={100} seconds={2} smooth smoothDelay={0} />
		);
		expect(frames.size).toBe(1);
		ctx.lineTo.mockClear();
		frame(500);
		expect(ctx.lineTo).toHaveBeenLastCalledWith(100, 160);
		frame(1000);
		expect(ctx.lineTo).toHaveBeenLastCalledWith(50, 160);
		expect(frames.size).toBe(0);
		vi.mocked(performance.now).mockReturnValue(1000);
		rerender(<Sparkline history={[20, 40]} min={0} max={100} seconds={2} smooth smoothDelay={0} />);
		expect(ctx.moveTo).toHaveBeenLastCalledWith(50, 160);
		expect(ctx.lineTo).toHaveBeenLastCalledWith(150, 120);
		frame(1500);
		expect(ctx.lineTo).toHaveBeenLastCalledWith(100, 120);
		frame(2000);
		expect(ctx.lineTo).toHaveBeenLastCalledWith(50, 120);
		expect(frames.size).toBe(0);
		vi.mocked(performance.now).mockReturnValue(2000);
		rerender(<Sparkline history={[40, 60]} min={0} max={100} seconds={2} smooth smoothDelay={0} />);
		unmount();
		expect(frames.size).toBe(0);
	});
	it('finishes a transition when the window hides without leaving a queued frame', () => {
		wide();
		vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(42);
		const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
		const { rerender } = render(<Sparkline history={[0, 20]} seconds={2} smooth smoothDelay={0} />);
		rerender(<Sparkline history={[20, 40]} seconds={2} smooth smoothDelay={0} />);
		ctx.stroke.mockClear();
		act(() => document.dispatchEvent(new Event('visibilitychange')));
		expect(cancel).toHaveBeenCalledWith(42);
		expect(ctx.stroke).toHaveBeenCalledTimes(1);
	});
	it('cancels a pending transition when smoothing is disabled or motion is reduced', () => {
		wide();
		const request = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(42);
		const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
		const { rerender } = render(<Sparkline history={[0, 20]} seconds={2} smooth smoothDelay={0} />);
		rerender(<Sparkline history={[20, 40]} seconds={2} smooth smoothDelay={0} />);
		expect(request).toHaveBeenCalledTimes(2);
		rerender(<Sparkline history={[40, 60]} />);
		expect(cancel).toHaveBeenCalledWith(42);
		vi.spyOn(window, 'matchMedia').mockReturnValue({
			matches: true,
			addEventListener: vi.fn(),
			removeEventListener: vi.fn()
		} as unknown as MediaQueryList);
		rerender(<Sparkline history={[60, 80]} seconds={2} smooth smoothDelay={0} />);
		expect(request).toHaveBeenCalledTimes(2);
	});
	it('does not animate a graph that is not shown', () => {
		vi.useFakeTimers();
		const request = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
		const shown = vi.fn(() => false);
		HTMLCanvasElement.prototype.checkVisibility = shown;
		const { rerender } = render(<Sparkline history={[0, 20]} seconds={200} smooth />);
		rerender(<Sparkline history={[20, 40]} seconds={200} smooth />);
		expect(request).not.toHaveBeenCalled();
		shown.mockReturnValue(true);
		rerender(<Sparkline history={[40, 60]} seconds={200} smooth />);
		vi.advanceTimersByTime(1000);
		expect(request).toHaveBeenCalled();
		vi.useRealTimers();
		Reflect.deleteProperty(HTMLCanvasElement.prototype, 'checkVisibility');
	});
	it('keeps the themeable wrapper: classes, data-part/data-mode, role, and a canvas (no SVG)', () => {
		const { container } = render(<Sparkline history={[1, 2]} />);
		const wrap = container.querySelector('.sparkline.np-sparkline') as HTMLElement;
		expect(wrap.getAttribute('data-part')).toBe('sparkline');
		expect(wrap.getAttribute('data-mode')).toBe('line');
		expect(wrap.getAttribute('role')).toBe('img');
		expect(wrap.querySelector('canvas[data-part="chart"]')).not.toBeNull();
		expect(container.querySelector('svg')).toBeNull();
	});

	it('resolves colour through the wrapper: a config colour goes inline, else the stylesheet token', () => {
		const { container, rerender } = render(<Sparkline history={[1]} color="currentColor" />);
		const wrap = container.querySelector('.np-sparkline') as HTMLElement;
		expect(wrap.style.color.toLowerCase()).toBe('currentcolor'); // the ticker's inherit case
		rerender(<Sparkline history={[1]} />);
		expect(wrap.style.color).toBe(''); // no inline override → .np-sparkline's --np-accent applies
	});

	it('histogram mode fills one rect per bar plus the baseline axis, and no line stroke', () => {
		render(<Sparkline history={[10, 20]} histogram min={0} max={100} seconds={2} />);
		expect(ctx.fillRect).toHaveBeenCalledTimes(3); // 2 bars + axis
		expect(ctx.stroke).not.toHaveBeenCalled();
	});

	it('axis=false drops the baseline rect', () => {
		render(<Sparkline history={[10, 20]} histogram min={0} max={100} seconds={2} axis={false} />);
		expect(ctx.fillRect).toHaveBeenCalledTimes(2);
	});

	it('line mode strokes the polyline and fills the area under it (fill=false skips the area)', () => {
		const { rerender, container } = render(
			<Sparkline history={[10, 20, 30]} min={0} max={100} seconds={3} />
		);
		expect(container.querySelector('.np-sparkline')?.getAttribute('data-mode')).toBe('line');
		expect(ctx.stroke).toHaveBeenCalledTimes(1);
		expect(ctx.fill).toHaveBeenCalledTimes(1);
		expect(ctx.fillRect).not.toHaveBeenCalled();
		ctx.stroke.mockClear();
		ctx.fill.mockClear();
		rerender(<Sparkline history={[10, 20, 30]} min={0} max={100} seconds={3} fill={false} />);
		expect(ctx.stroke).toHaveBeenCalledTimes(1);
		expect(ctx.fill).not.toHaveBeenCalled();
	});

	it('fills only under the data while the window is still filling up', () => {
		ctx.moveTo.mockClear();
		ctx.lineTo.mockClear();
		render(<Sparkline history={[50, 50]} min={0} max={100} seconds={5} />);
		// The area starts and ends on the baseline right under the first and last sample.
		const [startX, base] = ctx.moveTo.mock.calls[0];
		expect(ctx.lineTo.mock.calls[0][0]).toBe(startX);
		expect(startX).toBeGreaterThan(0);
		expect(ctx.lineTo.mock.calls[2]).toEqual([ctx.lineTo.mock.calls[1][0], base]);
	});

	it('an empty history clears the canvas and draws nothing', () => {
		render(<Sparkline history={[]} />);
		expect(ctx.clearRect).toHaveBeenCalled();
		expect(ctx.stroke).not.toHaveBeenCalled();
		expect(ctx.fillRect).not.toHaveBeenCalled();
	});
});
