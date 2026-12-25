import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_MENU_BAR_LOOK, type MenuBarConfig } from '../core/menuBar';
import { registerSource, unregisterSource } from '../core/plugin';
import { createTelemetryHub } from '../core/telemetry';

const { loadMenuBarConfig, saveMenuBarConfig } = vi.hoisted(() => ({
	loadMenuBarConfig: vi.fn(),
	saveMenuBarConfig: vi.fn()
}));
const menuBarImage = vi.hoisted(() => vi.fn());
const { getAppPrefs } = vi.hoisted(() => ({ getAppPrefs: vi.fn() }));
vi.mock('../appUpdate', () => ({ getAppPrefs }));
vi.mock('./menuBarImage', () => ({ menuBarImage }));
vi.mock('../bridge/themes', () => ({ listThemes: async () => ['Mine'] }));
vi.mock('../bridge/menubar', () => ({ loadMenuBarConfig, saveMenuBarConfig }));

import MenuBarSettings from './MenuBarSettings';
import { renderWithHub } from './testHub';

const START: MenuBarConfig = {
	enabled: true,
	items: [{ sensor: 'cpu.total', label: 'CPU' }],
	widgets: [
		{ type: 'readings', height: 94, config: {} },
		{ type: 'gauge', height: 90, config: {} }
	],
	look: DEFAULT_MENU_BAR_LOOK
};
const saved = (): MenuBarConfig => saveMenuBarConfig.mock.lastCall![0];
const settle = () => act(async () => {});
const open = async () => {
	const hub = createTelemetryHub();
	for (const sensor of ['cpu.total', 'gpu.util'])
		hub.ingest({ sensor, ts_ms: 1, value: { kind: 'scalar', value: 7 } });
	const view = renderWithHub(<MenuBarSettings />, hub);
	await settle();
	return view;
};
const click = async (name: string | RegExp) => {
	fireEvent.click(screen.getByRole('button', { name }));
	await settle();
};
const pick = async (name: string, option: string) => {
	fireEvent.click(screen.getByRole('combobox', { name }));
	fireEvent.click(screen.getByText(option, { selector: '.np-select-opt-label' }));
	await settle();
};
const panel = () => within(screen.getByRole('list', { name: 'Panel widgets' }));

beforeEach(() => {
	getAppPrefs.mockReset().mockResolvedValue({ claude_keychain: false });
	loadMenuBarConfig.mockReset().mockResolvedValue(START);
	saveMenuBarConfig.mockReset().mockImplementation(async (config) => config ?? START);
});

it('saves each change to the readings beside the icon', async () => {
	await open();
	await pick('Add a reading', 'GPU');
	expect(saved().items).toEqual([...START.items, { sensor: 'gpu.util', label: 'GPU' }]);
	fireEvent.input(screen.getByLabelText('Reading label'), { target: { value: '' } });
	await settle();
	expect(saved().items[1].label).toBe('');
	await click('Remove reading');
	expect(saved()).toEqual(START);
});

it('adds, sets up, moves and removes the widgets of the panel', async () => {
	await open();
	await pick('Add a widget', 'Clock');
	expect(saved().widgets.map(({ type }) => type)).toEqual(['readings', 'gauge', 'clock']);
	await click('Move widget up');
	expect(saved().widgets.map(({ type }) => type)).toEqual(['readings', 'clock', 'gauge']);
	await click('Remove widget');

	fireEvent.click(panel().getByRole('button', { name: /^Gauge/ }));
	await pick('Widget sensor', 'GPU');
	fireEvent.change(screen.getByLabelText('Widget height'), { target: { value: '120' } });
	fireEvent.input(screen.getByLabelText('label'), { target: { value: 'Load' } });
	await settle();
	expect(saved().widgets[1]).toEqual({
		type: 'gauge',
		height: 120,
		sensor: 'gpu.util',
		config: { label: 'Load' }
	});

	// Readings measures itself, so there is no height to set.
	fireEvent.click(panel().getByRole('button', { name: 'Readings' }));
	expect(screen.queryByLabelText('Widget height')).toBeNull();
});

