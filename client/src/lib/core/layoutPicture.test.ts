import { expect, it } from 'vitest';
import { layoutPicture, PICTURE } from './layoutPicture';
import { container, emptyRoot, leaf, type LayoutNode, type MonitorLayout } from './layoutTree';
import { createWidget } from './widget';

const box = (id: string, x: number, y: number, w: number, h: number) =>
	leaf({ ...createWidget('text', id), rect: { x, y, w, h } });
const free = (over: Partial<MonitorLayout>): MonitorLayout => ({
	root: emptyRoot(),
	floating: [],
	mode: 'free',
	...over
});
const round = (monitor: MonitorLayout) =>
	layoutPicture(monitor).map(({ x, y, w, h }) => [x, y, w, h].map(Math.round));

it('draws what is placed freely where it is, on a screen as large as it needs', () => {
	expect(round(free({ floating: [box('a', 960, 540, 960, 540)] }))).toEqual([[32, 20, 32, 20]]);
	expect(round(free({ floating: [box('a', 1920, 1080, 1920, 1080)] }))).toEqual([[32, 20, 32, 20]]);
	expect(layoutPicture(free({}))).toEqual([]);
});

it('fits what is in cells, so something for the right edge of any screen is at the right', () => {
	const [rect] = layoutPicture({
		root: emptyRoot(),
		floating: [box('a', 100_000, 24, 276, 126)],
		mode: 'grid'
	});
	expect(rect.x + rect.w).toBeGreaterThan(PICTURE.w * 0.97);
	expect(rect.x + rect.w).toBeLessThanOrEqual(PICTURE.w);
});

it('draws rows, columns and grids by how large their widgets are', () => {
	const pair = (): LayoutNode[] => [box('a', 0, 0, 480, 270), box('b', 0, 0, 480, 540)];
	const root = (node: LayoutNode) => free({ root: container('root', 'col', [node]) });
	expect(round(root(container('r', 'row', pair())))).toEqual([
		[0, 0, 16, 10],
		[16, 0, 16, 20]
	]);
	expect(round(root(container('c', 'col', pair())))).toEqual([
		[0, 0, 16, 10],
		[0, 10, 16, 20]
	]);
	expect(round(root(container('g', 'grid', pair(), { cols: 2 })))).toEqual([
		[0, 0, 16, 20],
		[16, 0, 16, 20]
	]);
	// More than there is room for shares it.
	const tall = [box('a', 0, 0, 480, 1080), box('b', 0, 0, 480, 1080)];
	expect(round(root(container('c', 'col', tall)))).toEqual([
		[0, 0, 16, 20],
		[0, 20, 16, 20]
	]);
});
