import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { KEEP_AWAKE_ITEM } from '../core/awake';
import type { ActiveTrayItem } from '../core/trayItems';

const { listTrayItems, onTrayChanged, showTrayItem } = vi.hoisted(() => ({
	listTrayItems: vi.fn(),
	onTrayChanged: vi.fn(),
	showTrayItem: vi.fn()
}));
vi.mock('../bridge/trayItems', () => ({ listTrayItems, onTrayChanged, showTrayItem }));
import ActiveTrayItems from './ActiveTrayItems';

const awake: ActiveTrayItem = {
	id: KEEP_AWAKE_ITEM,
	label: 'Coffee',
	icon: true,
	shown: true
};
const lights: ActiveTrayItem = {
	id: 'button:1',
	label: 'Lights',
	icon: false,
	shown: true
};
let change: (items: ActiveTrayItem[]) => void;
const unlisten = vi.fn();
const settle = () => act(async () => undefined);
const rows = () =>
	within(screen.getByRole('list'))
		.getAllByRole('listitem')
		.map((row) => [...row.children].map((cell) => cell.textContent).join(': '));
beforeEach(() => {
	vi.resetAllMocks();
	onTrayChanged.mockImplementation(async (run) => {
		change = run;
		return unlisten;
	});
});

it('says which widget put each thing there, and follows changes until it is closed', async () => {
	listTrayItems.mockResolvedValue([awake, lights]);
	const view = render(<ActiveTrayItems />);
	await settle();
	expect(rows()).toEqual([
		'widgetsack: main icon',
		'Coffee: Keep awake, own icon',
		'Lights: Button, right-click menu'
	]);
	act(() => change([{ ...awake, label: 'Keep awake', icon: false }]));
	expect(rows()).toEqual(['widgetsack: main icon', 'Keep awake: right-click menu']);
	view.unmount();
	expect(unlisten).toHaveBeenCalledOnce();
});

it('keeps a change that arrives before the first list', async () => {
	let answer!: (items: ActiveTrayItem[]) => void;
	listTrayItems.mockReturnValue(new Promise((done) => (answer = done)));
	render(<ActiveTrayItems />);
	await settle();
	act(() => change([lights]));
	await act(async () => answer([]));
	expect(rows()).toHaveLength(2);
});

it('still lists the main icon when the rest cannot be read', async () => {
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	listTrayItems.mockRejectedValue(new Error('outside the app'));
	unlisten.mockImplementation(() => {
		throw new Error('gone');
	});
	const view = render(<ActiveTrayItems />);
	await settle();
	expect(rows()).toEqual(['widgetsack: main icon']);
	view.unmount();
	expect(warn.mock.calls.map(([what]) => what)).toEqual([
		'tray list failed',
		'tray list cleanup failed'
	]);
	warn.mockRestore();
});

it('hides an icon or a menu item, keeps it listed, and says when that fails', async () => {
	listTrayItems.mockResolvedValue([awake, lights]);
	render(<ActiveTrayItems />);
	await settle();
	const icon = screen.getByRole('checkbox', { name: 'Show Coffee, own icon' });
	const item = screen.getByRole('checkbox', { name: 'Show Lights, right-click menu' });
	showTrayItem.mockRejectedValueOnce('no disk space');
	await act(async () => fireEvent.click(item));
	expect(item).toBeChecked();
	expect(screen.getByText('Not changed: no disk space')).toBeVisible();
	showTrayItem.mockResolvedValueOnce([{ ...awake, shown: false }, lights]);
	await act(async () => fireEvent.click(icon));
	expect(showTrayItem).toHaveBeenLastCalledWith(awake, false);
	expect(icon).not.toBeChecked();
	expect(item).toBeChecked();
	expect(screen.queryByText(/Not changed/)).toBeNull();
});
