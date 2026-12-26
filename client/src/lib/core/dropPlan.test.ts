import { describe, expect, it } from 'vitest';
import '../widgets/registry';
import { closestSlot, planDrop, type DragKeys } from './dropPlan';
import type { Rect } from './layout';
import { container, group, leaf, type Container } from './layoutTree';
import { nodeName } from './nodeName';
import { createWidget } from './widget';

const text = (id: string, label = id) => leaf({ ...createWidget('text', id), config: { label } });
const box = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });
const plan = (
	root: Container,
	solved: Record<string, Rect>,
	at: [number, number],
	id = 'new',
	keys?: DragKeys
) =>
	planDrop(
		{ root, floating: [] },
		new Map(Object.entries(solved)),
		{ x: at[0], y: at[1] },
		id,
		keys
	);

describe('a column', () => {
	const root = container('root', 'col', [text('A'), text('B')]);
	const solved = { root: box(0, 0, 100, 200), A: box(0, 0, 100, 40), B: box(0, 60, 100, 40) };

	it('draws a line between neighbours and says what it goes before', () => {
		expect(plan(root, solved, [50, 65])).toMatchObject({
			drop: { parentId: 'root', index: 1 },
			line: box(0, 49, 100, 2),
			area: null,
			label: 'In column, above B',
			keys: ['free']
		});
		expect(plan(root, solved, [50, 5])).toMatchObject({ line: box(0, -1, 100, 2) });
		expect(plan(root, solved, [50, 95])).toMatchObject({
			line: box(0, 99, 100, 2),
			label: 'In column, below B'
		});
	});

	it('puts it beside a widget at either side of it', () => {
		expect(plan(root, solved, [95, 10])).toMatchObject({
			drop: { beside: { id: 'A', side: 'right' } },
			line: box(99, 0, 2, 40),
			label: 'Side by side, right of A',
			keys: ['free']
		});
		expect(plan(root, solved, [5, 70])).toMatchObject({
			line: box(-1, 60, 2, 40),
			label: 'Side by side, left of B'
		});
		const moved = { dx: 0, dy: 60 };
		expect(plan(root, solved, [5, 70], 'A', moved)).toMatchObject({ stays: true });
	});

	it('changes nothing over its own slot, and floats with Alt or outside', () => {
		expect(plan(root, solved, [50, 5], 'A')).toMatchObject({
			stays: true,
			label: 'Stays here',
			area: solved.A
		});
		const floats = { drop: null, line: null, area: null, label: null };
		expect(plan(root, solved, [50, 65], 'new', { free: true })).toMatchObject(floats);
		expect(plan(root, solved, [500, 500])).toMatchObject(floats);
	});
});

it('draws an upright line in a row', () => {
	const row = container('row', 'row', [text('A'), text('B')]);
	const root = container('root', 'col', [row]);
	const solved = {
		root: box(0, 0, 200, 40),
		row: box(0, 0, 200, 40),
		A: box(0, 0, 80, 40),
		B: box(100, 0, 80, 40)
	};
	expect(plan(root, solved, [105, 20]).line).toEqual(box(89, 0, 2, 40));
	// In the gap, past B's near half and before it.
	expect(plan(root, solved, [90, 20])).toMatchObject({ drop: { parentId: 'row', index: 1 } });
	expect(plan(root, solved, [5, 20]).line).toEqual(box(-1, 0, 2, 40));
	expect(plan(root, solved, [40, 3])).toMatchObject({
		line: box(0, -1, 80, 2),
		label: 'Stacked, above A'
	});
	expect(plan(root, solved, [40, 38])).toMatchObject({
		line: box(0, 39, 80, 2),
		label: 'Stacked, below A'
	});
	expect(plan(root, solved, [175, 20])).toMatchObject({
		line: box(179, 0, 2, 40),
		label: 'In row, right of B'
	});
});

it('keeps a nudged widget of the main column in place', () => {
	const root = container('root', 'col', [text('A')]);
	const solved = { root: box(0, 0, 100, 200), A: box(0, 0, 100, 40) };
	expect(plan(root, solved, [50, 39], 'A')).toMatchObject({ stays: true, drop: null });
	expect(plan(root, solved, [50, 90], 'A')).toMatchObject({ stays: false, drop: null });
});

