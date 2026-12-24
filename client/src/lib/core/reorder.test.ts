import { expect, it } from 'vitest';
import { moveItem } from './reorder';

it('moves an item to a place in the list, and never past its ends', () => {
	const items = ['a', 'b', 'c'].map((id) => ({ id }));
	const order = (id: string, index: number) =>
		moveItem(items, id, index)
			.map((item) => item.id)
			.join('');
	expect(order('a', 1)).toBe('bac');
	expect(order('c', 0)).toBe('cab');
	expect(order('a', 9)).toBe('bca');
	expect(order('b', -4)).toBe('bac');
	expect(moveItem(items, 'nope', 0)).toBe(items);
});
