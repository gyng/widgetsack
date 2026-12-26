import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { createTelemetryHub } from '../../core/telemetry';
import { readings } from '../../core/vectorDisplay';
import { TelemetryHubContext } from '../telemetryContext';
import VectorDisplayHost from '../VectorDisplayHost';
import WidgetHost from '../WidgetHost';
import PaletteThumb from '../PaletteThumb';
import VectorDisplay from './VectorDisplay';

const ctx = {
	drawImage: vi.fn(),
	scale: vi.fn(),
	setTransform: vi.fn(),
	translate: vi.fn(),
	save: vi.fn(),
	restore: vi.fn(),
	clearRect: vi.fn(),
	fill: vi.fn(),
	stroke: vi.fn(),
	rotate: vi.fn(),
	fillText: vi.fn(),
	createRadialGradient: () => ({ addColorStop: vi.fn() }),
	createConicGradient: () => ({ addColorStop: vi.fn() })
};
const fixed = {
	...ctx,
	font: '',
	measureText: (text: string) => ({ width: text.length * 12 }),
	strokeText: vi.fn(),
	drawImage: vi.fn(),
	clearRect: vi.fn(),
	stroke: vi.fn(),
	fill: vi.fn(),
	fillText: vi.fn()
};
const load = vi.fn<FontFaceSet['load']>();
const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
let shown = true;
let mode: MediaQueryList;
let resize: ResizeObserverCallback;
let width = 900;
const sample = (value: number) =>
	readings(
		{
			cpu: { value: { kind: 'scalar', value }, history: [value] },
			gpu: { value: { kind: 'scalar', value: 45 }, history: [45] }
		},
		[[value], [25], [5], [15]]
	);
beforeEach(() => {
	load.mockResolvedValue([]);
	Object.defineProperty(document, 'fonts', { configurable: true, value: { load } });
	vi.useFakeTimers();
	vi.stubGlobal(
		'Path2D',
		class {
			moveTo() {}
			lineTo() {}
			arc() {}
			roundRect() {}
		}
	);
	vi.stubGlobal(
		'ResizeObserver',
		class {
			constructor(cb: ResizeObserverCallback) {
				resize = cb;
			}
			observe() {}
			disconnect() {}
		}
	);
	vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
		this: HTMLCanvasElement
	) {
		return (this.isConnected ? ctx : fixed) as unknown as CanvasRenderingContext2D;
	});
	width = 900;
	shown = true;
	vi.spyOn(HTMLCanvasElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
	vi.spyOn(HTMLCanvasElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
	vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(2);
	vi.stubGlobal('matchMedia', () => mode);
	mode = Object.assign(new EventTarget(), { matches: false }) as MediaQueryList;
	HTMLCanvasElement.prototype.checkVisibility = () => shown;
});
afterEach(() => {
	if (originalFonts) Object.defineProperty(document, 'fonts', originalFonts);
	else Reflect.deleteProperty(document, 'fonts');
	Reflect.deleteProperty(HTMLCanvasElement.prototype, 'checkVisibility');
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.useRealTimers();
	vi.clearAllMocks();
});
const tick = (ms: number) =>
	act(() => {
		vi.advanceTimersByTime(ms);
	});
it('paints a seeded catalog thumbnail when measurement ends without a resize or another sample', () => {
	let enter!: () => void;
	vi.stubGlobal(
		'IntersectionObserver',
		class {
			constructor(cb: IntersectionObserverCallback) {
				enter = () =>
					cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
			}
			observe() {}
			disconnect() {}
		}
	);
	HTMLCanvasElement.prototype.checkVisibility = function () {
		return this.closest<HTMLElement>('.st-thumb > span')!.style.visibility !== 'hidden';
	};
	vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(
		new DOMRect(0, 0, 180, 120)
	);
	const view = render(<PaletteThumb type="vectordisplay" />);
	act(() => enter());
	expect(view.container.querySelector('canvas')).toBeTruthy();
	expect(ctx.drawImage).not.toHaveBeenCalled();
	tick(150);
	expect(ctx.drawImage).toHaveBeenCalled();
	view.unmount();
});

