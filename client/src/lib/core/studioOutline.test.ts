import { expect, it } from 'vitest';
import { container, group, leaf, type Library } from './layoutTree';
import { outlineNode, readNode } from './studioOutline';
import { createWidget, registerMeta } from './widget';

registerMeta({
	type: 'outline-test',
	defaultConfig: { a: 1, text: '' },
	defaultCss: 'color: red;'
});
const widget = (id: string, more = {}) => ({ ...createWidget('outline-test', id), ...more });

it('lists what sets each node apart and leaves out the defaults', () => {
	const long = 'x'.repeat(200);
	const tree = container('root', 'row', [
		leaf(widget('plain')),
		leaf(
			widget('own', {
				sensor: 'cpu.total',
				config: { a: 2, text: long },
				css: long,
				tokens: { '--a': '1' }
			})
		)
	]);
	const { children } = outlineNode(tree) as { children: Record<string, unknown>[] };
	expect(Object.keys(children[0])).toEqual(['id', 'type', 'rect']);
	expect(children[1]).toMatchObject({ sensor: 'cpu.total', tokens: { '--a': '1' } });
	expect(children[1].css).toMatch(/200 characters; read this id/);
	expect((children[1].config as Record<string, unknown>).a).toBe(2);
	expect(outlineNode(leaf({ ...widget('odd'), type: 'gone' }))).toMatchObject({ type: 'gone' });
});

it('reads groups and saved widgets by their rendered ids', () => {
	const inner = container('box', 'col', [leaf(widget('w'))]);
	const library = {
		version: 1,
		defs: [{ id: 'def', name: 'Mine', size: { w: 1, h: 1 }, child: inner }]
	} as Library;
	const saved = leaf(
		group('g', { w: 1, h: 1 }, inner, { def: 'def', params: { p: 1 }, config: { x: 5 } })
	);
	expect(outlineNode(saved, library)).toMatchObject({
		group: 'Mine',
		widget: 'Mine',
		rect: { x: 5 },
		params: { p: 1 },
		child: { id: 'g/box', children: [{ id: 'g/box'.replace('box', 'w') }] }
	});
	expect(outlineNode(leaf(group('s', { w: 1, h: 1 }, inner, { css: 'color: red' })))).toMatchObject(
		{
			group: 'group',
			css: 'color: red'
		}
	);
	expect(outlineNode(leaf(group('h', { w: 1, h: 1 }, inner, { name: 'Card' })))).toMatchObject({
		group: 'Card'
	});
	expect(outlineNode(leaf(group('h', { w: 1, h: 1 }, inner)))).toMatchObject({ group: 'group' });
	const root = container('root', 'row', [leaf(widget('a')), saved]);
	expect(readNode(root, 'g/w', library)?.id).toBe('w');
	expect(readNode(root, 'g', library)).toBe(saved);
	expect(readNode(root, 'nope', library)).toBeNull();
});
