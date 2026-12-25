import { act, render, renderHook } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startSwing, useSlide } from './dragMotion';

let frame: FrameRequestCallback | null = null;
const animated: { id: string; keys: Keyframe[]; done: Animation }[] = [];
const reduceMotion = (matches: boolean) =>
	vi.stubGlobal('matchMedia', () => ({ matches }) as MediaQueryList);

beforeEach(() => {
	animated.length = 0;
	frame = null;
	reduceMotion(false);
	vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => ((frame = cb), 1));
	vi.stubGlobal('cancelAnimationFrame', () => (frame = null));
	vi.spyOn(Element.prototype, 'animate').mockImplementation(function (this: Element, keys) {
		const done = {} as Animation;
		animated.push({ id: (this as HTMLElement).dataset.id!, keys: keys as Keyframe[], done });
		return done;
	});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const run = (from: number, frames: number) => {
	let i = 0;
	for (; i < frames && frame; i++) {
		const now = frame;
		frame = null;
		now(from + i * 16);
	}
	return i;
};

it('lifts and leans from where it is held, rests when held still, and settles', () => {
	const el = document.createElement('div');
	el.getBoundingClientRect = () => new DOMRect(100, 100, 200, 50);
	const swing = startSwing(el, 150, 150);
	expect(el.style).toMatchObject({ scale: '1.02', transformOrigin: '25% 100%' });
	swing.move(400);
	run(16, 6);
	expect(parseFloat(el.style.rotate)).toBeGreaterThan(0.2);
	expect(run(200, 1000)).toBeLessThan(1000);
	expect(frame).toBeNull();
	swing.move(300);
	expect(frame).not.toBeNull();
	run(9000, 4);
	const angle = el.style.rotate;
	swing.drop();
	expect(frame).toBeNull();
	expect(el.style).toMatchObject({ scale: '', rotate: '' });
	expect(animated[0].keys[0]).toEqual({ rotate: angle, scale: '1.02' });
	animated[0].done.onfinish!({} as AnimationPlaybackEvent);
	expect(el.style.transformOrigin).toBe('');
	startSwing(el, 150, 150).drop();
	expect(animated[1].keys[0]).toEqual({ rotate: '0deg', scale: '1.02' });
});

type Slide = ReturnType<typeof useSlide>;
function World({ x, onSlide }: { x: number; onSlide: (slide: Slide) => void }) {
	const ref = useRef<HTMLDivElement>(null);
	onSlide(useSlide(ref, 2));
	const at = (left: number) => (el: HTMLElement | null) => {
		if (el) el.getBoundingClientRect = () => new DOMRect(left, 0, 10, 10);
	};
	return (
		<div ref={ref}>
			<div data-id="box" ref={at(x)}>
				<div data-w="inside" ref={at(x + 5)} />
			</div>
			<div data-id="still" ref={at(0)} />
			{x > 0 && <div data-id="new" ref={at(9)} />}
		</div>
	);
}
let slide: Slide;
const show = (x: number) => <World x={x} onSlide={(s) => (slide = s)} />;
const el = (id: string) => document.querySelector<HTMLElement>(`[data-id="${id}"]`)!;

it('slides what moved from where it was, once, and never twice for what is inside it', () => {
	const view = render(show(0));
	slide.slide();
	view.rerender(show(100));
	expect(animated.map(({ id, keys }) => [id, keys[0].translate])).toEqual([['box', '-50px 0px']]);
	view.rerender(show(300));
	expect(animated).toHaveLength(1);
});

it('makes room, closes it again, and starts the slide from there', () => {
	render(show(0));
	const move = { x: 0, y: 6 };
	slide.part(
		new Map([
			['gone', move],
			['still', move]
		])
	);
	expect(el('still').style.translate).toBe('0px 6px');
	slide.part(new Map([['box', move]]));
	expect(el('still').style.translate).toBe('0px 0px');
	slide.part(new Map([['box', move]]));
	slide.slide();
	expect(el('box').style.translate).toBe('');
	expect(el('still').style.transition).toBe('');
});

it('keeps everything still with reduced motion, or without a canvas', () => {
	reduceMotion(true);
	const view = render(show(0));
	startSwing(el('box'), 0, 0).move(500);
	startSwing(null, 0, 0).drop();
	slide.part(new Map([['box', { x: 6, y: 0 }]]));
	slide.slide();
	view.rerender(show(100));
	expect([frame, animated, el('box').style.translate, el('box').style.scale]).toEqual([
		null,
		[],
		'',
		''
	]);
	reduceMotion(false);
	view.unmount();
	act(() => slide.part(new Map([['box', { x: 6, y: 0 }]])));
	slide.slide();
	expect(animated).toEqual([]);
});

it('stretches a widget from one size to the next, unless motion is reduced', () => {
	const world = document.createElement('div');
	world.innerHTML = '<div data-id="a" data-w="a"></div>';
	const { result } = renderHook(() => useSlide({ current: world }, 1));
	const slide = result.current;
	const was = { x: 10, y: 10, w: 100, h: 100 };
	const now = { x: 10, y: 10, w: 220, h: 100 };
	slide.stretch('gone', was, now);
	expect(animated).toEqual([]);
	slide.stretch('a', was, now);
	expect(animated[0].keys).toEqual([
		{ translate: '0px 0px', width: '100px', height: '100px' },
		{ translate: '0px 0px', width: '220px', height: '100px' }
	]);
	reduceMotion(true);
	slide.stretch('a', now, was);
	expect(animated).toHaveLength(1);
});

it('slides only what it is told to', () => {
	const view = render(show(0));
	slide.slide(['still']);
	view.rerender(show(100));
	expect(animated).toEqual([]);
});
