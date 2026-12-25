import { describe, expect, it } from 'vitest';
import { cellsOf, rectOf } from './cells';
import {
	cellsFor,
	fitted,
	floatingBox,
	keepInMode,
	modeOf,
	movesOf,
	shiftInCells
} from './layoutMode';
import type { Rect } from './layout';
import {
	container,
	emptyMonitorLayout,
	group,
	isContainer,
	leaf,
	type Container,
	type LayoutNode,
	type MonitorLayout
} from './layoutTree';
import { createWidget } from './widget';

// 8 × 4 cells of 100 px with 20 px between and around them.
const area = { x: 0, y: 0, w: 980, h: 500 };
const grid = { cols: 8, gap: 20 };
const cells = cellsOf(grid, area);
const at = (col: number, row: number, w = 1, h = 1) => rectOf({ col, row, w, h }, cells);
const gauge = (id: string, rect: Rect) => leaf({ ...createWidget('gauge', id), rect });
const panel = (id: string, config?: Partial<Rect>) =>
	leaf(group(id, { w: 100, h: 100 }, leaf(createWidget('clock', `${id}-in`)), { config }));
const monitor = (...floating: MonitorLayout['floating']): MonitorLayout => {
	const empty = emptyMonitorLayout();
	const root = { ...empty.root, children: [leaf(createWidget('clock', 'flow'))] };
	return { ...empty, root, floating, mode: 'grid', grid };
};
const boxes = new Map([['flow', at(0, 0)]]);
const measured = { area, boxes };
const where = (m: MonitorLayout) => Object.fromEntries(movesOf(m).map((x) => [x.id, x.rect]));

describe('floatingBox', () => {
	it('is the place of a widget, or of a group with its own size', () => {
		expect(floatingBox(gauge('a', at(1, 1)))).toEqual(at(1, 1));
		expect(floatingBox(panel('g'))).toEqual({ x: 0, y: 0, w: 100, h: 100 });
		expect(floatingBox(panel('g', { x: 5, y: 6, w: 7, h: 8 }))).toEqual({ x: 5, y: 6, w: 7, h: 8 });
	});
});

describe('modeOf', () => {
	it('is free for a layout from before there were modes, and a grid for a bare one', () => {
		const old = { ...monitor(), mode: undefined };
		expect(modeOf(old)).toBe('free');
		expect(modeOf(emptyMonitorLayout())).toBe('grid');
		expect(modeOf({ ...old, mode: 'flow' })).toBe('flow');
		expect(cellsFor(old, area)).toBeNull();
		expect(cellsFor(emptyMonitorLayout(), { x: 0, y: 0, w: 1920, h: 1080 })!.cols).toBe(12);
	});
});

