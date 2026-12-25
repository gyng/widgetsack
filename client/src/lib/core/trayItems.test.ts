import { describe, expect, it, vi } from 'vitest';
import { createTrayRegistry, type TrayItem, addTrayWidget } from './trayItems';

const settled = () => Promise.resolve();
const none = () => undefined;

describe('tray registry', () => {
	it('sends the list at once, then each change of it once', async () => {
		const tray = createTrayRegistry();
		const sent: TrayItem[][] = [];
		tray.connect((items) => sent.push(items));
		expect(sent).toEqual([[]]); // clears what an earlier page left

		const lights = { id: 'b1', label: 'Lights' };
		tray.add('b1', lights, none);
		const remove = tray.add('b2', { id: 'b2', label: 'Fan' }, none);
		await settled();
		expect(sent).toHaveLength(2);
		expect(sent[1]).toEqual([lights, { id: 'b2', label: 'Fan' }]);

		// Rendered again with nothing new: nothing to send.
		remove();
		tray.add('b2', { id: 'b2', label: 'Fan' }, none);
		await settled();
		expect(sent).toHaveLength(2);
	});

	it('ignores the removal of an item that was replaced', async () => {
		const tray = createTrayRegistry();
		const send = vi.fn();
		const old = tray.add('a', { id: 'a', label: 'Old' }, none);
		tray.add('a', { id: 'a', label: 'New' }, none);
		old();
		tray.connect(send);
		expect(send).toHaveBeenCalledWith([{ id: 'a', label: 'New' }]);
	});

	it('lists a shared item once, and a click runs one of them', () => {
		const tray = createTrayRegistry();
		const [first, second, send] = [vi.fn(), vi.fn(), vi.fn()];
		tray.add('x', { id: 'app:awake', label: 'Awake', checked: true }, first);
		tray.add('y', { id: 'app:awake', label: 'Awake', checked: true }, second);
		tray.connect(send);
		expect(send.mock.lastCall?.[0]).toHaveLength(1);
		tray.select('app:awake');
		tray.select('gone');
		expect(first).toHaveBeenCalledOnce();
		expect(second).not.toHaveBeenCalled();
	});

	it('sends nothing before it is connected or after it is stopped', async () => {
		const tray = createTrayRegistry();
		tray.add('a', { id: 'a', label: 'A' }, none);
		await settled();
		const [send, newer] = [vi.fn(), vi.fn()];
		const stop = tray.connect(send);
		tray.connect(newer);
		stop(); // no longer the one in use
		tray.add('b', { id: 'b', label: 'B' }, none);
		await settled();
		expect(send).toHaveBeenCalledOnce();
		expect(newer).toHaveBeenCalledTimes(2);
	});
});

it('gives an added widget an id that was never used, so it cannot start hidden', () => {
	const [first] = addTrayWidget([], 'button');
	const [again] = addTrayWidget([], 'button');
	expect(again.id).not.toBe(first.id);
	expect(addTrayWidget([first], 'keepawake')[0]).toBe(first);
});
