import { withMoves } from '../../core/layoutMode';
import { cellsOf, rectOf as cellRect, type Cells } from '../../core/cells';
import { act, renderHook } from '@testing-library/react';
import { useLayoutEffect, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Rect } from '../../core/layout';
import {
	container,
	group,
	isContainer,
	isGroup,
	leaf,
	type Container,
	type MonitorLayout
} from '../../core/layoutTree';
import type { Solved } from '../../core/solve';
import { createWidget } from '../../core/widget';
import { useCanvasDrag, type Beside } from './useCanvasDrag';
import { useEditorModel } from './useEditorModel';
import { useLatest } from './useLatest';

const widget = (id: string, x = 0, y = 0) =>
	leaf({ ...createWidget('text', id), config: { label: id }, rect: { x, y, w: 100, h: 40 } });
const NO_KEYS = { free: false, share: false };
const at = (x: number, y: number, keys = {}) => ({ x, y, ...NO_KEYS, ...keys });
const solved: Solved = new Map(
	Object.entries({
		root: { x: 0, y: 0, w: 500, h: 500 },
		col: { x: 0, y: 0, w: 200, h: 100 },
		A: { x: 0, y: 0, w: 200, h: 40 },
		B: { x: 0, y: 60, w: 200, h: 40 },
		grid: { x: 300, y: 0, w: 200, h: 100 },
		C: { x: 300, y: 0, w: 100, h: 100 }
	})
);
const start = (): MonitorLayout => ({
	root: container('root', 'col', [
		container('col', 'col', [widget('A'), widget('B')]),
		{ ...container('grid', 'grid', [widget('C')]), cols: 2 }
	]),
	floating: [
		widget('f', 24, 304),
		widget('g', 24, 404),
		leaf(group('grp', { w: 50, h: 50 }, widget('in'), { config: { x: 400, y: 400 } }))
	]
});

let beside: Beside[] | undefined;
const follow = vi.fn();
function useDrag(selected: string[], docksOnly = false, cells: Cells | null = null) {
	const model = useEditorModel(true, []);
	const { monitor } = model.state;
	const live = useRef(monitor);
	useLayoutEffect(() => {
		live.current = monitor;
	}, [monitor]);
	const drag = useCanvasDrag({
		stateRef: useLatest(model.state),
		beside,
		follow,
		monitorForDragRef: live,
		solvedRef: useRef(solved),
		selectedIdsRef: useRef(selected),
		stage: { w: 1000, h: 800 },
		docksOnly,
		cells,
		worldRef: useRef(null),
		zoom: 1,
		toWorld: (x, y) => ({ x, y }),
		toCanvas: (x, y) => ({ x, y }),
		floatingGroupBox: ({ unit }) => ({
			...(isGroup(unit) ? (unit.config as { x: number; y: number }) : { x: 0, y: 0 }),
			w: 50,
			h: 50
		}),
		translateSelectedFloating: (dx, dy) => {
			model.mutateNoSave((s) => ({
				monitor: {
					...s.monitor,
					floating: s.monitor.floating.map((l) => {
						if (!selected.includes(l.id) || isGroup(l.unit)) return l;
						const { rect } = l.unit;
						return leaf({ ...l.unit, rect: { ...rect, x: rect.x + dx, y: rect.y + dy } });
					})
				}
			}));
			return true;
		},
		commitOp: model.commitOp,
		mutateNoSave: model.mutateNoSave
	});
	return { ...drag, model };
}

let hook: { current: ReturnType<typeof useDrag> };
const setup = (selected: string[] = [], docksOnly = false, cells: Cells | null = null) => {
	hook = renderHook(() => useDrag(selected, docksOnly, cells)).result;
	act(() => hook.current.model.dispatch({ type: 'load', patch: { monitor: start() } }));
	act(() => hook.current.model.dispatch({ type: 'resetHistory' }));
};
beforeEach(() => setup());