describe('grid mode', () => {
	it('fits everything when it is turned on or its cells change', () => {
		const free: MonitorLayout = {
			...monitor(gauge('a', { x: 5, y: 5, w: 90, h: 90 }), panel('g')),
			mode: 'free'
		};
		const on = keepInMode(free, { ...free, mode: 'grid' }, measured);
		expect(on.root.children).toEqual([]);
		// What was in the main column is on the grid too.
		const [g, a, flow] = ['g', 'a', 'flow'].map((id) => where(on)[id]);
		expect(new Set([g, a, flow].map((r) => `${r.x},${r.y}`)).size).toBe(3);
		const wide = keepInMode(on, { ...on, grid: { cols: 2, gap: 20 } }, measured);
		expect(where(wide)).not.toEqual(where(on));
	});

	it('starts with the first widget on a bare monitor', () => {
		const bare = emptyMonitorLayout();
		const one = { ...bare, floating: [gauge('a', { x: 33, y: 28, w: 100, h: 100 })] };
		expect(keepInMode(bare, one, measured)).toMatchObject({ mode: 'grid', grid: { gap: 24 } });
		expect(keepInMode({ ...bare, mode: 'free' }, { ...one, mode: undefined }, measured).mode).toBe(
			undefined
		);
	});

	it('only touches what an edit changed', () => {
		const odd = { x: 333, y: 333, w: 50, h: 50 };
		const before = monitor(gauge('odd', odd), gauge('a', at(5, 0)));
		const after = { ...before, floating: [...before.floating, panel('g', { x: 610, y: 25 })] };
		expect(where(keepInMode(before, after, measured))).toEqual({
			odd,
			a: at(5, 0),
			g: at(4, 0)
		});
		expect(keepInMode(before, before, measured)).toBe(before);
	});

	it('keeps a condition by making a group of what it hides', () => {
		const rule = { kind: 'sensor', sensorId: 'cpu.total', op: '>', value: '5' } as const;
		const hidden = container('c', 'row', [leaf(createWidget('clock', 'in'))], { condition: rule });
		const m = { ...monitor(panel('c-group', at(6, 2))), mode: 'free' as const };
		m.root = { ...m.root, children: [hidden, leaf(createWidget('clock', 'unmeasured'))] };
		const box = { x: 300, y: 200, w: 220, h: 100 };
		const on = keepInMode(m, { ...m, mode: 'grid' }, { area, boxes: new Map([['c', box]]) });
		expect(on.floating.find((node) => node.id === 'c-group-2')!.unit).toMatchObject({
			size: { w: 220, h: 100 },
			child: { id: 'c', condition: rule }
		});
		expect(keepInMode(m, { ...m, mode: 'grid' }, { area, boxes: new Map() }).floating).toHaveLength(
			3
		);
	});
});

describe('free mode', () => {
	it('leaves everything where it was, and edits as they are', () => {
		const flow: MonitorLayout = { ...monitor(), mode: 'flow' };
		const free = keepInMode(flow, { ...flow, mode: 'free' }, measured);
		expect(where(free)).toEqual({ flow: at(0, 0) });
		const more = { ...free, floating: [...free.floating, gauge('b', at(0, 0))] };
		expect(keepInMode(free, more, measured)).toBe(more);
	});
});

