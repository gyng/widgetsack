import { describe, expect, it } from 'vitest';
import { insertChild, removeNode, updateContainer } from './layoutEdit';
import {
	container,
	group,
	leaf,
	type Container,
	type LayoutNode,
	type MonitorLayout
} from './layoutTree';
import { parseLayoutNode } from './migration';
import { insertInto, settlePairs, unpaired, wrapBeside } from './pairs';
import { freshIds } from './templates';
import { createWidget } from './widget';

const node = (id: string, basis?: LayoutNode['basis'], w = 100, h = 120): LayoutNode => {
	const unit = { ...createWidget('gauge', id), rect: { x: 0, y: 0, w, h } };
	return basis === undefined ? leaf(unit) : { ...leaf(unit), basis };
};
const col = (...children: LayoutNode[]) => container('root', 'col', children);
const on = (root: Container): MonitorLayout => ({ root, floating: [] });
const settle = (before: Container, after: Container) => settlePairs(on(before), on(after)).root;
const pairIn = (root: Container) => root.children[0] as Container;
const beside = (root: Container, side: 'left' | 'right' | 'above' | 'below', made: LayoutNode) =>
	wrapBeside(root, { id: 'A', side }, made, 'x');

describe('wrapBeside', () => {
	it('shares the width, and is as tall as the taller one', () => {
		const pair = pairIn(beside(col(node('A'), node('B')), 'right', node('C', 40, 100, 150)));
		expect(pair).toMatchObject({ id: 'pair-x', kind: 'row', basis: 150, align: 'stretch' });
		expect(pair.children.map((c) => [c.id, c.basis])).toEqual([
			['A', { fr: 1 }],
			['C', { fr: 1 }]
		]);
	});

	it('stacks with the height of each, as wide as the wider one', () => {
		const pair = pairIn(beside(col(node('A', 80), node('B')), 'above', node('C', undefined, 70)));
		expect(pair).toMatchObject({ kind: 'col', basis: 80 });
		expect(pair.children.map((c) => [c.id, c.basis])).toEqual([
			['C', undefined],
			['A', undefined]
		]);
	});

	it('goes by the size of a group, by what a container holds, and keeps a share', () => {
		const panel = leaf(group('G', { w: 10, h: 300 }, node('g')));
		expect(pairIn(beside(col(node('A', 50)), 'left', panel)).basis).toBe(300);
		expect(pairIn(beside(col(node('A', 50)), 'left', container('c', 'row', []))).basis).toBe(50);
		const boxes = col(container('A', 'row', []));
		expect(pairIn(beside(boxes, 'left', container('c', 'row', []))).basis).toBeUndefined();
		expect(pairIn(beside(col(node('A', { fr: 2 })), 'left', node('C'))).basis).toEqual({ fr: 2 });
	});
});

