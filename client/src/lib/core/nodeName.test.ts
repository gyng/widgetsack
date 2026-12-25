import { expect, it } from 'vitest';
import { container, group, leaf } from './layoutTree';
import { nodeName, placedName } from './nodeName';
import { createWidget } from './widget';

const named = (type: string, config: Record<string, unknown>) =>
	nodeName(leaf({ ...createWidget(type, 'w'), config }));

it('calls a clock by what it shows', () => {
	expect(named('clock', { format: 'HH:mm' })).toBe('Clock');
	expect(named('clock', { format: 'D MMMM' })).toBe('Date');
	expect(named('clock', { format: 'dddd' })).toBe('Weekday');
});

it('uses a label, with the type beside one that is only a symbol', () => {
	expect(named('gauge', { label: 'CPU' })).toBe('CPU');
	expect(named('text', { label: '↓' })).toBe('Text ↓');
	expect(named('nope', {})).toBe('nope');
	// One saved without any settings.
	expect(named('gauge', undefined as never)).toBe('Gauge');
});

it('names groups, containers and the cells of a grid', () => {
	const child = leaf(createWidget('text', 't'));
	const size = { w: 1, h: 1 };
	expect(nodeName(leaf(group('g', size, child, { name: 'Desk' })))).toBe('Desk');
	expect(nodeName(leaf(group('g', size, child, { def: 'd1' })))).toBe('d1');
	expect(nodeName(leaf(group('g', size, child)))).toBe('Group');
	expect(placedName(child, container('c', 'grid', [child]), 1)).toBe('Cell 2');
	expect(placedName(container('c', 'row', []), null, 0)).toBe('Row');
});