describe('flow mode', () => {
	const toFlow = (...floating: MonitorLayout['floating']) => {
		const free: MonitorLayout = { ...monitor(...floating), mode: 'free' };
		free.root = { ...free.root, children: [] };
		return keepInMode(free, { ...free, mode: 'flow' }, measured);
	};
	/** The tree as text: row[...] and col[...] with ids. */
	const shape = (node: LayoutNode): string =>
		isContainer(node) ? `${node.kind}[${node.children.map(shape).join(' ')}]` : node.id;

	it('makes columns of what is there, and keeps its sides', () => {
		const flow = toFlow(
			gauge('right', { x: 860, y: 380, w: 100, h: 100 }),
			gauge('a', { x: 20, y: 20, w: 100, h: 100 }),
			gauge('b', { x: 20, y: 140, w: 100, h: 100 })
		);
		expect(flow.floating).toEqual([]);
		expect(shape(flow.root)).toBe('col[row[col[a b] col[right]]]');
		expect(flow.root).toMatchObject({ id: 'root', pad: 20 });
		expect(flow.root.children[0]).toMatchObject({
			justify: 'between',
			children: [{ justify: 'start', gap: 20 }, { justify: 'end' }]
		});
	});

	it('divides a panel into rows and columns, and stacks what overlaps', () => {
		const flow = toFlow(
			gauge('head', { x: 400, y: 200, w: 220, h: 40 }),
			gauge('l', { x: 400, y: 250, w: 100, h: 60 }),
			gauge('r', { x: 520, y: 250, w: 100, h: 60 }),
			gauge('p', { x: 400, y: 320, w: 100, h: 60 }),
			gauge('q', { x: 450, y: 350, w: 100, h: 60 })
		);
		expect(shape(flow.root)).toBe('col[row[col[head row[l r] col[p q]]]]');
		expect(flow.root.children[0]).toMatchObject({ justify: 'center' });
	});

	it('divides further where a row holds things on top of each other', () => {
		const flow = toFlow(
			gauge('tall', { x: 20, y: 20, w: 460, h: 460 }),
			gauge('up', { x: 500, y: 20, w: 460, h: 220 }),
			gauge('down', { x: 500, y: 260, w: 460, h: 220 }),
			gauge('head', { x: 20, y: -80, w: 940, h: 80 })
		);
		expect(shape(flow.root)).toBe('col[row[col[head row[tall col[up down]]]]]');
		// It fills the width, so it is at neither end of it.
		expect(flow.root.children[0]).toMatchObject({ justify: 'start' });
	});

	it('puts what is new in the first of two equal columns, or in the main column without any', () => {
		const flow = toFlow(gauge('a', at(0, 0)), gauge('b', at(5, 0)));
		const add = (m: MonitorLayout) =>
			keepInMode(m, { ...m, floating: [gauge('new', at(3, 3))] }, { area, boxes: new Map() }).root;
		expect(shape(add(flow))).toBe('col[row[col[a new] col[b]]]');
		expect(shape(add({ ...monitor(), mode: 'flow' }))).toBe('col[flow new]');
	});

	it('spreads a column that is spread over the screen', () => {
		const flow = toFlow(
			gauge('a', { x: 20, y: 20, w: 100, h: 60 }),
			gauge('b', { x: 20, y: 420, w: 100, h: 60 })
		);
		expect(flow.root.children[0]).toMatchObject({ children: [{ justify: 'between' }] });
	});

	it('takes in what was in the main column already', () => {
		const m: MonitorLayout = { ...monitor(gauge('a', at(4, 0))), mode: 'free' };
		const flow = keepInMode(m, { ...m, mode: 'flow' }, measured);
		expect(shape(flow.root)).toBe('col[row[col[col[flow]] col[a]]]');
		const unmeasured = keepInMode(m, { ...m, mode: 'flow' }, { area, boxes: new Map() });
		expect(shape(unmeasured.root)).toContain('flow');
		const docked = { ...m, floating: [] };
		expect(keepInMode(docked, { ...docked, mode: 'flow' }, measured).root).toBe(m.root);
	});

	it('gives a widget dropped between columns its own, and drops an empty one', () => {
		const flow = toFlow(gauge('a', at(0, 0)), gauge('b', at(5, 0)));
		const row = flow.root.children[0] as Container;
		const [first, last] = row.children as Container[];
		const put = (...children: LayoutNode[]) =>
			keepInMode(
				flow,
				{ ...flow, root: { ...flow.root, children: [{ ...row, children }] } },
				measured
			).root;
		const loose = gauge('new', at(3, 3));
		const wide = { ...gauge('wide', at(3, 3)), basis: 300 };
		const added = put(first, loose, wide, last);
		expect(shape(added)).toBe('col[row[col[a] col[new] col[wide] col[b]]]');
		expect((added.children[0] as Container).children).toMatchObject([
			{},
			{ basis: 100 },
			{ basis: 300 },
			{}
		]);
		expect(shape(put({ ...first, children: [] }, last))).toBe('col[row[col[b]]]');
	});

	it('puts what is new at the end of the column with the most room', () => {
		const flow = toFlow(gauge('a', at(0, 0, 1, 3)), gauge('b', at(5, 0)));
		const boxes = new Map([
			['flow-col', { x: 20, y: 20, w: 100, h: 460 }],
			['flow-col-2', { x: 620, y: 20, w: 100, h: 460 }],
			['a', at(0, 0, 1, 3)],
			['b', at(5, 0)]
		]);
		const add = (m: MonitorLayout) => ({ ...m, floating: [gauge('new', at(3, 3))] });
		expect(shape(keepInMode(flow, add(flow), { area, boxes }).root)).toBe(
			'col[row[col[a] col[b new]]]'
		);
		const bare: MonitorLayout = { ...emptyMonitorLayout(), mode: 'flow' };
		expect(shape(keepInMode(bare, add(bare), measured).root)).toBe('col[new]');
	});
});