it('styles the text and the panel', async () => {
	await open();
	await pick('Menu bar font', 'Monospaced');
	await pick('Menu bar font weight', 'Bold');
	await pick('Menu bar text size', '12 pt');
	fireEvent.change(screen.getByLabelText('Between readings'), { target: { value: ' | ' } });
	fireEvent.change(screen.getByLabelText('Panel width'), { target: { value: '400' } });
	await pick('Panel theme', 'Mine');
	expect(saved().look).toEqual({
		...DEFAULT_MENU_BAR_LOOK,
		font: 'mono',
		weight: 'bold',
		size: 12,
		separator: ' | ',
		width: 400,
		theme: 'Mine'
	});
});

it('changes the icon, or leaves only the readings', async () => {
	await open();
	const icon = (name: string) => screen.getByRole('radio', { name });
	expect(icon('Cat')).toBeChecked();
	fireEvent.click(icon('Gauge'));
	await settle();
	expect(saved().look.icon).toBe('gauge');
	fireEvent.click(icon('None'));
	await settle();
	expect(saved().look.icon).toBe('none');
	expect(screen.getByText(/^The cat comes back/)).toBeVisible();
	fireEvent.click(screen.getByRole('checkbox'));
	await settle();
	expect(screen.getByText(/^The cat stays/)).toBeVisible();
});

it('takes your own image as the icon', async () => {
	await open();
	const file = screen.getByLabelText<HTMLInputElement>('Icon image');
	const chooser = vi.spyOn(file, 'click').mockImplementation(() => undefined);
	const own = new File(['x'], 'me.png', { type: 'image/png' });
	const choose = async (files: File[]) => {
		fireEvent.change(file, { target: { files } });
		await settle();
	};
	// Without an image yet, there is one to choose first.
	fireEvent.click(screen.getByRole('radio', { name: 'Upload image…' }));
	expect(chooser).toHaveBeenCalledOnce();
	expect(saveMenuBarConfig).not.toHaveBeenCalled();
	await choose([]);

	menuBarImage.mockRejectedValueOnce(new Error('not a picture'));
	await choose([own]);
	expect(screen.getByText('not a picture')).toBeVisible();
	menuBarImage.mockResolvedValue({ image: 'data:image/png;base64,AA', tint: false });
	await choose([own]);
	expect(screen.queryByText('not a picture')).toBeNull();
	expect(saved().look).toMatchObject({ icon: 'custom', tint: false });
	const mine = screen.getByRole('radio', { name: 'Your image' });
	expect(mine.querySelector('img')).not.toBeNull();
	fireEvent.click(screen.getByRole('checkbox', { name: /^Match/ }));
	await settle();
	expect(saved().look.tint).toBe(true);
	expect(mine.querySelector('img')).toBeNull();
	expect(mine.querySelector('.mb-shape')).not.toBeNull();
	await click('Change image…');
	expect(chooser).toHaveBeenCalledTimes(2);

	fireEvent.click(screen.getByRole('radio', { name: 'Cat' }));
	fireEvent.click(screen.getByRole('radio', { name: 'Your image' }));
	await settle();
	expect(saved().look.icon).toBe('custom');
	expect(chooser).toHaveBeenCalledTimes(2);
});

it('keeps an edit made while an image loads or a reset is saved', async () => {
	await open();
	await click(/^CPU/);
	let loaded: (value: object) => void = () => undefined;
	menuBarImage.mockReturnValueOnce(new Promise((resolve) => (loaded = resolve)));
	const own = new File(['x'], 'me.png', { type: 'image/png' });
	fireEvent.change(screen.getByLabelText('Icon image'), { target: { files: [own] } });
	await click('Remove reading');
	await act(async () => loaded({ image: 'data:image/png;base64,AA', tint: false }));
	expect(saved()).toMatchObject({ items: [], look: { icon: 'custom' } });

	let reset: (value: MenuBarConfig) => void = () => undefined;
	saveMenuBarConfig.mockReturnValueOnce(new Promise((resolve) => (reset = resolve)));
	await click('Reset menu bar');
	fireEvent.click(screen.getByRole('radio', { name: 'Cat' }));
	await act(async () => reset(START));
	expect(saved().look.icon).toBe('cat');
	expect(screen.getByRole('radio', { name: 'Cat' })).toHaveAttribute('aria-checked', 'true');
	expect(screen.queryByRole('button', { name: 'Remove reading' })).toBeNull();
});

