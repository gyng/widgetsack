import { expect, it } from 'vitest';
import '../widgets/registry';
import { askedFor, didYouMeanWidget, finds, searchableWidget } from './catalogSearch';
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

it('takes a request down to what it is about', () => {
	expect(askedFor('Show me my Spotify song')).toEqual(['spotify', 'song']);
	expect(askedFor('show it to me')).toEqual(['show', 'it', 'to', 'me']);
});

it('suggests the widget a wrong type means, before one that is spelled like it', () => {
	const types = ['bar', 'cpu', 'tempo', 'spectrum', 'clock'];
	expect(didYouMeanWidget('bpm', types)).toBe(' Did you mean "tempo"?');
	expect(didYouMeanWidget('spectrogram', types)).toBe(' Did you mean "spectrum"?');
	expect(didYouMeanWidget('clokc', types)).toBe(' Did you mean "clock"?');
});
