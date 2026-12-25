// Puts core/dragPhysics on screen. It only sets `rotate`, `scale` and `translate`, which no widget uses,
// so it never changes where things are: hit testing and the layout read the real positions.
import type { Rect } from '../../core/layout';
import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';
import { atRest, leanAt, SPRING, stepLean, type Lean } from '../../core/dragPhysics';

const SETTLE = { duration: 420, easing: SPRING };
const LIFT = 1.02;

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export type Swing = { move: (x: number) => void; drop: () => void };
const STILL: Swing = { move: () => {}, drop: () => {} };

/** Lifts what was picked up, and lets it lean from where it is held. */
export function startSwing(el: HTMLElement | null, x: number, y: number): Swing {
	if (!el || calm()) return STILL;
	const box = el.getBoundingClientRect();
	const { style } = el;
	style.transformOrigin = `${((x - box.left) / box.width) * 100}% ${((y - box.top) / box.height) * 100}%`;
	style.scale = `${LIFT}`;
	let lean: Lean = { angle: 0, speed: 0 };
	let velocity = 0;
	let pointer = x;
	let seen = x;
	let last = 0;
	let frame = 0;
	const tick = (now: number) => {
		const dt = last ? (now - last) / 1000 : 1 / 60;
		last = now;
		velocity += ((pointer - seen) / Math.max(dt, 1 / 240) - velocity) * 0.25;
		seen = pointer;
		lean = stepLean(lean, leanAt(velocity, box.width), dt);
		style.rotate = `${lean.angle.toFixed(3)}deg`;
		// Held still: stop until the pointer moves again.
		const idle = Math.abs(velocity) < 1 && atRest(lean);
		if (idle) last = 0;
		frame = idle ? 0 : requestAnimationFrame(tick);
	};
	return {
		move: (to) => {
			pointer = to;
			frame ||= requestAnimationFrame(tick);
		},
		drop: () => {
			cancelAnimationFrame(frame);
			const from = { rotate: style.rotate || '0deg', scale: style.scale };
			style.rotate = '';
			style.scale = '';
			const settle = el.animate([from, { rotate: '0deg', scale: '1' }], SETTLE);
			settle.onfinish = () => (style.transformOrigin = '');
		}
	};
}

type Point = { x: number; y: number };
const THING = '[data-id], [data-w]';
const idOf = (el: HTMLElement) => el.dataset.id ?? el.dataset.w!;
const centre = (el: HTMLElement): Point => {
	const r = el.getBoundingClientRect();
	return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};

/** Lets widgets slide: aside while something is held over them, and into place once it is dropped. */
export function useSlide(world: RefObject<HTMLElement | null>, zoom: number) {
	const from = useRef<Map<string, Point> | null>(null);
	const parted = useRef<Map<string, HTMLElement>>(new Map());
	const things = useCallback(
		() => [...(world.current?.querySelectorAll<HTMLElement>(THING) ?? [])],
		[world]
	);

	const part = useCallback(
		(moves: ReadonlyMap<string, Point>) => {
			const now = parted.current;
			for (const [id, { style }] of now) if (!moves.has(id)) style.translate = '0px 0px';
			if (!moves.size || calm()) return;
			for (const [id, move] of moves) {
				const el =
					now.get(id) ??
					world.current?.querySelector<HTMLElement>(
						`[data-id="${CSS.escape(id)}"], [data-w="${CSS.escape(id)}"]`
					);
				if (!el) continue;
				now.set(id, el);
				el.style.transition = 'translate 180ms ease-out';
				el.style.translate = `${move.x}px ${move.y}px`;
			}
		},
		[world]
	);

	/** Call right before a change: after the next render, everything slides from where it was, or only
	 * `ids`. */
	const slide = useCallback(
		(ids?: readonly string[]) => {
			// A widget in a slot has the slot's id. It comes later, so its place counts: it is what was dragged.
			if (!calm())
				from.current = new Map(
					things()
						.map((el) => [idOf(el), centre(el)] as const)
						.filter(([id]) => !ids || ids.includes(id))
				);
			for (const { style } of parted.current.values()) {
				style.transition = '';
				style.translate = '';
			}
			parted.current.clear();
		},
		[things]
	);

	// Every render, as any of them can be the one that applies the change.
	useLayoutEffect(() => {
		const start = from.current;
		if (!start) return;
		from.current = null;
		const moved = new Map<Element, Point>();
		// Measure all of them first: an animation that has started would move what is inside it.
		for (const el of things()) {
			const was = start.get(idOf(el));
			const now = centre(el);
			if (was) moved.set(el, { x: (was.x - now.x) / zoom, y: (was.y - now.y) / zoom });
		}
		for (const [el, { x, y }] of moved) {
			const outer = moved.get(el.parentElement!.closest(THING)!) ?? { x: 0, y: 0 };
			const dx = x - outer.x;
			const dy = y - outer.y;
			if (Math.abs(dx) + Math.abs(dy) < 1) continue;
			el.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0px 0px' }], SETTLE);
		}
	});

	/** A resize that goes from one size to the next: it stretches there. */
	const stretch = useCallback(
		(id: string, was: Rect, now: Rect) => {
			const name = CSS.escape(id);
			const el = world.current?.querySelector<HTMLElement>(
				`[data-id="${name}"], [data-w="${name}"]`
			);
			if (!el || calm()) return;
			const at = ({ x, y, w, h }: Rect) => ({
				translate: `${x - now.x}px ${y - now.y}px`,
				width: `${w}px`,
				height: `${h}px`
			});
			el.animate([at(was), at(now)], { duration: 160, easing: 'ease-out' });
		},
		[world]
	);

	return { part, slide, stretch };
}
