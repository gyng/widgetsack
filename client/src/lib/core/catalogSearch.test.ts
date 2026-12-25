import { expect, it } from 'vitest';
import '../widgets/registry';
import { finds, searchableWidget } from './catalogSearch';
import { listMetas } from './widget';

const found = (query: string) =>
	listMetas()
		.map(({ type }) => type)
		.filter((type) => finds(query, searchableWidget(type)));

it('finds widgets by everyday words', () => {
	for (const [query, type] of [
		['ram', 'readings'],
		['music', 'spectrum'],
		['sound', 'volume'],
		['todo', 'checklist'],
		['photos', 'image'],
		['caffeine', 'keepawake'],
		['claude', 'aiusage'],
		['temperature', 'gpu']
	])
		expect(found(query), query).toContain(type);
	expect(found('ram')).not.toContain('spectrum');
});

it('matches a part of a name, and every word of a query', () => {
	expect(found('awake')).toContain('keepawake');
	expect(found('keepaw')).toContain('keepawake');
	expect(found('cpu memory')).toContain('readings');
	expect(found('cpu zebra')).toEqual([]);
	expect(finds('', { name: 'Anything' })).toBe(true);
	expect(finds('office', { name: 'Desk', about: ['For the office'] })).toBe(true);
	expect(searchableWidget('gone')).toMatchObject({ name: 'gone' });
});
