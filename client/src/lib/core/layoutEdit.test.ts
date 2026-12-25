import { describe, expect, it } from 'vitest';
import type { WidgetInstance } from './layout';
import {
	container,
	group,
	isGroup,
	isLeaf,
	leaf,
	type Container,
	type Group,
	type Library
} from './layoutTree';
import {
	stepNode,
	allContainers,
	collapseContainer,
	dropTarget,
	findNode,
	findParent,
	flowLeaves,
	insertChild,
	moveFloating,
	moveNode,
	outlineRows,
	removeNode,
	replaceNode,
	ungroupNode,
	updateContainer
} from './layoutEdit';
import type { Rect } from './layout';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const prim = (id: string): WidgetInstance => ({
	id,
	type: 'gauge',
	rect: { x: 0, y: 0, w: 10, h: 10 },
	config: {}
});

// root(col)
//   ├ rowA(row)
//   │   ├ A
//   │   └ B
//   └ C
const tree = (): Container =>
	container('root', 'col', [
		container('rowA', 'row', [leaf(prim('A')), leaf(prim('B'))]),
		leaf(prim('C'))
	]);

describe('replaceNode', () => {
	it('replaces a nested leaf in place, preserving its position', () => {
		const next = replaceNode(tree(), 'B', leaf(prim('B2')));
		const rowA = findNode(next, 'rowA') as Container;
		expect(rowA.children.map((c) => c.id)).toEqual(['A', 'B2']);
		// untouched siblings keep identity-equivalent content
		expect(findNode(next, 'C')).toBeTruthy();
	});

	it('is a no-op clone when the id is absent', () => {
		const next = replaceNode(tree(), 'nope', leaf(prim('Z')));
		expect(outlineRows(next).map((r) => r.node.id)).toEqual(
			outlineRows(tree()).map((r) => r.node.id)
		);
	});

	it('refuses to replace the root with a leaf, but accepts a container', () => {
		expect(replaceNode(tree(), 'root', leaf(prim('Z'))).id).toBe('root');
		const replaced = replaceNode(tree(), 'root', container('root', 'row', []));
		expect(replaced.kind).toBe('row');
	});
});

describe('findNode / findParent', () => {
	it('findParent returns the containing container, null for root/absent', () => {
		const t = tree();
		expect(findParent(t, 'A')?.id).toBe('rowA');
		expect(findParent(t, 'rowA')?.id).toBe('root');
		expect(findParent(t, 'C')?.id).toBe('root');
		expect(findParent(t, 'root')).toBeNull();
		expect(findParent(t, 'nope')).toBeNull();
	});
});

describe('collapseContainer', () => {
	it('flattens split sub-cells one level and drops the empty ones', () => {
		// cell = col[ keep=col[W1], empty=col[] ]  → col[W1]
		const cell = container('cell', 'col', [
			container('keep', 'col', [leaf(prim('W1'))]),
			container('empty', 'col', [])
		]);
		const root = container('root', 'col', [cell]);
		const out = findNode(collapseContainer(root, 'cell'), 'cell') as Container;
		expect(out.children.map((c) => c.id)).toEqual(['W1']);
	});

	it('keeps leaf children as-is alongside flattened sub-cells', () => {
		const cell = container('cell', 'col', [
			leaf(prim('W1')),
			container('sub', 'col', [leaf(prim('W2'))])
		]);
		const root = container('root', 'col', [cell]);
		const out = findNode(collapseContainer(root, 'cell'), 'cell') as Container;
		expect(out.children.map((c) => c.id)).toEqual(['W1', 'W2']);
	});

	it('keeps a pulled-up sub-container that still holds a widget deeper down, drops empty ones', () => {
		// cell = col[ sub=col[inner=row[W1]], sub2=col[innerEmpty=row[]] ] → col[inner]
		const cell = container('cell', 'col', [
			container('sub', 'col', [container('inner', 'row', [leaf(prim('W1'))])]),
			container('sub2', 'col', [container('innerEmpty', 'row', [])])
		]);
		const root = container('root', 'col', [cell]);
		const out = findNode(collapseContainer(root, 'cell'), 'cell') as Container;
		expect(out.children.map((c) => c.id)).toEqual(['inner']);
	});

	it('is a no-op when the id names a leaf, not a container', () => {
		const r = collapseContainer(tree(), 'A');
		expect((findNode(r, 'rowA') as Container).children.map((c) => c.id)).toEqual(['A', 'B']);
	});
});