describe('settlePairs', () => {
	const before = col(node('A', 40), node('B', { fr: 1 }));
	const paired = beside(before, 'right', node('C', 60));

	it('leaves everything else alone', () => {
		const same = on(paired);
		expect(settlePairs(same, same)).toBe(same);
		expect(settle(before, paired)).toBe(paired);
		const nested = col(container('box', 'row', [node('D')]), node('A'));
		expect(settle(before, nested)).toBe(nested);
	});

	it('goes once one widget is left, which gets its size back', () => {
		expect(settle(paired, removeNode(paired, 'C'))).toEqual(before);
		expect(settle(paired, removeNode(removeNode(paired, 'C'), 'A')).children).toEqual([
			before.children[1]
		]);
		const inside = col(container('box', 'col', [pairIn(paired)]));
		const box = settle(inside, removeNode(inside, 'C')).children[0] as Container;
		expect(box.children).toEqual([before.children[0]]);
	});

	it('gives what leaves it its size back, unless it was sized or paired again', () => {
		const c = pairIn(paired).children[1];
		const without = removeNode(paired, 'C');
		expect(settle(paired, insertChild(without, 'root', c)).children.at(-1)).toEqual(node('C', 60));
		const sized = { ...c, basis: { fr: 3 } };
		expect(settle(paired, insertChild(without, 'root', sized)).children.at(-1)).toEqual(sized);
		const again = wrapBeside(without, { id: 'B', side: 'left' }, c, 'y');
		expect(settle(paired, again).children[1]).toMatchObject({ id: 'pair-y' });
	});

	it('gives sizes back after a stack too', () => {
		const row = container('root', 'row', [node('A', { fr: 1 }), node('C', 90)]);
		const stack = wrapBeside(row, { id: 'C', side: 'above' }, node('N', 30), 'x');
		expect(settle(stack, removeNode(stack, 'N'))).toEqual(row);
		const out = (stack.children[1] as Container).children[0];
		const back = insertChild(removeNode(stack, 'N'), 'root', out);
		expect(settle(stack, back).children.map((c) => c.basis)).toEqual([{ fr: 1 }, 90, 30]);
	});

	it('keeps sizes when the two in a row are stacked instead', () => {
		const row = wrapBeside(col(node('B', 60)), { id: 'B', side: 'left' }, node('A', 40), 'x');
		const a = unpaired(row, pairIn(row).children[0]);
		const stacked = wrapBeside(removeNode(row, 'A'), { id: 'B', side: 'above' }, a, 'y');
		const settled = settle(row, stacked);
		expect(settled.children).toMatchObject([{ id: 'pair-y', kind: 'col', pair: { A: 40, B: 60 } }]);
		expect(settled.children[0].basis).toBeUndefined();
		expect(settle(settled, removeNode(settled, 'A'))).toEqual(col(node('B', 60)));
	});

	it('hands the share on when a stack inside a row goes', () => {
		const stack = wrapBeside(paired, { id: 'C', side: 'below' }, node('D', 20), 'y');
		const row = pairIn(settle(stack, removeNode(stack, 'D')));
		expect(row.children.map((c) => [c.id, c.basis])).toEqual([
			['A', { fr: 1 }],
			['C', { fr: 1 }]
		]);
		// Also for one that was never a member of the outer pair, and for a stack that holds rows.
		const last = settle(stack, removeNode(removeNode(stack, 'C'), 'A'));
		expect(last.children[0]).toEqual(node('D', 20));
		const plain = beside(col(node('A')), 'right', node('C'));
		const three = wrapBeside(plain, { id: 'C', side: 'below' }, node('D'), 'y');
		expect(pairIn(settle(three, removeNode(three, 'D'))).pair).toMatchObject({ C: null });
		const tall = container('root', 'row', [node('B', { fr: 2 }), node('X', 9)]);
		const over = wrapBeside(tall, { id: 'B', side: 'above' }, node('G'), 'x');
		const both = wrapBeside(over, { id: 'B', side: 'right' }, node('E'), 'y');
		const one = settle(both, removeNode(both, 'E'));
		expect(pairIn(one).children[1].basis).toBeUndefined();
		expect(settle(one, removeNode(one, 'G')).children[0].basis).toEqual({ fr: 2 });
		const alone = col(row);
		expect(settle(alone, removeNode(alone, 'A')).children).toEqual([node('C', 60)]);
	});

	it('stays with one widget once something was set on it', () => {
		const set = updateContainer(paired, 'pair-x', { pad: 8 });
		expect(pairIn(settle(set, removeNode(set, 'C'))).id).toBe('pair-x');
	});

	it('works the same after a copy and after a reload', () => {
		const copy = freshIds(paired) as Container;
		const second = pairIn(copy).children[1].id;
		expect(settle(copy, removeNode(copy, second)).children[0].basis).toBe(40);
		const three = insertChild(paired, 'pair-x', node('D', { fr: 2 }));
		expect(Object.keys(pairIn(freshIds(three) as Container).pair!)).toHaveLength(2);
		const loaded = parseLayoutNode(JSON.parse(JSON.stringify(paired))) as Container;
		expect(settle(loaded, removeNode(loaded, 'C')).children[0].basis).toBe(40);
		const auto = beside(col(node('A')), 'right', node('C'));
		expect(parseLayoutNode(auto)).toEqual(auto);
	});
});

it('insertInto: a third widget shares the width too, but only in a pair', () => {
	const root = beside(col(node('A')), 'right', node('C'));
	const row = pairIn(insertInto(root, 'pair-x', node('D', 70), 1));
	expect(row.children[1]).toEqual(node('D', { fr: 1 }));
	expect(row.pair).toEqual({ A: null, C: null, D: 70 });
	expect(insertInto(root, 'root', node('D', 70), 0).children[0]).toEqual(node('D', 70));
	expect(insertInto(root, 'gone', node('D'), 0)).toEqual(insertChild(root, 'gone', node('D'), 0));
	expect(pairIn(insertInto(root, 'pair-x', node('E'), 0)).pair).toMatchObject({ E: null });
});

it('unpaired: only what the pair gave a node is taken back', () => {
	const root = beside(col(node('A')), 'right', node('C', 60));
	expect(unpaired(root, pairIn(root).children[1])).toEqual(node('C', 60));
	const third = node('D', { fr: 2 });
	expect(unpaired(insertChild(root, 'pair-x', third), third)).toBe(third);
	const fixed = node('C', 30);
	expect(unpaired(root, fixed)).toBe(fixed);
	expect(unpaired(col(third), third)).toBe(third);
});