const layout = () => hook.current.model.state.monitor;
const undos = () => hook.current.model.state.undoStack.length;
const ids = (id: string) =>
	(layout().root.children.find((c) => c.id === id) as Container).children.map((c) => c.id);
const rectOf = (id: string) => {
	const { unit } = layout().floating.find((l) => l.id === id)!;
	return isGroup(unit) ? unit.config : unit.rect;
};
const change = (id: string, rect: Rect, point = at(700, 700), handle?: 'se') =>
	act(() => hook.current.onChange({ id, rect, at: point, handle }));
const commit = () => act(() => hook.current.onCommit());
const flow = (id: string, x: number, y: number, keys = {}) => ({
	id,
	dx: 304,
	dy: 203,
	...at(x, y, keys)
});

describe('something floating', () => {
	it('moves live, lines up with others, and is one undo step', () => {
		change('f', { x: 200, y: 600, w: 100, h: 40 });
		expect(hook.current.hint).toMatchObject({ text: 'Floating at 200, 600', x: 700, y: 700 });
		change('f', { x: 27, y: 600, w: 100, h: 40 });
		expect(rectOf('f')).toMatchObject({ x: 24, y: 600 });
		expect(hook.current.guideXs).toEqual([24]);
		expect(undos()).toBe(0);
		commit();
		expect(undos()).toBe(1);
		expect(hook.current).toMatchObject({ guideXs: [], hint: null });
	});

	it('does not line up while it is placed freely', () => {
		change('f', { x: 27, y: 600, w: 100, h: 40 }, at(700, 700, { free: true }));
		expect(rectOf('f')).toMatchObject({ x: 27 });
	});

	it('resizes only the edge that is dragged, and says the size', () => {
		change('f', { x: 24, y: 304, w: 178, h: 56 }, at(200, 360), 'se');
		expect(rectOf('f')).toEqual({ x: 24, y: 304, w: 176, h: 56 });
		expect(hook.current.hint!.text).toBe('176 × 56');
	});

	it('docks where the line shows', () => {
		change('f', { x: 10, y: 30, w: 100, h: 40 }, at(50, 65));
		expect(hook.current).toMatchObject({ hint: { text: 'In column, above B' } });
		expect(hook.current.line).not.toBeNull();
		commit();
		expect(ids('col')).toEqual(['A', 'f', 'B']);
		expect(layout().floating.map((l) => l.id)).toEqual(['g', 'grp']);
	});

	it('leaves the usual gap to a neighbour, and says so', () => {
		change('g', { x: 30, y: 375, w: 100, h: 40 });
		expect(rectOf('g')).toMatchObject({ x: 24, y: 368 });
		expect(hook.current.hint!.text).toBe('Floating, 24 px below f');
		setup(['f', 'g']);
		change('f', { x: 24, y: 128, w: 100, h: 40 });
		expect(hook.current.hint!.text).toBe('2 widgets, 24 px below B');
	});

	it('docks beside a widget', () => {
		change('f', { x: 150, y: 0, w: 100, h: 40 }, at(190, 20));
		expect(hook.current.hint!.text).toBe('Side by side, right of A');
		commit();
		const pair = (layout().root.children[0] as Container).children[0] as Container;
		expect(pair).toMatchObject({ kind: 'row', children: [{ id: 'A' }, { id: 'f' }] });
	});

	it('shares a cell with Shift', () => {
		change('f', { x: 310, y: 30, w: 100, h: 40 }, at(320, 50, { share: true }));
		commit();
		const grid = layout().root.children[1] as Container;
		expect(isContainer(grid.children[0]) && grid.children[0].children.map((c) => c.id)).toEqual([
			'C',
			'f'
		]);
	});

	it('moves and docks a group', () => {
		change('grp', { x: 600, y: 600, w: 50, h: 50 });
		expect(rectOf('grp')).toEqual({ x: 600, y: 600, w: 50, h: 50 });
		change('grp', { x: 0, y: 0, w: 50, h: 50 }, at(50, 5));
		commit();
		expect(ids('col')).toEqual(['grp', 'A', 'B']);
	});

	it('adds nothing to undo when it ends where it began', () => {
		const began = layout();
		change('f', { x: 200, y: 600, w: 100, h: 40 });
		change('f', { x: 24, y: 304, w: 100, h: 40 });
		commit();
		expect(layout()).toEqual(began);
		expect(undos()).toBe(0);
	});

	it('keeps what another edit did meanwhile', () => {
		const all = layout().floating;
		change('f', { x: 24, y: 304, w: 100, h: 40 });
		act(() =>
			hook.current.model.commitOp((s) => ({
				monitor: { ...s.monitor, floating: s.monitor.floating.slice(0, -1) }
			}))
		);
		commit();
		expect(layout().floating).toHaveLength(all.length - 1);
	});

	it('goes back when cancelled, or keeps what was applied when interrupted', () => {
		change('f', { x: 200, y: 600, w: 100, h: 40 });
		act(() => hook.current.onCancel({ commit: false }));
		expect(rectOf('f')).toMatchObject({ x: 24, y: 304 });
		expect(undos()).toBe(0);
		change('f', { x: 200, y: 600, w: 100, h: 40 });
		act(() => hook.current.onCancel({ commit: true }));
		expect(rectOf('f')).toMatchObject({ x: 200, y: 600 });
		expect(undos()).toBe(1);
	});

	it('ignores what is gone, and a change that no pointer made needs no words', () => {
		change('gone', { x: 0, y: 0, w: 1, h: 1 });
		expect(hook.current.hint).toBeNull();
		act(() => hook.current.onChange({ id: 'f', rect: { x: 200, y: 600, w: 100, h: 40 } }));
		expect(hook.current.hint).toBeNull();
		expect(rectOf('f')).toMatchObject({ x: 200 });
	});

	it('moves a selection together, lined up by its outline', () => {
		setup(['f', 'g']);
		change('f', { x: 196, y: 312, w: 100, h: 40 });
		// The outline's left edge meets the edge of A at 200.
		expect(rectOf('f')).toMatchObject({ x: 200 });
		expect(rectOf('g')).toMatchObject({ x: 200 });
		expect(hook.current.hint!.text).toBe('2 widgets');
		change('f', { x: 203, y: 312, w: 100, h: 40 }, at(1, 1, { free: true }));
		expect(rectOf('g')).toMatchObject({ x: 203 });
		expect(hook.current.guideXs).toEqual([]);
	});
});

