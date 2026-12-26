import { expect, it } from 'vitest';
import {
	addItem,
	itemLetter,
	itemName,
	launcherItems,
	launcherProblem,
	MAX_LAUNCHER_ITEMS,
	updateItem
} from './launcher';

it('reads hand-written items, each with its own id', () => {
	expect(launcherItems('x')).toEqual([]);
	expect(
		launcherItems([
			null,
			{ id: 'a', name: 'Files', target: 'explorer' },
			{ id: 'a', target: 5 },
			{ target: 'calc' },
			{ name: 'Again', target: 'calc' }
		])
	).toEqual([
		{ id: 'a', name: 'Files', target: 'explorer' },
		{ id: 'a-2', name: '', target: '' },
		{ id: 'item', name: '', target: 'calc' },
		{ id: 'item-2', name: 'Again', target: 'calc' }
	]);
	expect(launcherItems(Array(60).fill({ target: 'calc' }))).toHaveLength(MAX_LAUNCHER_ITEMS);
});

it('adds and changes one item', () => {
	const two = addItem(addItem([], { name: 'A', target: 'a' }), { name: 'B', target: 'b' });
	expect(updateItem(two, 'item-2', { name: 'C' })).toEqual([
		{ id: 'item', name: 'A', target: 'a' },
		{ id: 'item-2', name: 'C', target: 'b' }
	]);
});

it.each([
	['Own name ', 'calc', 'Own name'],
	['', 'https://www.example.com/a?b', 'example.com'],
	['', 'C:\\Games\\Quake.exe', 'Quake'],
	['', '/Applications/Photos.app', 'Photos'],
	['', 'C:\\Users\\', 'Users'],
	['', '', '']
])('names %j %j as %j', (name, target, shown) => {
	expect(itemName({ name, target })).toBe(shown);
});

it('has a letter for what has no icon', () => {
	expect(itemLetter('files')).toBe('F');
	expect(itemLetter('🎮 games')).toBe('🎮');
	expect(itemLetter('')).toBe('?');
});

it('tells an agent what a list needs', () => {
	expect(launcherProblem([{ target: 'calc' }])).toBeNull();
	for (const bad of ['calc', [{ name: 'Files' }], [null], Array(41).fill({ target: 'calc' })])
		expect(launcherProblem(bad)).toContain('"target"');
});