describe('insertChild', () => {
	it('appends by default and inserts at an index', () => {
		const t = tree();
		const appended = insertChild(t, 'rowA', leaf(prim('D')));
		expect((findNode(appended, 'rowA') as Container).children.map((c) => c.id)).toEqual([
			'A',
			'B',
			'D'
		]);
		const inserted = insertChild(t, 'rowA', leaf(prim('D')), 1);
		expect((findNode(inserted, 'rowA') as Container).children.map((c) => c.id)).toEqual([
			'A',
			'D',
			'B'
		]);
	});

	it('is a no-op when the target parent is a leaf, not a container', () => {
		const r = insertChild(tree(), 'A', leaf(prim('D')));
		expect(flowLeaves(r).map((l) => l.id)).toEqual(['A', 'B', 'C']);
	});
});

describe('removeNode', () => {
	it('removes a leaf', () => {
		const r = removeNode(tree(), 'B');
		expect((findNode(r, 'rowA') as Container).children.map((c) => c.id)).toEqual(['A']);
	});
});

describe('moveNode', () => {
	it('reorders within the same parent', () => {
		// move A to the end of rowA
		const r = moveNode(tree(), 'A', 'rowA', 2);
		expect((findNode(r, 'rowA') as Container).children.map((c) => c.id)).toEqual(['B', 'A']);
	});

	it('reparents across containers at an index', () => {
		const r = moveNode(tree(), 'C', 'rowA', 0);
		expect((findNode(r, 'rowA') as Container).children.map((c) => c.id)).toEqual(['C', 'A', 'B']);
		expect(r.children.map((c) => c.id)).toEqual(['rowA']);
	});

	it('refuses to move a node into its own subtree (cycle guard)', () => {
		const r = moveNode(tree(), 'rowA', 'rowA', 0);
		// unchanged structure
		expect(r.children.map((c) => c.id)).toEqual(['rowA', 'C']);
	});

	it('refuses to move a container into one of its own descendants', () => {
		// rowA → its own child A would orphan the subtree; the deep cycle guard refuses.
		const r = moveNode(tree(), 'rowA', 'A', 0);
		expect(r.children.map((c) => c.id)).toEqual(['rowA', 'C']);
		expect((findNode(r, 'rowA') as Container).children.map((c) => c.id)).toEqual(['A', 'B']);
	});

	it('is a no-op for an absent node', () => {
		const r = moveNode(tree(), 'nope', 'rowA', 0);
		expect(r.children.map((c) => c.id)).toEqual(['rowA', 'C']);
	});

	it.each(['missing', 'B'])('keeps the node when the target %s is not a container', (target) => {
		const t = tree();
		expect(moveNode(t, 'C', target, 0)).toBe(t);
	});
});

describe('updateNode / updateContainer', () => {
	it('patches a container in place (immutably)', () => {
		const t = tree();
		const r = updateContainer(t, 'rowA', { gap: 12, align: 'center', cols: 3 });
		expect(findNode(r, 'rowA')).toMatchObject({ gap: 12, align: 'center', cols: 3 });
		expect(findNode(t, 'rowA')).not.toHaveProperty('gap'); // original untouched
	});

	it('updateContainer is a no-op when the id names a leaf, not a container', () => {
		const t = tree();
		const r = updateContainer(t, 'A', { gap: 12 });
		expect(findNode(r, 'A')).toEqual(findNode(t, 'A'));
	});
});

describe('flowLeaves / allContainers', () => {
	it('allContainers lists root first, then nested containers', () => {
		expect(allContainers(tree()).map((c) => c.id)).toEqual(['root', 'rowA']);
	});

	it('outlineRows flattens (excluding root) with depth + parent + index', () => {
		const rows = outlineRows(tree());
		expect(rows.map((r) => `${r.node.id}@${r.depth}`)).toEqual(['rowA@0', 'A@1', 'B@1', 'C@0']);
		const a = rows.find((r) => r.node.id === 'A');
		expect(a).toMatchObject({ parentId: 'rowA', index: 0, siblingCount: 2 });
		const c = rows.find((r) => r.node.id === 'C');
		expect(c).toMatchObject({ parentId: 'root', index: 1, siblingCount: 2 });
		// Tree-line guides: a top-level row has no ancestor lanes; A/B sit under rowA, which is NOT
		// root's last child (C follows), so their single ancestor lane keeps a continuing vertical.
		expect(rows.find((r) => r.node.id === 'rowA')?.ancestorsLast).toEqual([]);
		expect(a?.ancestorsLast).toEqual([false]);
		expect(c?.ancestorsLast).toEqual([]);
	});
});

