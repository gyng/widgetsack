import { act, render } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { TrayItem, TrayWidget } from '../../core/trayItems';

const { getAppPrefs, onTrayWidgets, controlWidget } = vi.hoisted(() => ({
	getAppPrefs: vi.fn(),
	onTrayWidgets: vi.fn(),
	controlWidget: vi.fn()
}));
vi.mock('../../appUpdate', () => ({ getAppPrefs }));
vi.mock('../../bridge/trayItems', () => ({ onTrayWidgets }));
vi.mock('../../bridge/awake', () => ({
	keepAwakeStatus: async () => ({ active: false }),
	onAwakeChanged: async () => () => undefined,
	setKeepAwake: vi.fn()
}));
vi.mock('../stage/control', () => ({ controlWidget }));
import { trayRegistry } from '../../tray/useTrayItem';
import TrayWidgets from './TrayWidgets';

const action = { domain: 'media', service: 'next' };
const button: TrayWidget = {
	id: 'tray1',
	type: 'button',
	config: { label: 'Skip', actions: [action] }
};
const awake: TrayWidget = {
	id: 'tray2',
	type: 'keepawake',
	config: { tray: false, trayIcon: true }
};
const settle = () => act(async () => undefined);
let items: TrayItem[] = [];
let change: () => void;
const unlisten = vi.fn();
beforeEach(() => {
	vi.resetAllMocks();
	onTrayWidgets.mockImplementation(async (run) => {
		change = run;
		return unlisten;
	});
	trayRegistry.connect((now) => (items = now));
});

it('puts them in the tray without showing them, runs them, and follows changes', async () => {
	getAppPrefs.mockResolvedValue({ tray_widgets: [button, awake] });
	const view = render(<TrayWidgets />);
	await settle();
	expect(items.map(({ id, icon }) => [id, icon])).toEqual([
		['button:tray1', undefined],
		['app:keepawake', '']
	]);
	expect(view.container.firstElementChild).not.toBeVisible();
	trayRegistry.select('button:tray1');
	expect(controlWidget).toHaveBeenCalledWith({
		id: 'tray1',
		domain: 'macro',
		service: 'run',
		data: { actions: [action] }
	});
	getAppPrefs.mockResolvedValue({ tray_widgets: [] });
	change();
	await settle();
	expect(items).toEqual([]);
	view.unmount();
	expect(unlisten).toHaveBeenCalledOnce();
});

it('shows the newest list when an older one is slower', async () => {
	let slow!: (prefs: unknown) => void;
	getAppPrefs.mockReturnValueOnce(new Promise((done) => (slow = done)));
	render(<TrayWidgets />);
	await settle();
	getAppPrefs.mockResolvedValue({ tray_widgets: [button] });
	change();
	await settle();
	await act(async () => slow({ tray_widgets: [awake] }));
	expect(items.map(({ id }) => id)).toEqual(['button:tray1']);
});

it('reports what goes wrong and stays empty', async () => {
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	getAppPrefs.mockResolvedValue({ tray_widgets: [] });
	onTrayWidgets.mockRejectedValueOnce(new Error('no window'));
	render(<TrayWidgets />).unmount();
	await settle();
	onTrayWidgets.mockResolvedValueOnce(() => {
		throw new Error('gone');
	});
	const view = render(<TrayWidgets />);
	await settle();
	view.unmount();
	expect(warn.mock.calls.map(([what]) => what)).toEqual([
		'tray widgets failed',
		'tray widgets cleanup failed'
	]);
	warn.mockRestore();
});