it('sizes terrain subscriptions and the process footer from the same canvas inside the slot', () => {
	const hub = createTelemetryHub();
	hub.ingest({
		sensor: 'proc.list',
		ts_ms: 1000,
		value: { kind: 'json', value: [{ name: '作業', pct: 4, bytes: 1024 }] }
	});
	const instance = {
		id: 'v',
		type: 'vectordisplay',
		config: { display: 'terrain' },
		rect: { x: 0, y: 0, w: 600, h: 400 }
	};
	const slot = (w: number, h: number) => (
		<WidgetHost flow hub={hub} instance={instance} rect={{ x: 0, y: 0, w, h }} />
	);
	const gated = () =>
		hub
			.activeSensorIds()
			.filter((id) => /^(proc|disk)\./.test(id))
			.sort();
	width = 740;
	const height = vi.spyOn(HTMLCanvasElement.prototype, 'clientHeight', 'get').mockReturnValue(490);
	const view = render(slot(760, 510));
	expect(gated()).toEqual([]);
	expect(view.getByRole('img')).not.toHaveAccessibleName(/作業/);
	// The browser rounds the fractional slot to 750 CSS pixels before backing-store scaling.
	vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(1.25);
	width = 750;
	height.mockReturnValue(500);
	view.rerender(slot(749.75, 500));
	act(() => resize([], {} as ResizeObserver));
	tick(150);
	expect(gated()).toEqual(['disk.c.read', 'disk.c.write', 'proc.list']);
	expect(fixed.fillText.mock.calls.some(([word]) => word === '作業')).toBe(true);
	width = 749;
	act(() => resize([], {} as ResizeObserver));
	tick(150);
	expect(gated()).toEqual([]);
	expect(view.getByRole('img')).not.toHaveAccessibleName(/作業/);
	view.unmount();
});

it('removes a silent process list from the radar and its accessible name as CPU samples advance', () => {
	const hub = createTelemetryHub();
	hub.ingest({
		sensor: 'proc.list',
		ts_ms: 1000,
		value: { kind: 'json', value: [{ name: '作業', pct: 4, bytes: 1024 }] }
	});
	const radar = (ts_ms: number) => {
		hub.ingest({ sensor: 'cpu.total', ts_ms, value: { kind: 'scalar', value: 10 } });
		const sensors = {
			cpu: hub.sensor('cpu.total').getSnapshot(),
			jobs: hub.sensor('proc.list').getSnapshot()
		};
		return (
			<TelemetryHubContext.Provider value={hub}>
				<VectorDisplayHost sensors={sensors} />
			</TelemetryHubContext.Provider>
		);
	};
	const view = render(radar(1000));
	expect(view.getByRole('img')).toHaveAccessibleName(/作業/);
	fixed.fillText.mockClear();
	view.rerender(radar(60000));
	tick(100);
	expect(view.getByRole('img')).not.toHaveAccessibleName(/作業/);
	expect(fixed.fillText).not.toHaveBeenCalled();
	view.unmount();
});
it('repaints still readings with the requested face once it loads, at whole device pixels', async () => {
	width = 391;
	vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(1.25);
	load.mockResolvedValue([{} as FontFace]);
	const data = sample(72);
	const view = render(<VectorDisplay display="scope" data={data} persistence={0} />);
	expect(load).toHaveBeenCalledWith(expect.stringContaining('Geist Pixel'));
	expect(fixed.fillText).not.toHaveBeenCalled();
	await act(async () => {
		await Promise.resolve();
	});
	tick(200);
	expect(fixed.font).toContain('Geist Pixel');
	expect(fixed.strokeText).toHaveBeenCalled();
	expect(fixed.fillText.mock.calls.some(([word]) => word === 'CPU')).toBe(true);
	for (const [, x, y] of fixed.fillText.mock.calls) {
		expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true);
	}
	expect(ctx.drawImage).toHaveBeenCalledTimes(2);
	fixed.fillText.mockClear();
	view.rerender(<VectorDisplay display="scope" data={data} persistence={0} lettering="strokes" />);
	expect(load).toHaveBeenCalledOnce();
	expect(fixed.fillText).not.toHaveBeenCalled();
	view.unmount();
});
it('continues with strokes after a load failure and ignores a late success on disposal', async () => {
	load.mockRejectedValueOnce(new Error('font unavailable')).mockResolvedValueOnce([{} as FontFace]);
	const props = { display: 'terrain', lettering: 'pixel', persistence: 0, data: sample(90) };
	const view = render(<VectorDisplay {...props} />);
	await act(async () => {
		await Promise.resolve();
	});
	expect(fixed.stroke).toHaveBeenCalled();
	view.unmount();
	render(<VectorDisplay {...props} />).unmount();
	await act(async () => {
		await Promise.resolve();
	});
	tick(200);
	expect(load).toHaveBeenCalledTimes(2);
	expect(fixed.fillText).not.toHaveBeenCalled();
	expect(ctx.drawImage).toHaveBeenCalledTimes(2);
});
it('drops echoes and interpolation across a sample gap even when the scope stays visible', () => {
	const scope = (value: number, ts: number) => (
		<VectorDisplay
			display="scope"
			persistence={6}
			data={readings(
				{
					cpu: { value: { kind: 'scalar', value }, history: [value], historyTs: [ts] }
				},
				[]
			)}
		/>
	);
	const view = render(scope(10, 0));
	view.rerender(scope(40, 3500));
	tick(200);
	expect(ctx.drawImage.mock.calls.length).toBeGreaterThan(2);
	ctx.drawImage.mockClear();
	view.rerender(scope(70, 7001));
	tick(1000);
	expect(ctx.drawImage).toHaveBeenCalledOnce();
	view.unmount();
});