describe('ungroupNode', () => {
	const def = {
		id: 'd',
		name: 'panel',
		size: { w: 1, h: 1 },
		child: container('inner', 'row', [leaf(prim('X')), leaf(prim('Y'))])
	};
	const lib: Library = { version: 1, defs: [def] };

	it("replaces a def-backed group leaf with a fresh-id clone of the def's child", () => {
		const root = container('root', 'col', [
			leaf(group('g', { w: 1, h: 1 }, leaf(prim('fallback')), { def: 'd' })),
			leaf(group('g2', { w: 1, h: 1 }, leaf(prim('fallback2')), { def: 'd' })),
			leaf(prim('Z'))
		]);
		const r = ungroupNode(ungroupNode(root, 'g', lib), 'g2', lib);
		const [first, second, z] = r.children as Container[];
		expect(z.id).toBe('Z');
		expect([first.kind, first.children.length]).toEqual(['row', 2]);
		expect(findNode(r, 'g')).toBeNull();
		// Every instance shares the def's ids: ungrouping two must not create duplicates.
		const ids = [first, second].flatMap((c) => [c.id, ...c.children.map((n) => n.id)]);
		expect(new Set(ids).size).toBe(6);
		expect(ids).not.toContain('inner');
		expect(ids).not.toContain('X');
		// def is untouched (clone), and the original tree is not mutated
		expect((def.child as Container).children).toHaveLength(2);
		expect(findNode(root, 'inner')).toBeNull();
	});

	it('gives every level fresh ids when instances of one def are fully ungrouped', () => {
		const inner = leaf(group('in', { w: 1, h: 1 }, leaf(prim('leafX'))));
		const nested: Library = {
			version: 1,
			defs: [{ id: 'n', name: 'n', size: { w: 1, h: 1 }, child: inner }]
		};
		const instance = (id: string) => leaf(group(id, { w: 1, h: 1 }, clone(inner), { def: 'n' }));
		let r = container('root', 'col', [instance('g1'), instance('g2')]);
		r = ungroupNode(ungroupNode(r, 'g1', nested), 'g2', nested);
		for (const id of r.children.map((c) => c.id)) r = ungroupNode(r, id, nested);
		const ids = r.children.map((c) => c.id);
		expect(r.children.every((c) => isLeaf(c) && !isGroup(c.unit))).toBe(true);
		expect(new Set(ids).size).toBe(2);
		expect(ids).not.toContain('leafX');
	});

	it('gives an inline group child fresh ids too', () => {
		const root = container('root', 'col', [leaf(group('g', { w: 1, h: 1 }, leaf(prim('only'))))]);
		const r = ungroupNode(root, 'g');
		const [only] = r.children;
		expect(isLeaf(only) && !isGroup(only.unit) && only.unit.type).toBe('gauge');
		expect(only.id).not.toBe('only');
	});

	it('keeps what this copy had set for itself', () => {
		const params = [{ key: 'label', target: 'children.0.unit.config.label', default: 'Shared' }];
		const own = leaf({ ...prim('Y'), tokens: { '--np-fg': 'white' } });
		const child = container('inner', 'row', [leaf(prim('X')), own]);
		const placed = group('g', { w: 1, h: 1 }, child, {
			def: 'd',
			params: { label: 'Mine' },
			tokens: { '--np-fg': 'red', '--np-accent': 'gold' }
		});
		const r = ungroupNode(container('root', 'col', [leaf(placed)]), 'g', {
			version: 1,
			defs: [{ ...def, child, params }]
		});
		const [x, y] = (r.children[0] as Container).children.map((n) => isLeaf(n) && n.unit);
		expect(x).toMatchObject({
			config: { label: 'Mine' },
			tokens: { '--np-fg': 'red', '--np-accent': 'gold' }
		});
		expect(y).toMatchObject({ tokens: { '--np-fg': 'white', '--np-accent': 'gold' } });
	});

	it('removes a copy whose shared widget contains itself', () => {
		const loop = leaf(group('in', { w: 1, h: 1 }, leaf(prim('X')), { def: 'd' }));
		const root = container('root', 'col', [
			leaf(group('g', { w: 1, h: 1 }, leaf(prim('X')), { def: 'd' }))
		]);
		const r = ungroupNode(root, 'g', { version: 1, defs: [{ ...def, child: loop }] });
		expect(r.children).toEqual([]);
	});

	it('is a no-op for a non-group id', () => {
		const t = tree();
		expect(ungroupNode(t, 'A').children.map((c) => c.id)).toEqual(['rowA', 'C']);
	});

	it('removes a group with no resolvable child (no def match, no inline child)', () => {
		// A group loaded from persisted JSON can arrive with no inline child; with nothing to
		// unwrap to, ungrouping drops the group leaf entirely.
		const childless = { id: 'g', kind: 'group', size: { w: 1, h: 1 } } as Group;
		const root = container('root', 'col', [leaf(childless), leaf(prim('Z'))]);
		expect(ungroupNode(root, 'g').children.map((c) => c.id)).toEqual(['Z']);
	});
});

