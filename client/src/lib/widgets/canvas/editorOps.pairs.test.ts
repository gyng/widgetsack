// What happens to two widgets that were dropped side by side when they are edited after that.
import { expect, it } from 'vitest';
import { initialEditorState } from '../../core/editorReducer';
import { findNode, removeNode } from '../../core/layoutEdit';
import { container, leaf, type Container, type LayoutNode, type Leaf } from '../../core/layoutTree';
import { settlePairs, wrapBeside } from '../../core/pairs';
import { createWidget } from '../../core/widget';
import { duplicate, indent, outdent, placeAt, reparentNode, splitNode } from './editorOps';

const node = (id: string, basis: number): LayoutNode => ({
	...leaf(createWidget('gauge', id)),
	basis
});
const column = container('root', 'col', [node('A', 40)]);
const root = wrapBeside(column, { id: 'A', side: 'right' }, node('B', 60), 'x');
const state = initialEditorState(true, { root, floating: [] });
const inPair = (r: Container) =>
	(findNode(r, 'pair-x') as Container).children.map((c) => [c.id, c.basis]);

it('keep their share when they change places, and lose it when one leaves', () => {
	const a = findNode(root, 'A')!;
	expect(inPair(placeAt(root, { parentId: 'pair-x', index: 1 }, a))).toEqual([
		['B', { fr: 1 }],
		['A', { fr: 1 }]
	]);
	const out = placeAt(root, { parentId: 'root', index: 0 }, a);
	expect(out.children[0]).toMatchObject({ id: 'A', basis: 40 });
	expect(inPair(placeAt(root, { parentId: 'pair-x', index: 0 }, node('N', 9)))[0]).toEqual([
		'N',
		{ fr: 1 }
	]);
});

it('the same from the menus and the list', () => {
	const out = outdent(state, 'B').monitor!.root;
	expect(out.children[1]).toMatchObject({ id: 'B', basis: 60 });
	const back = indent({ ...state, monitor: { root: out, floating: [] } }, 'B').monitor!.root;
	expect(findNode(back, 'pair-x')).toMatchObject({ pair: { A: 40, B: 60 } });
	expect(inPair(back)[1]).toEqual(['B', { fr: 1 }]);
	const free = { ...state, monitor: { root, floating: [node('F', 7) as Leaf] } };
	expect(inPair(reparentNode(free, 'F', 'pair-x', 0).monitor!.root)[0]).toEqual(['F', { fr: 1 }]);
	expect(reparentNode(state, 'B', 'gone').monitor!.root).toBe(root);
});

it('a copy gets its own size back too', () => {
	const { monitor } = duplicate(state, ['B']);
	const left = removeNode(removeNode(monitor!.root, 'A'), 'B');
	expect(settlePairs(monitor!, { root: left, floating: [] }).root.children).toMatchObject([
		{ basis: 60 }
	]);
});

it('stay as they are when the row is split', () => {
	const { monitor } = splitNode(state, 'pair-x', 'rows');
	const settled = settlePairs(state.monitor, monitor!).root;
	const outer = findNode(settled, 'pair-x') as Container;
	expect(outer.pair).toBeUndefined();
	expect((outer.children[0] as Container).children.map((c) => c.basis)).toEqual([
		{ fr: 1 },
		{ fr: 1 }
	]);
});
