import { expect, it } from 'vitest';
import { container, group, leaf } from '../../core/layoutTree';
import { createWidget } from '../../core/widget';
import { dirtyKeys } from './dirty';

const base = createWidget('gauge', 'a');
const keys = (...args: Parameters<typeof dirtyKeys>) => [...dirtyKeys(...args)].sort();

it('lists only what differs in a widget, including settings that were removed', () => {
	const saved = { ...base, sensor: 'cpu.total', config: { a: 1, gone: 2 }, css: undefined };
	expect(keys({ widget: saved }, { widget: structuredClone(saved) }, false)).toEqual([]);
	const now = {
		...saved,
		sensor: 'gpu.util',
		rect: { ...saved.rect, x: 99 },
		config: { a: 1, b: 3 },
		css: 'x'
	};
	expect(keys({ widget: now }, { widget: saved }, false)).toEqual([
		'config.b',
		'config.gone',
		'css',
		'rect.x',
		'sensor'
	]);
});

it('compares containers by value, and treats an unset overlap as off', () => {
	const saved = container('c', 'grid', [], { gap: 4, pad: { t: 1, r: 1, b: 1, l: 1 } });
	const same = { ...structuredClone(saved), overlap: false };
	expect(keys({ container: same }, { container: saved }, false)).toEqual([]);
	const now = { ...saved, gap: 5, overlap: true, condition: { kind: 'appOpen' as const } };
	expect(keys({ container: now }, { container: saved }, false)).toEqual([
		'condition',
		'gap',
		'overlap'
	]);
});

it('compares the name, CSS and parameters of a group', () => {
	const saved = group('g', { w: 1, h: 1 }, leaf(base), { name: 'A', params: { p: '1', q: '2' } });
	expect(keys({ group: saved }, { group: structuredClone(saved) }, false)).toEqual([]);
	const now = { ...saved, name: 'B', css: 'x', params: { p: '1', q: '3' } };
	expect(keys({ group: now }, { group: saved }, false)).toEqual(['css', 'name', 'param.q']);
});

it('counts everything as unsaved when the node is new or has no baseline', () => {
	const widget = { ...base, config: { a: 1 } };
	const all = keys({ widget }, { widget }, true);
	expect(all).toEqual(['config.a', 'css', 'rect.h', 'rect.w', 'rect.x', 'rect.y', 'sensor']);
	expect(keys({ widget }, {}, false)).toEqual(all);
	const box = container('c', 'row', []);
	expect(keys({ container: box }, { container: box }, true)).toContain('kind');
	const unit = group('g', { w: 1, h: 1 }, leaf(base), { params: { p: '1' } });
	expect(keys({ group: unit }, { group: unit }, true)).toEqual(['css', 'name', 'param.p']);
});
