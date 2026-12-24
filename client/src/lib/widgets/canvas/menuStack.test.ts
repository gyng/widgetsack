import { describe, expect, it } from 'vitest';
import { container, group, leaf } from '../../core/layoutTree';
import type { WidgetInstance } from '../../core/layout';
import type { ContainerBox, Renderable } from '../../core/solve';
import { disambiguate, kindLabel, menuStack } from './menuStack';

const widget = (id: string, type = 'gauge'): WidgetInstance => ({
	id,
	type,
	rect: { x: 0, y: 0, w: 10, h: 10 },
	config: {}
});
const drawn = (id: string, x: number, w: number, selectId = id): Renderable => ({
	id,
	selectId,
	instance: widget(id),
	rect: { x, y: 0, w, h: 10 },
	movable: false
});
const box = (id: string, w: number): ContainerBox => ({
	id,
	name: `Row ${id}`,
	rect: { x: 0, y: 0, w, h: 10 },
	kind: 'row',
	empty: false
});

describe('menuStack', () => {
	const card = leaf(group('card', { w: 10, h: 10 }, leaf(widget('inner')), { name: 'Card' }));
	const root = container('root', 'col', [leaf(widget('back')), leaf(widget('aside'))]);
	const monitor = { root, floating: [card] };

	it('lists what is under the pointer: front to back, then its containers, smallest first', () => {
		const renderables = [
			drawn('back', 0, 10),
			drawn('aside', 50, 10),
			drawn('card/inner', 0, 10, 'card'),
			drawn('card/other', 0, 10, 'card'), // the same group once
			drawn('gone', 0, 10) // removed since it was measured
		];
		const stack = menuStack({ x: 5, y: 5 }, monitor, renderables, [
			box('root', 100),
			box('wide', 80),
			box('narrow', 20)
		]);
		expect(stack.map((s) => s.id)).toEqual(['gone', 'card', 'back', 'narrow', 'wide']);
		expect(stack[0].label).toBe('gauge');
		expect(stack[1].label).toBe('Card');
		expect(stack[3].label).toBe('Row narrow');
	});
});

it('names a selected node after what it is', () => {
	expect(kindLabel(container('c', 'grid', []))).toBe('grid');
	expect(kindLabel(leaf(widget('w', 'clock')))).toBe('clock');
	expect(kindLabel(leaf(group('g', { w: 1, h: 1 }, leaf(widget('w')))))).toBe('group');
	expect(kindLabel(leaf(group('g', { w: 1, h: 1 }, leaf(widget('w')), { name: 'CPU' })))).toBe(
		'group CPU'
	);
});

it('tells look-alikes apart', () => {
	const items = [
		{ id: 'a', label: 'gauge' },
		{ id: 'b', label: 'clock' },
		{ id: 'c', label: 'gauge' }
	];
	expect(disambiguate(items, false).map((i) => i.label)).toEqual(['gauge', 'clock', 'gauge (2)']);
	expect(disambiguate(items, true).map((i) => i.label)).toEqual([
		'gauge · a',
		'clock · b',
		'gauge · c'
	]);
});