describe('something in the layout', () => {
	const drop = (e: ReturnType<typeof flow>) => {
		act(() => hook.current.onDragOver(e));
		const text = hook.current.hint!.text;
		act(() => hook.current.onDrop(e));
		return text;
	};

	it('reorders, stays, and shares a cell', () => {
		expect(drop(flow('B', 50, 5))).toBe('In column, above A');
		expect(ids('col')).toEqual(['B', 'A']);
		expect(undos()).toBe(1);
		setup();
		expect(drop(flow('A', 50, 5))).toBe('Stays here');
		expect(undos()).toBe(0);
		drop(flow('A', 320, 50, { share: true }));
		expect(ids('col')).toEqual(['B']);
	});

	it('floats where its ghost is, on the grid unless it is placed freely', () => {
		expect(drop(flow('B', 700, 700))).toBe('Floating at 304, 264');
		expect(rectOf('B')).toMatchObject({ x: 304, y: 264 });
		drop(flow('A', 50, 5, { free: true }));
		expect(rectOf('A')).toMatchObject({ x: 304, y: 203 });
	});

	it('changes nothing until it is dropped, and never floats a container or a missing node', () => {
		act(() => hook.current.onDragOver(flow('A', 50, 95)));
		act(() => hook.current.onCancel({ commit: false }));
		expect(ids('col')).toEqual(['A', 'B']);
		drop(flow('col', 700, 700));
		drop(flow('gone', 700, 700));
		expect(layout().root.children).toHaveLength(2);
		expect(layout().floating).toHaveLength(3);
	});
});