describe('dropTarget', () => {
	// root(row) [A,B,C], laid out left→right, 100px wide cells.
	const rowTree = () =>
		container('root', 'row', [leaf(prim('A')), leaf(prim('B')), leaf(prim('C'))]);
	const rowSolved = new Map<string, Rect>([
		['A', { x: 0, y: 0, w: 100, h: 50 }],
		['B', { x: 100, y: 0, w: 100, h: 50 }],
		['C', { x: 200, y: 0, w: 100, h: 50 }]
	]);

	it('drops into the near half of the hovered leaf (row → x), excluding the dragged one', () => {
		// hover A's right half while dragging C → between A and B (index 1 of [A,B])
		expect(dropTarget(rowTree(), rowSolved, { x: 60, y: 25 }, 'C')).toEqual({
			parentId: 'root',
			index: 1
		});
		// hover B's left half while dragging A → before B (index 0 of [B,C])
		expect(dropTarget(rowTree(), rowSolved, { x: 110, y: 25 }, 'A')).toEqual({
			parentId: 'root',
			index: 0
		});
	});

	it('uses the y axis for a col parent', () => {
		const col = container('root', 'col', [leaf(prim('A')), leaf(prim('B'))]);
		const solved = new Map<string, Rect>([
			['A', { x: 0, y: 0, w: 100, h: 50 }],
			['B', { x: 0, y: 50, w: 100, h: 50 }]
		]);
		// hover B's bottom half dragging A → after B (index 1 of [B])
		expect(dropTarget(col, solved, { x: 50, y: 90 }, 'A')).toEqual({ parentId: 'root', index: 1 });
	});

	it('returns null when the point is over no flow leaf (→ float)', () => {
		expect(dropTarget(rowTree(), rowSolved, { x: 999, y: 999 }, 'A')).toBeNull();
	});

	it('drops into an empty (non-root) container the point is over, appending at its end', () => {
		const grid = container('g', 'grid', [], { cols: 2 });
		const root = container('root', 'col', [grid]);
		const solved = new Map<string, Rect>([
			['root', { x: 0, y: 0, w: 200, h: 200 }],
			['g', { x: 0, y: 0, w: 200, h: 100 }]
		]);
		expect(dropTarget(root, solved, { x: 50, y: 50 }, 'W')).toEqual({ parentId: 'g', index: 0 });
	});

	it('does not fall into a row/col ROOT (bare-canvas drop still floats)', () => {
		const root = container('root', 'col', []);
		const solved = new Map<string, Rect>([['root', { x: 0, y: 0, w: 200, h: 200 }]]);
		expect(dropTarget(root, solved, { x: 50, y: 50 }, 'W')).toBeNull();
	});

	it('DOES fall into a grid ROOT (its cells are drop targets)', () => {
		const root = container('root', 'grid', [], { cols: 2 });
		const solved = new Map<string, Rect>([['root', { x: 0, y: 0, w: 200, h: 200 }]]);
		expect(dropTarget(root, solved, { x: 50, y: 50 }, 'W')).toEqual({ parentId: 'root', index: 0 });
	});

	it('drops INTO an occupied grid cell interior (container → into, bare leaf → merge)', () => {
		// grid g over [c0 (a cell-container with A), L1 (a bare-leaf cell)], 2 cols → cells at
		// (0,0,100,100) and (100,0,100,100).
		const c0 = container('c0', 'col', [leaf(prim('A'))], { align: 'stretch' });
		const grid = container('g', 'grid', [c0, leaf(prim('L1'))], { cols: 2 });
		const root = container('root', 'col', [grid], { align: 'stretch' });
		const solved = new Map<string, Rect>([
			['root', { x: 0, y: 0, w: 200, h: 100 }],
			['g', { x: 0, y: 0, w: 200, h: 100 }]
		]);
		// interior of cell 0 (a container) → drop into it (append after A)
		expect(dropTarget(root, solved, { x: 50, y: 50 }, 'W')).toEqual({
			parentId: 'c0',
			index: 1,
			into: true
		});
		// interior of cell 1 (a bare leaf) → merge that leaf with the dropped node
		expect(dropTarget(root, solved, { x: 150, y: 50 }, 'W')).toEqual({
			parentId: 'g',
			index: 1,
			merge: 'L1'
		});
		// near the cell EDGE (outer band) → falls through to before/after (not into)
		const edge = dropTarget(root, solved, { x: 95, y: 50 }, 'W');
		expect(edge?.into).toBeUndefined();
		expect(edge?.merge).toBeUndefined();
	});

	it('skips grid-cell interiors when intoCells is false (plain before/after)', () => {
		const c0 = container('c0', 'col', [leaf(prim('A'))], { align: 'stretch' });
		const grid = container('g', 'grid', [c0, leaf(prim('L1'))], { cols: 2 });
		const root = container('root', 'col', [grid], { align: 'stretch' });
		const solved = new Map<string, Rect>([
			['root', { x: 0, y: 0, w: 200, h: 100 }],
			['g', { x: 0, y: 0, w: 200, h: 100 }],
			['A', { x: 0, y: 0, w: 100, h: 100 }],
			['L1', { x: 100, y: 0, w: 100, h: 100 }]
		]);
		// Interior of L1's cell, but cell drops are off → before/after the leaf instead.
		expect(dropTarget(root, solved, { x: 150, y: 50 }, 'W', false)).toEqual({
			parentId: 'g',
			index: 2
		});
	});

	it('never merges a dragged node with its own grid cell', () => {
		const grid = container('g', 'grid', [leaf(prim('L0'))], { cols: 1 });
		const root = container('root', 'col', [grid], { align: 'stretch' });
		const solved = new Map<string, Rect>([
			['root', { x: 0, y: 0, w: 100, h: 100 }],
			['g', { x: 0, y: 0, w: 100, h: 100 }]
		]);
		// Interior of L0's own cell while dragging L0 → falls through to "into the grid".
		expect(dropTarget(root, solved, { x: 50, y: 50 }, 'L0')).toEqual({ parentId: 'g', index: 0 });
	});

	it('prefers the first-found grid cell when two same-depth grids overlap the point', () => {
		const g1 = container('g1', 'grid', [leaf(prim('L1'))], { cols: 1 });
		const g2 = container('g2', 'grid', [leaf(prim('L2'))], { cols: 1 });
		const root = container('root', 'row', [g1, g2]);
		// Overlapping boxes (stale mid-drag measurements) — the later same-depth hit must not win.
		const solved = new Map<string, Rect>([
			['root', { x: 0, y: 0, w: 100, h: 100 }],
			['g1', { x: 0, y: 0, w: 100, h: 100 }],
			['g2', { x: 0, y: 0, w: 100, h: 100 }]
		]);
		expect(dropTarget(root, solved, { x: 50, y: 50 }, 'W')).toEqual({
			parentId: 'g1',
			index: 0,
			merge: 'L1'
		});
	});

	it('ignores a grid not yet measured when looking for cell drops', () => {
		const grid = container('g', 'grid', [leaf(prim('L0'))], { cols: 1 });
		const root = container('root', 'col', [grid]);
		// No 'g' box → no cell/merge drop; the leaf pass takes over (before L0's left half).
		const solved = new Map<string, Rect>([['L0', { x: 0, y: 0, w: 100, h: 100 }]]);
		expect(dropTarget(root, solved, { x: 10, y: 50 }, 'W')).toEqual({ parentId: 'g', index: 0 });
	});
});

