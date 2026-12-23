import { describe, expect, it } from 'vitest';
import {
	brightnessUnder,
	effectBoxes,
	effectTime,
	pictureFor,
	placePicture,
	roomAround,
	sameBoxes,
	toneFor,
	type Box
} from './effectScene';

const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });

it('keeps the clock small enough for a shader', () => {
	expect(effectTime(5000)).toBe(5);
	expect(effectTime(400 * 86_400_000 + 5000)).toBe(5);
});

describe('the picture under the effect', () => {
	const resolve = (name: string) => (name === 'loading.png' ? '' : `asset://${name}`);
	const desktop = { kind: 'image', src: 'desk', fit: 'cover', opacity: 1, desktop: true };

	it('is the desktop picture when the monitor has no background of its own', () => {
		expect(pictureFor(undefined, resolve, 'desk')).toEqual({ layers: [desktop], dim: 0 });
		expect(pictureFor(undefined, resolve, null)).toBeNull();
		expect(pictureFor(undefined, resolve, undefined)).toBeUndefined();
	});
	it('is the own background first, with its fit and dimming', () => {
		expect(
			pictureFor({ kind: 'image', src: 'a.png', fit: 'tile', dim: 0.3 }, resolve, undefined)
		).toEqual({
			layers: [{ kind: 'image', src: 'asset://a.png', fit: 'tile', opacity: 1 }],
			dim: 0.3
		});
		expect(pictureFor({ kind: 'color', src: '#123' }, resolve, 'desk')).toEqual({
			layers: [{ kind: 'color', color: '#123', opacity: 1 }],
			dim: 0
		});
	});
	it('has the desktop under a background that lets it through, once that is known', () => {
		const faint = { kind: 'color', src: '#123', opacity: 0.5 } as const;
		const own = { kind: 'color', color: '#123', opacity: 0.5 };
		expect(pictureFor(faint, resolve, 'desk')?.layers).toEqual([desktop, own]);
		expect(pictureFor(faint, resolve, null)?.layers).toEqual([own]);
		expect(pictureFor(faint, resolve, undefined)).toBeUndefined();
		const small = { kind: 'image', src: 'a.png', fit: 'contain' } as const;
		expect(pictureFor(small, resolve, 'desk')?.layers).toHaveLength(2);
	});
	it('waits for a file name to resolve, skips an empty one, and has nothing to read in a video or web page', () => {
		expect(pictureFor({ kind: 'image', src: 'loading.png' }, resolve, null)).toBeUndefined();
		expect(pictureFor({ kind: 'color' }, resolve, 'desk')?.layers).toEqual([desktop]);
		expect(pictureFor({ kind: 'video', src: 'a.mp4' }, resolve, 'desk')).toBeNull();
		expect(pictureFor({ kind: 'web', src: 'https://a' }, resolve, 'desk')).toBeNull();
	});
	it.each([
		['cover', box(0, -50, 200, 200)],
		['contain', box(50, 0, 100, 100)],
		['fill', box(0, 0, 200, 100)],
		['center', box(80, 30, 40, 40)],
		['tile', box(0, 0, 40, 40)]
	] as const)('places a square image with %s as CSS does', (fit, placed) => {
		expect(placePicture(fit, 20, 20, 200, 100, 2)).toEqual(placed);
	});
});

describe('widget groups', () => {
	const column = [box(0, 0, 100, 40), box(0, 44, 100, 40), box(0, 88, 100, 40)];
	const far = box(600, 0, 100, 100);
	it('keeps every widget apart, or joins neighbours', () => {
		expect(effectBoxes([...column, far, box(5, 5, 0, 9)], false)).toEqual([...column, far]);
		expect(effectBoxes([...column, far], true)).toEqual([box(0, 0, 100, 128), far]);
		expect(effectBoxes([], true)).toEqual([]);
	});
	it('joins the closest ones when there are more than fit', () => {
		const row = [0, 100, 1000, 3000].map((x) => box(x, 0, 10, 10));
		expect(effectBoxes(row, false, 3)).toEqual([box(0, 0, 110, 10), row[2], row[3]]);
		expect(effectBoxes(row, true, 1)).toEqual([box(0, 0, 3010, 10)]);
	});
	it('leaves each box room up to its neighbours and the edge', () => {
		expect(roomAround([box(50, 20, 100, 100), box(180, 20, 100, 100)], 400, 300)).toEqual([15, 15]);
		expect(roomAround([box(0, 30, 100, 100)], 400, 300)).toEqual([30]); // docked on the left
		expect(roomAround([box(9, 9, 20, 20), box(9, 9, 20, 20)], 400, 300)).toEqual([0, 0]);
	});
	it('sees when nothing really moved', () => {
		const at = [box(1, 1, 5, 5)];
		expect(sameBoxes(at, [box(1.4, 1, 5, 5)])).toBe(true);
		expect(sameBoxes(at, [box(3, 1, 5, 5)])).toBe(false);
		expect(sameBoxes(at, [])).toBe(false);
	});
});

describe('text on the picture', () => {
	// Left half white, right half black.
	const pixels = [255, 255, 255, 255, 0, 0, 0, 255];
	it('goes by the part under the widgets, or all of it without widgets', () => {
		expect(brightnessUnder(pixels, 2, 1, [box(0, 0, 0.5, 1)])).toBeCloseTo(1);
		expect(brightnessUnder(pixels, 2, 1, [box(0.5, 0, 0.5, 1)])).toBe(0);
		expect(brightnessUnder(pixels, 2, 1, [])).toBeCloseTo(0.5);
		expect(brightnessUnder([], 0, 0, [])).toBe(0);
	});
	it('stays on its side near the middle', () => {
		expect([toneFor(0.9, null), toneFor(0.1, null)]).toEqual(['light', 'dark']);
		expect([toneFor(0.3, 'light'), toneFor(0.35, 'dark')]).toEqual(['light', 'dark']);
	});
});
