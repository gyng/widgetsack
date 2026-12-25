import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { TrayWidget } from '../core/trayItems';

const { getAppPrefs, setTrayWidgets } = vi.hoisted(() => ({
	getAppPrefs: vi.fn(),
	setTrayWidgets: vi.fn()
}));
vi.mock('../appUpdate', () => ({ getAppPrefs }));
vi.mock('../bridge/trayItems', () => ({ setTrayWidgets }));
import TrayAdder from './TrayAdder';

const settle = () => act(async () => undefined);
const show = async (tray_widgets: TrayWidget[] = []) => {
	getAppPrefs.mockResolvedValue({ tray_widgets });
	const view = render(<TrayAdder />);
	await settle();
	return view;
};
const add = async (name: string) => {
	fireEvent.click(screen.getByRole('combobox', { name: 'Add to the tray' }));
	fireEvent.click(screen.getByText(name, { selector: '.np-select-opt-label' }));
	await settle();
};
const click = async (name: string | RegExp) => {
	fireEvent.click(screen.getByRole('button', { name }));
	await settle();
};
const saved = (): TrayWidget[] => setTrayWidgets.mock.lastCall![0];
beforeEach(() => vi.resetAllMocks());

it('adds a widget, sets it up, moves it and removes it', async () => {
	await show();
	await add('Button / Macro');
	expect(saved()).toEqual([
		{ id: expect.any(String), type: 'button', config: { label: 'Button', tray: true } }
	]);
	expect(screen.getByText('Shows once it has an action.')).toBeVisible();
	expect(screen.queryByText('Show in the tray menu')).toBeNull();
	await add('Keep awake');
	expect(saved()[1]).toMatchObject({ type: 'keepawake', config: { trayIcon: true } });
	fireEvent.input(screen.getByLabelText('label'), { target: { value: 'Coffee' } });
	await settle();
	expect(saved()[1].config.label).toBe('Coffee');
	expect(saved()[0].config.label).toBe('Button');
	await click('Move item up');
	expect(saved().map(({ type }) => type)).toEqual(['keepawake', 'button']);
	// One switch for the whole computer is enough.
	fireEvent.click(screen.getByRole('combobox', { name: 'Add to the tray' }));
	expect(screen.queryByText('Keep awake', { selector: '.np-select-opt-label' })).toBeNull();
	await click('Remove item');
	expect(saved().map(({ type }) => type)).toEqual(['button']);
});

it('says when a change could not be saved, until one is', async () => {
	await show([{ id: 'tray1', type: 'button', config: { label: 'Tea', actions: [{}] } }]);
	setTrayWidgets.mockRejectedValueOnce('no disk space');
	await add('Keep awake');
	expect(screen.getByText('Not saved: no disk space')).toBeVisible();
	await click('Remove item');
	expect(screen.queryByText(/Not saved/)).toBeNull();
	await click('Tea');
	expect(screen.queryByText('Shows once it has an action.')).toBeNull();
});

it('ignores a list that arrives after it is closed', async () => {
	let answer!: (prefs: unknown) => void;
	getAppPrefs.mockReturnValue(new Promise((done) => (answer = done)));
	const view = render(<TrayAdder />);
	expect(view.container).toBeEmptyDOMElement();
	view.unmount();
	await act(async () => answer({ tray_widgets: [] }));
});