describe('moveFloating', () => {
	const at = (id: string, x: number, y: number) =>
		leaf({ ...prim(id), rect: { x, y, w: 10, h: 10 } });
	const box = group('g', { w: 10, h: 10 }, leaf(prim('in')));
	const monitor = {
		root: container('root', 'col', [leaf(prim('flow'))]),
		floating: [at('a', 1, 2), leaf(box), at('b', 5, 5)]
	};

	it('moves the widgets and groups named, and keeps the rest', () => {
		const once = moveFloating(monitor, ['a', 'g'], 3, 4);
		expect((once.floating[0].unit as WidgetInstance).rect).toMatchObject({ x: 4, y: 6 });
		expect((once.floating[1].unit as Group).config).toEqual({ x: 3, y: 4 });
		expect(once.floating[2]).toBe(monitor.floating[2]);
		const twice = moveFloating(once, ['g'], 1, 1);
		expect((twice.floating[1].unit as Group).config).toEqual({ x: 4, y: 5 });
	});

	it('returns the same layout when nothing moves', () => {
		expect(moveFloating(monitor, ['flow'], 3, 4)).toBe(monitor);
		expect(moveFloating(monitor, ['a'], 0, 0)).toBe(monitor);
	});
});

describe('beside a widget', () => {
	const A = leaf(prim('A'), 40);
	const B = leaf(prim('B'));
	const col = container('root', 'col', [A, B]);
	const row = container('root', 'row', [A, B]);
	const solved = new Map<string, Rect>([
		['A', { x: 0, y: 0, w: 100, h: 100 }],
		['B', { x: 0, y: 120, w: 100, h: 100 }]
	]);
	const at = (root: Container, x: number, y: number, moved?: { dx: number; dy: number }) =>
		dropTarget(root, solved, { x, y }, 'new', true, moved)?.beside;

	it('is near its sides across the direction it is in, but not in a grid', () => {
		expect(at(col, 10, 50)).toEqual({ id: 'A', side: 'left' });
		expect(at(col, 90, 50)).toEqual({ id: 'A', side: 'right' });
		expect(at(col, 50, 5)).toBeUndefined();
		expect(at(row, 50, 10)).toEqual({ id: 'A', side: 'above' });
		expect(at(row, 50, 90)).toEqual({ id: 'A', side: 'below' });
		expect(at({ ...row, kind: 'grid', cols: 2 }, 95, 50)).toBeUndefined();
	});

	it('is not meant when a widget is dragged straight along its column or row', () => {
		expect(at(col, 10, 50, { dx: 5, dy: 200 })).toBeUndefined();
		expect(at(col, 10, 50, { dx: -80, dy: 20 })).toMatchObject({ side: 'left' });
		expect(at(row, 50, 10, { dx: 200, dy: 3 })).toBeUndefined();
	});
});