describe('something new', () => {
	const size = { w: 100, h: 40 };
	const over = (x: number, y: number, keys = NO_KEYS) => {
		act(() => hook.current.onNewOver(size, x, y, keys));
		const shown = { text: hook.current.hint!.text, area: hook.current.area };
		let to = {};
		act(() => (to = hook.current.newAt(size, x, y, keys)));
		return { ...shown, to };
	};

	it('shows the slot it takes, or the box it fills', () => {
		expect(over(50, 65)).toMatchObject({
			text: 'In column, above B',
			to: { parentId: 'col', index: 1 }
		});
		const free = over(800, 600);
		expect(free.area).toEqual(free.to);
		expect(free.area).toMatchObject(size);
		// Beside the screen: at the edge of it.
		const free1 = { free: true, share: false };
		expect(over(-300, -300, free1).to).toEqual({ x: 0, y: 0, ...size });
		expect(over(9000, 9000, free1).to).toEqual(over(9999, 9999, free1).to);
		expect(over(801, 601, { free: true, share: false }).to).toEqual({ x: 751, y: 581, ...size });
	});
});

it('floats nothing inside an open widget, and says what happens instead', () => {
	setup([], true);
	act(() => hook.current.onDragOver(flow('A', 700, 700)));
	// A bare spot belongs to the closest widget.
	expect(hook.current.hint).toMatchObject({ text: expect.not.stringMatching(/^Floating/) });
	act(() => hook.current.onNewOver({ w: 10, h: 10 }, 700, 700, NO_KEYS));
	expect(hook.current.hint!.text).not.toMatch(/^Floating/);
	expect(hook.current.guideXs).toEqual([]);
});

describe('in grid mode', () => {
	// 8 × 6 cells with 20 px between and around them.
	const cells = cellsOf({ cols: 8, gap: 20 }, { x: 0, y: 0, w: 1000, h: 800 });
	const cell = (col: number, row: number, w = 1, h = 1) => cellRect({ col, row, w, h }, cells);
	const place = (id: string, rect: Rect) =>
		act(() =>
			hook.current.model.mutateNoSave((s) => ({
				monitor: withMoves(s.monitor, [{ id, rect }])
			}))
		);
	const near = (rect: Rect) => ({ ...rect, x: rect.x + 15, y: rect.y - 12 });

	it('follows the pointer, lights up the cells and lands in them', () => {
		setup([], false, cells);
		place('f', cell(4, 2));
		change('f', near(cell(5, 3)));
		expect(rectOf('f')).toEqual(near(cell(5, 3)));
		expect(hook.current).toMatchObject({ area: cell(5, 3), hint: { text: 'Column 6, row 4' } });
		commit();
		expect(rectOf('f')).toEqual(cell(5, 3));
		expect(undos()).toBe(1);
	});

	it('lands in the cells when it is interrupted too', () => {
		setup([], false, cells);
		place('f', cell(4, 2));
		change('f', near(cell(5, 3)));
		act(() => hook.current.onCancel({ commit: true }));
		expect(rectOf('f')).toEqual(cell(5, 3));
	});

	it('swaps with one of the same size', () => {
		setup([], false, cells);
		place('f', cell(4, 2));
		place('g', cell(6, 4));
		change('f', near(cell(6, 4)));
		expect(hook.current.hint!.text).toMatch(/^Swaps with /);
		commit();
		expect([rectOf('f'), rectOf('g')]).toEqual([cell(6, 4), cell(4, 2)]);
	});

	it('resizes from cell to cell', () => {
		setup([], false, cells);
		place('f', cell(4, 2));
		const { x, y } = cell(4, 2);
		change('f', { x, y, w: 210, h: 190 }, at(700, 700), 'se');
		expect(rectOf('f')).toEqual(cell(4, 2, 2, 2));
		expect(hook.current).toMatchObject({ area: null, hint: { text: '2 × 2 cells' } });
		commit();
		expect(rectOf('f')).toEqual(cell(4, 2, 2, 2));
	});

	it('moves a selection together, and puts it back where there is no room', () => {
		setup(['f', 'g'], false, cells);
		place('f', cell(4, 2));
		place('g', cell(5, 2));
		change('f', near(cell(5, 3)));
		expect(hook.current.hint!.text).toBe('2 widgets');
		commit();
		expect([rectOf('f'), rectOf('g')]).toMatchObject([cell(5, 3), cell(6, 3)]);
		change('f', near(cell(7, 3)));
		const steps = undos();
		expect(hook.current.hint!.text).toBe('No room here');
		commit();
		expect(undos()).toBe(steps);
		expect([rectOf('f'), rectOf('g')]).toMatchObject([cell(5, 3), cell(6, 3)]);
	});
});