it('fills an empty container', () => {
	const root = container('root', 'col', [container('row', 'row', [])]);
	const solved = { root: box(0, 0, 200, 200), row: box(0, 0, 200, 40) };
	expect(plan(root, solved, [50, 20])).toMatchObject({
		area: solved.row,
		line: null,
		label: 'Into this row'
	});
});

describe('a grid', () => {
	const cell = container('cell', 'col', [text('C')]);
	const grid = { ...container('grid', 'grid', [text('A'), cell]), cols: 2, rows: 2 };
	const root = container('root', 'col', [grid]);
	const solved = {
		root: box(0, 0, 200, 200),
		grid: box(0, 0, 200, 200),
		A: box(0, 0, 100, 100),
		cell: box(100, 0, 100, 100),
		C: box(100, 0, 100, 40)
	};

	it('offers to share a cell that holds one widget, and does so with Shift', () => {
		const over = plan(root, solved, [45, 50]);
		expect(over).toMatchObject({ line: box(-1, 0, 2, 100), keys: ['free', 'share'] });
		expect(plan(root, solved, [45, 50], 'new', { share: true })).toMatchObject({
			drop: { merge: 'A' },
			area: solved.A,
			label: 'Share a cell with A',
			keys: ['free']
		});
	});

	it('fills an empty cell', () => {
		const empty = { ...grid, children: [container('cell', 'col', [])] };
		expect(plan(container('root', 'col', [empty]), solved, [150, 50])).toMatchObject({
			area: solved.cell,
			label: 'Into this cell'
		});
	});

	it('goes into a cell that already holds several, and calls it a cell', () => {
		expect(plan(root, solved, [150, 5])).toMatchObject({ label: 'In cell, above C' });
		expect(plan(root, solved, [150, 90], 'C')).toMatchObject({ stays: true });
		expect(plan(root, solved, [150, 70], 'new', { share: true })).toMatchObject({
			drop: { parentId: 'cell', into: true },
			area: solved.cell,
			label: 'Into this cell'
		});
	});

	it('shows the whole grid when every cell is taken', () => {
		const full = { ...container('grid', 'grid', [text('A')]), cols: 1, rows: 1 };
		const over = plan(container('root', 'col', [full]), solved, [150, 190]);
		expect(over).toMatchObject({ drop: { index: 1 }, area: solved.grid });
	});

	it('shows the free cell it would fill', () => {
		const next = plan(root, solved, [150, 150]);
		expect(next.drop).toMatchObject({ parentId: 'grid', index: 2 });
		expect(next.area).not.toBeNull();
	});
});

it('names a node by its kind, own name, label, or type', () => {
	expect(nodeName(container('g', 'grid', []))).toBe('Grid');
	const of = (extra: object) => nodeName(leaf(group('g', { w: 1, h: 1 }, text('A'), extra)));
	expect([of({ name: 'Mine' }), of({ def: 'd' }), of({})]).toEqual(['Mine', 'd', 'Group']);
	expect(nodeName(text('a', 'GPU'))).toBe('GPU');
	expect(nodeName(text('a', ''))).toBe('Text');
	expect(nodeName(text('a', '↓'))).toBe('Text ↓');
	expect(nodeName(leaf({ ...createWidget('text', 'a'), type: 'gone', config: {} }))).toBe('gone');
});

it('finds the place in the closest widget that is not the dragged one', () => {
	const at = (x: number, y: number) => ({ x, y, w: 100, h: 50 });
	const text = (id: string) => leaf(createWidget('text', id));
	const root = container('root', 'row', [text('a'), text('b'), text('unmeasured')]);
	const solved = new Map([
		['a', at(0, 0)],
		['b', at(200, 0)]
	]);
	expect(closestSlot(root, solved, { x: 210, y: 300 }, '')).toEqual({ x: 210, y: 49 });
	expect(closestSlot(root, solved, { x: 210, y: 300 }, 'b')).toEqual({ x: 99, y: 49 });
	expect(closestSlot(root, solved, { x: 5, y: 60 }, '')).toEqual({ x: 5, y: 49 });
	expect(closestSlot(root, new Map(), { x: 0, y: 0 }, '')).toBeNull();
});
