import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { MAX_LAUNCHER_ITEMS, type LauncherItem } from '../../core/launcher';
import LauncherEditor from './LauncherEditor';

const invoke = vi.hoisted(() => vi.fn<(command: string) => Promise<unknown>>());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

const changed = vi.fn<(items: LauncherItem[], typed?: boolean) => void>();
function Editor({ initial = [] }: { initial?: LauncherItem[] }) {
	const [items, setItems] = useState(initial);
	return (
		<LauncherEditor
			value={items}
			onChange={(next, typed) => {
				changed(next, typed);
				setItems(next);
			}}
		/>
	);
}
const show = async (initial?: LauncherItem[]) => {
	const view = render(<Editor initial={initial} />);
	await act(async () => {});
	return view;
};
const add = (option: string) => {
	fireEvent.click(screen.getByRole('combobox', { name: 'Add an item' }));
	fireEvent.click(screen.getByText(option, { selector: '.np-select-opt-label' }));
};

beforeEach(() => {
	changed.mockClear();
	invoke.mockReset();
	invoke.mockResolvedValue([{ name: 'Music', target: 'shell:music' }]);
});

it('adds an app from the list, and anything else by address', async () => {
	await show();
	expect(screen.getByText(/Nothing here yet/)).toBeVisible();
	add('Music');
	expect(changed).toHaveBeenLastCalledWith(
		[{ id: 'item', name: 'Music', target: 'shell:music' }],
		undefined
	);
	expect(screen.queryByLabelText('Opens')).toBeNull();

	add('A folder, file or website…');
	fireEvent.input(screen.getByLabelText('Opens'), { target: { value: 'C:\\Games' } });
	expect(changed.mock.lastCall).toEqual([
		[
			{ id: 'item', name: 'Music', target: 'shell:music' },
			{ id: 'item-2', name: '', target: 'C:\\Games' }
		],
		true
	]);
	expect(screen.getByLabelText('Name')).toHaveAttribute('placeholder', 'Games');
});

it('orders and removes items', async () => {
	await show([
		{ id: 'a', name: 'A', target: 'a' },
		{ id: 'b', name: 'B', target: 'b' }
	]);
	fireEvent.click(screen.getByRole('button', { name: 'B' }));
	fireEvent.click(screen.getByRole('button', { name: 'Move item up' }));
	expect(changed.mock.lastCall![0].map((item) => item.id)).toEqual(['b', 'a']);
	fireEvent.click(screen.getByRole('button', { name: 'Remove item' }));
	expect(changed.mock.lastCall![0].map((item) => item.id)).toEqual(['a']);
});

it('says when it is full, or when the apps are not known', async () => {
	invoke.mockRejectedValue('no');
	await show(
		Array.from({ length: MAX_LAUNCHER_ITEMS }, (_, n) => ({
			id: `${n}`,
			name: `${n}`,
			target: 'x'
		}))
	);
	expect(screen.getByRole('combobox', { name: 'Add an item' })).toBeDisabled();
	expect(screen.getByText(/could not be listed/)).toBeVisible();
});

it('ignores a list that comes after it closed', async () => {
	for (const settle of ['resolve', 'reject'] as const) {
		let done = () => {};
		invoke.mockReturnValue(
			new Promise((resolve, reject) => {
				done = () => (settle === 'resolve' ? resolve([]) : reject('no'));
			})
		);
		render(<Editor />).unmount();
		await act(async () => done());
	}
});