describe('another monitor', () => {
	const tv = { x: 1100, y: 0, w: 1000, h: 800 };
	beforeEach(() => {
		beside = [{ key: 'tv', name: 'LG TV', rect: tv, scale: 1, boxes: () => new Map() }];
		setup();
	});
	afterEach(() => {
		beside = undefined;
		follow.mockClear();
	});

	const there = at(1200, 300);

	it('takes a widget that is dropped on it', () => {
		change('f', { x: 1150, y: 280, w: 100, h: 40 }, there);
		expect(hook.current).toMatchObject({ over: 'tv', hint: { text: 'Moves to LG TV' } });
		expect(rectOf('f')).toMatchObject({ x: 1150, y: 280 });
		// Back over its own monitor it goes nowhere.
		change('f', { x: 500, y: 280, w: 100, h: 40 }, at(550, 300));
		expect(hook.current.over).toBeNull();
		change('f', { x: 1150, y: 280, w: 100, h: 40 }, there);
		commit();
		expect(layout().floating.map((l) => l.id)).toEqual(['g', 'grp']);
		expect(hook.current.model.state.others!.tv.floating.map((l) => l.id)).toEqual(['f']);
		expect(follow).toHaveBeenCalledWith('tv', ['f']);
		expect(undos()).toBe(1);
		expect(hook.current.over).toBeNull();
	});

	it('puts it under the pointer on a screen of another scale', () => {
		// Its own px are twice as large here: 500 × 400 of them.
		beside = [{ key: 'tv', name: 'LG TV', rect: tv, scale: 2, boxes: () => new Map() }];
		setup();
		const free: MonitorLayout = { mode: 'free', root: container('r', 'col', []), floating: [] };
		act(() => hook.current.model.dispatch({ type: 'load', patch: { others: { tv: free } } }));
		change('f', { x: 1300, y: 280, w: 100, h: 40 }, there);
		expect(hook.current.area).toEqual({ x: 1300, y: 280, w: 200, h: 80 });
		commit();
		const [moved] = hook.current.model.state.others!.tv.floating;
		expect((moved.unit as { rect: unknown }).rect).toEqual({ x: 100, y: 140, w: 100, h: 40 });
	});

	it('takes a selection together, and none of it when that is cancelled', () => {
		setup(['f', 'g']);
		change('f', { x: 1124, y: 304, w: 100, h: 40 }, there);
		act(() => hook.current.onCancel({ commit: false }));
		expect(hook.current.model.state.others).toBeUndefined();
		change('f', { x: 1124, y: 304, w: 100, h: 40 }, there);
		commit();
		expect(follow).toHaveBeenCalledWith('tv', ['f', 'g']);
	});

	it('takes a widget out of rows and columns, but not a whole column', () => {
		act(() => hook.current.onDragOver(flow('A', 1400, 200)));
		expect(hook.current.over).toBe('tv');
		act(() => hook.current.onDrop(flow('A', 1400, 200)));
		expect(hook.current.model.state.others!.tv.floating.map((l) => l.id)).toEqual(['A']);
		act(() => hook.current.onDragOver(flow('col', 1400, 200)));
		expect(hook.current.over).toBeNull();
	});
});