it('coalesces burst readings without replaying an unchanged trace', () => {
	const view = render(<VectorDisplay display="scope" data={sample(30)} />);
	view.rerender(<VectorDisplay display="scope" data={sample(70)} />);
	view.rerender(<VectorDisplay display="scope" data={sample(30)} />);
	expect(ctx.drawImage).toHaveBeenCalledTimes(1);
	tick(2000);
	expect(ctx.drawImage).toHaveBeenCalledTimes(2);
	view.unmount();
});
it('can sweep without filling the tube or leaving a fan', () => {
	const view = render(<VectorDisplay data={sample(28)} persistence={0} glass={false} />);
	tick(250);
	expect(ctx.rotate).toHaveBeenCalled();
	expect(ctx.fill).not.toHaveBeenCalled();
	view.unmount();
});
it('lets a long exposure expire even if the inputs disappear during a transition', () => {
	const scope = (data: ReturnType<typeof sample>) => (
		<VectorDisplay data={data} display="scope" persistence={6} />
	);
	const view = render(scope(sample(20)));
	for (const cpu of [60, 50, 14, 75]) {
		tick(1000);
		view.rerender(scope(sample(cpu)));
	}
	tick(180);
	view.rerender(scope(readings({}, [])));
	tick(11000);
	const count = ctx.drawImage.mock.calls.length;
	tick(1500);
	expect(ctx.drawImage).toHaveBeenCalledTimes(count);
	view.unmount();
});
it('draws a single sharp radar and stops when covered, hidden or motion is reduced', () => {
	const view = render(
		<VectorDisplay data={{ ...sample(91), jobs: [{ name: '作業', pct: 2, bytes: 1024 }] }} />
	);
	expect(fixed.fillText).toHaveBeenCalledOnce();
	const canvas = view.getByRole('img', { name: /Process radar, CPU 91%/ });
	expect(canvas).toHaveProperty('width', 1800);
	resize([], {} as ResizeObserver);
	expect(ctx.drawImage).toHaveBeenCalledTimes(2);
	const fan = ctx.drawImage.mock.calls[1][0] as HTMLCanvasElement;
	const strokes = fixed.stroke.mock.calls.length;
	tick(1000);
	expect(ctx.rotate.mock.calls.length).toBeGreaterThan(4);
	expect(ctx.rotate.mock.calls.length).toBeLessThanOrEqual(21);
	expect(fixed.stroke).toHaveBeenCalledTimes(strokes);
	expect(fixed.fill).toHaveBeenCalledTimes(3);
	expect(fixed.fillText).toHaveBeenCalledOnce();
	const cache = ctx.drawImage.mock.calls[0][0] as HTMLCanvasElement;
	expect(cache.width).toBe(1800);
	shown = false;
	tick(100);
	expect(cache.width).toBe(0);
	expect(fan.width).toBe(0);
	const count = ctx.drawImage.mock.calls.length;
	tick(1000);
	expect(ctx.drawImage).toHaveBeenCalledTimes(count);
	shown = true;
	const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
	document.dispatchEvent(new Event('visibilitychange'));
	tick(500);
	expect(ctx.drawImage).toHaveBeenCalledTimes(count);
	visibility.mockReturnValue('visible');
	document.dispatchEvent(new Event('visibilitychange'));
	tick(200);
	expect(cache.width).toBe(1800);
	expect(ctx.drawImage.mock.calls.length).toBeGreaterThan(count);
	Object.assign(mode, { matches: true });
	mode.dispatchEvent(new Event('change'));
	ctx.rotate.mockClear();
	ctx.drawImage.mockClear();
	view.rerender(<VectorDisplay data={sample(13)} />);
	tick(1000);
	expect(ctx.drawImage).toHaveBeenCalledTimes(1);
	expect(ctx.rotate).not.toHaveBeenCalled();
	view.unmount();
	expect(cache.width).toBe(0);
});
it.each(['terrain', 'scope', 'turbine'])(
	'ends %s afterglow and never animates zero persistence',
	(display) => {
		const props = { display, glass: false, persistence: 0.3 };
		const view = render(<VectorDisplay {...props} data={sample(5)} />);
		tick(1000);
		expect(ctx.drawImage).toHaveBeenCalledTimes(1);
		view.rerender(<VectorDisplay {...props} data={sample(75)} />);
		tick(2000);
		const calls = ctx.drawImage.mock.calls.length;
		expect(calls).toBeGreaterThan(3);
		tick(1000);
		expect(ctx.drawImage).toHaveBeenCalledTimes(calls);
		expect(ctx.fill).not.toHaveBeenCalled();
		view.rerender(<VectorDisplay display={display} persistence={0} data={sample(99)} />);
		tick(1000);
		expect(ctx.drawImage).toHaveBeenCalledTimes(calls + 1);
		view.unmount();
	}
);
it('takes only live thread usage from the hub and can start with no room or context', () => {
	const hub = createTelemetryHub();
	for (const [sensor, ts_ms] of [
		['cpu.core.2', 5000],
		['cpu.core.0', 5000],
		['cpu.core.2.freq', 5000],
		['cpu.core.1', 1]
	] as const)
		hub.ingest({ sensor, ts_ms, value: { kind: 'scalar', value: 32 } });
	width = 0;
	const view = render(
		<TelemetryHubContext.Provider value={hub}>
			<VectorDisplayHost sensors={{}} display="turbine" />
		</TelemetryHubContext.Provider>
	);
	expect(ctx.drawImage).not.toHaveBeenCalled();
	width = 250;
	resize([], {} as ResizeObserver);
	tick(200);
	expect(fixed.stroke).toHaveBeenCalled();
	vi.spyOn(HTMLCanvasElement.prototype, 'clientHeight', 'get').mockReturnValue(175);
	resize([], {} as ResizeObserver);
	tick(200);
	expect(view.getByRole('img')).toHaveProperty('height', 350);
	view.unmount();
	vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
	render(<VectorDisplayHost sensors={{}} />);
});
