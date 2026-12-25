import { describe, expect, it } from 'vitest';
import { arrangeScreens, type Screen } from './desk';

const screen = (key: string, x: number, y: number, w: number, h: number, scale = 1): Screen => ({
	key,
	w: w / scale,
	h: h / scale,
	desk: { x, y, w, h }
});
const place = (...screens: Screen[]) => Object.fromEntries(arrangeScreens(screens));

describe('arrangeScreens', () => {
	it('keeps them where they are on the desk, a little apart', () => {
		expect(
			place(
				screen('main', 0, 0, 1920, 1080),
				screen('right', 1920, 0, 1920, 1080),
				screen('left', -1280, 100, 1280, 800),
				screen('below', 200, 1080, 1280, 800),
				screen('above', 0, -1080, 1920, 1080)
			)
		).toEqual({
			main: { x: 0, y: 0, scale: 1 },
			right: { x: 1968, y: 0, scale: 1 },
			left: { x: -1328, y: 100, scale: 1 },
			below: { x: 200, y: 1317, scale: 1 },
			above: { x: 0, y: -1317, scale: 1 }
		});
		expect(place()).toEqual({});
	});

	it('keeps the sizes of the desk, whatever the scale of a screen is', () => {
		// A 4K screen at 150% with a smaller one centred above it, and a low one below.
		const at = place(
			screen('main', 0, 0, 3840, 2160, 1.5),
			screen('above', 652, -1440, 2560, 1440),
			screen('below', 652, 2160, 2560, 720)
		);
		expect(at.main).toEqual({ x: 0, y: 0, scale: 1.5 });
		expect(at.above).toEqual({ x: 652, y: -1786, scale: 1 });
		expect(at.below).toEqual({ x: 652, y: 2506, scale: 1 });
		// On a Mac the desk is in layout px already.
		const mac = arrangeScreens([
			{ key: 'm', w: 1512, h: 982, desk: { x: 0, y: 0, w: 1512, h: 982 } }
		]);
		expect(mac.get('m')).toEqual({ x: 0, y: 0, scale: 1 });
	});

	it('never puts one over another', () => {
		// On the desk the third fits in the corner. Laid out, the second is too big for that.
		const screens = [
			screen('main', 0, 0, 3840, 2160, 2),
			screen('right', 3840, 0, 1920, 1080),
			screen('corner', 3840, 1080, 1920, 1080),
			screen('under', 0, 2160, 3840, 1080)
		];
		const at = arrangeScreens(screens);
		const boxes = screens.map((s) => ({ ...at.get(s.key)!, w: s.desk.w, h: s.desk.h }));
		for (const [i, p] of boxes.entries())
			for (const q of boxes.slice(i + 1))
				expect(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y).toBe(
					true
				);
	});
	it('goes further left or up where a dense screen left too little room', () => {
		const left = place(
			screen('dense', 0, 400, 400, 1600, 4),
			screen('wide', -800, -800, 1200, 800),
			screen('tall', 400, -800, 800, 1600, 2)
		);
		const up = place(
			screen('dense', -400, 400, 1600, 400, 4),
			screen('tall', 1600, 0, 1200, 1600),
			screen('wide', -1200, -1600, 1600, 1200)
		);
		const clear = (a: number[], b: number[]) =>
			a[0] + a[2] <= b[0] || b[0] + b[2] <= a[0] || a[1] + a[3] <= b[1] || b[1] + b[3] <= a[1];
		const box = ({ x, y }: { x: number; y: number }, w: number, h: number) => [x, y, w, h];
		expect(clear(box(left.wide, 1200, 800), box(left.tall, 400, 800))).toBe(true);
		expect(clear(box(up.wide, 1600, 1200), box(up.tall, 1200, 1600))).toBe(true);
	});
	it.each([
		['right', 3, 2],
		['left', -3, 2],
		['down', 2, 3],
		['up', 2, -3]
	])('goes on %s past one that already stands there', (side, x, y) => {
		// Two that mirror most of the first one, so both belong on the same side of it.
		const flat = side === 'left' || side === 'right';
		const twin = flat ? screen('c', x, -y, 100, 100) : screen('c', -x, y, 100, 100);
		const at = place(screen('a', 0, 0, 100, 100), screen('b', x, y, 100, 100), twin);
		const along = (key: string) => Math.abs(flat ? at[key].x : at[key].y);
		expect(along('c') - along('b')).toBeGreaterThanOrEqual(100);
	});
	it('pushes on past one that is in the way, to every side', () => {
		// Mirrored in all four directions, with a dense screen in the middle.
		for (const [sx, sy] of [
			[1, 1],
			[-1, -1]
		]) {
			const box = (key: string, x: number, y: number, w: number, h: number, scale = 1) =>
				screen(key, sx > 0 ? x : -x - w, sy > 0 ? y : -y - h, w, h, scale);
			for (const screens of [
				[
					box('m', 0, 0, 400, 400, 4),
					box('b', 0, 400, 400, 400),
					box('r', 400, 0, 400, 800),
					box('c', 400, 800, 100, 100)
				],
				[
					box('m', 0, 0, 400, 400, 4),
					box('r', 400, 0, 400, 400),
					box('b', 0, 400, 800, 400),
					box('c', 800, 400, 100, 100)
				]
			]) {
				const at = arrangeScreens(screens);
				const boxes = screens.map((s) => ({ ...at.get(s.key)!, w: s.desk.w, h: s.desk.h }));
				for (const [i, p] of boxes.entries())
					for (const q of boxes.slice(i + 1))
						expect(
							p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y
						).toBe(true);
			}
		}
	});
});