describe('shiftInCells', () => {
	const m = monitor(gauge('a', at(1, 0)), panel('g', at(1, 1)), gauge('c', at(3, 0)));
	const shift = (ids: string[], across: number, down: number) =>
		shiftInCells(m, ids, across, down, cells, { boxes });

	it('moves widgets together, or not at all', () => {
		expect(shift(['a', 'g'], 1, 1)).toEqual([
			{ id: 'a', rect: at(2, 1) },
			{ id: 'g', rect: at(2, 2) }
		]);
		expect(shift(['a', 'g'], 2, 0)).toBeNull(); // c is there
		expect(shift(['a', 'g'], -1, 0)).toBeNull(); // the main column is there
		expect(shift(['a', 'g'], 0, -1)).toBeNull(); // off the grid
		expect(shift([], 1, 0)).toBeNull();
	});

	it('swaps one widget with a neighbour of its size', () => {
		expect(shift(['a'], 0, 1)).toEqual([
			{ id: 'a', rect: at(1, 1) },
			{ id: 'g', rect: at(1, 0) }
		]);
		expect(shift(['a'], -1, 0)).toBeNull();
	});
});

describe('zones', () => {
	const screen = { x: 10, y: 10, w: 960, h: 480 };
	const zone = leaf({ ...createWidget('zone', 'z'), rect: screen });
	const zoneIn = (m: MonitorLayout) => m.floating.find((node) => node.id === 'z')!;

	it('stay where they are in every mode, and take no room', () => {
		const free: MonitorLayout = { ...monitor(zone, gauge('a', at(2, 1))), mode: 'free' };
		const cellular = keepInMode(free, { ...free, mode: 'grid' }, measured);
		expect(where(cellular)).toEqual({ a: at(2, 1), flow: at(0, 0) });
		expect(floatingBox(zoneIn(cellular))).toEqual(screen);
		const flow = keepInMode(cellular, { ...cellular, mode: 'flow' }, measured);
		expect(flow.floating).toEqual([zone]);
		const more = { ...flow, floating: [...flow.floating, gauge('b', at(0, 0))] };
		expect(keepInMode(flow, more, measured).floating).toEqual([zone]);
		const only: MonitorLayout = { ...emptyMonitorLayout(), floating: [zone], mode: 'free' };
		expect(keepInMode(only, { ...only, mode: 'flow' }, measured).floating).toEqual([zone]);
	});

	it('move by a cell, alone or with widgets', () => {
		const start = monitor(zone, gauge('a', at(2, 1)));
		const moved = { id: 'z', rect: { ...screen, x: screen.x + 120 } };
		const shift = (...ids: string[]) => shiftInCells(start, ids, 1, 0, cells, { boxes });
		expect(shift('z')).toEqual([moved]);
		expect(shift('a', 'z')).toEqual([{ id: 'a', rect: at(3, 1) }, moved]);
	});
});

describe('a layout from elsewhere', () => {
	it('keeps its rows and columns when it is from before there were modes', () => {
		const old = { ...monitor(gauge('a', { x: 33, y: 28, w: 90, h: 90 })), mode: undefined };
		expect(fitted(old, { area })).toEqual({ ...old, mode: 'free' });
	});

	it('moves to the cells of this screen in grid mode, and stays where it already fits', () => {
		const here = monitor(gauge('a', at(1, 1)), gauge('b', at(3, 2)));
		expect(where(fitted(here, { area }))).toEqual({ a: at(1, 1), b: at(3, 2) });
		const small = { x: 0, y: 0, w: 500, h: 300 };
		const there = Object.values(where(fitted(here, { area: small })));
		const own = cellsOf(grid, small);
		for (const rect of there) expect(rect.x + rect.w).toBeLessThanOrEqual(small.w - own.gap);
	});
});