describe('stepNode', () => {
	const make = (kind: Container['kind'], extra = {}): Container => ({
		...container(
			'root',
			kind,
			['A', 'B', 'C', 'D'].map((id) => leaf(prim(id)))
		),
		...extra
	});
	const step = (root: Container, id: string, dx: number, dy: number) => {
		const next = stepNode(root, id, dx, dy);
		return next === root ? null : next.children.map((c) => c.id).join('');
	};

	it('moves one place along its row or column, and never past the end', () => {
		expect(step(make('col'), 'B', 0, -8)).toBe('BACD');
		expect(step(make('col'), 'B', 0, 1)).toBe('ACBD');
		expect(step(make('col'), 'B', 8, 0)).toBeNull();
		expect(step(make('row'), 'A', 1, 0)).toBe('BACD');
		expect(step(make('row'), 'A', -1, 0)).toBeNull();
		expect(step(make('col'), 'D', 0, 1)).toBeNull();
		expect(step(make('col'), 'root', 0, 1)).toBeNull();
	});

	it('moves a cell of a grid any way, inside its row', () => {
		const grid = make('grid', { cols: 2 });
		expect(step(grid, 'A', 1, 0)).toBe('BACD');
		expect(step(grid, 'A', 0, 1)).toBe('CBAD');
		expect(step(grid, 'B', 1, 0)).toBeNull();
		expect(step(grid, 'C', -1, 0)).toBeNull();
		expect(step(make('grid'), 'A', 0, 1)).toBe('BACD');
	});
});