it('can be turned off, and reset', async () => {
	await open();
	fireEvent.click(screen.getByRole('checkbox'));
	await settle();
	expect(saved().enabled).toBe(false);
	expect(screen.queryByRole('list')).toBeNull();
	expect(screen.getByText(/Click it to open Studio/)).toBeVisible();
	await click('Reset menu bar');
	expect(saveMenuBarConfig).toHaveBeenLastCalledWith(null);
	expect(screen.getByRole('list', { name: 'Panel widgets' })).toBeVisible();
});

it('says when the panel is empty or full', async () => {
	loadMenuBarConfig.mockResolvedValue({ ...START, widgets: [] });
	const { unmount } = await open();
	expect(screen.getByText(/^Empty/)).toBeVisible();
	unmount();
	loadMenuBarConfig.mockResolvedValue({
		...START,
		widgets: Array(12).fill({ type: 'not-installed', height: 40, config: {} })
	});
	await open();
	expect(screen.getByPlaceholderText('At most 12 widgets')).toBeDisabled();
	fireEvent.click(panel().getAllByRole('button', { name: 'not-installed' })[0]);
	expect(screen.getByLabelText('Widget height')).toBeVisible();
});

it('reports a failed load or save, and recovers with the next save', async () => {
	saveMenuBarConfig.mockRejectedValueOnce(new Error('disk full'));
	const { unmount } = await open();
	await click('Reset menu bar');
	expect(screen.getByText(/disk full/)).toBeVisible();
	saveMenuBarConfig.mockRejectedValueOnce('still full');
	fireEvent.click(screen.getByRole('checkbox'));
	await settle();
	expect(screen.getByText(/still full/)).toBeVisible();
	fireEvent.click(screen.getByRole('checkbox'));
	await settle();
	expect(screen.queryByText(/full/)).toBeNull();
	unmount();

	loadMenuBarConfig.mockRejectedValue('no backend');
	render(<MenuBarSettings />);
	expect(screen.getByText('Loading the menu bar…')).toBeVisible();
	await settle();
	expect(screen.getByText(/no backend/)).toBeVisible();
});

it('ignores a load that finishes after it closed', async () => {
	render(<MenuBarSettings />).unmount();
	loadMenuBarConfig.mockRejectedValue('late');
	render(<MenuBarSettings />).unmount();
	await settle();
	expect(saveMenuBarConfig).not.toHaveBeenCalled();
});

it('works before any sensor has reported, with the sensors a source promises', async () => {
	registerSource({
		id: 'promises',
		start: async () => () => undefined,
		catalogEntries: () => [{ id: 'ha.sensor.desk', label: 'Desk' }]
	});
	render(<MenuBarSettings />);
	await settle();
	await pick('Add a reading', 'Desk');
	expect(saved().items[1].sensor).toBe('ha.sensor.desk');
	unregisterSource('promises');
	await pick('Add a widget', 'Clock');
	expect(saved().widgets).toHaveLength(3);
});

it.each([true, false])('makes room for core charts (sensors known: %s)', async (known) => {
	const rows = [{ id: 'cores', show: 'threads' }];
	loadMenuBarConfig.mockResolvedValue({
		...START,
		widgets: [{ type: 'readings', height: 20, config: { rows } }]
	});
	if (known) await open();
	else render(<MenuBarSettings />);
	await settle();
	fireEvent.click(panel().getByRole('button', { name: 'Readings' }));
	fireEvent.click(screen.getByLabelText('Smooth charts'));
	await settle();
	expect(saved().widgets[0].height).not.toBe(20);
	expect(saved().widgets[0].config).toEqual({ rows, smooth: true });
});

it('offers Claude usage only once Settings allows it', async () => {
	const offered = async (allowed: boolean) => {
		getAppPrefs.mockResolvedValue({ claude_keychain: allowed });
		await open();
		fireEvent.click(screen.getByRole('combobox', { name: 'Add a reading' }));
		expect(screen.getByText('Codex week', { selector: '.np-select-opt-label' })).toBeVisible();
		const claude = screen.queryByText('Claude week', { selector: '.np-select-opt-label' });
		return claude !== null;
	};
	expect(await offered(false)).toBe(false);
	cleanup();
	expect(await offered(true)).toBe(true);
});
