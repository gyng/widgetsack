import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ASLEEP, type AwakeStatus } from '../core/awake';
import { trayRegistry } from '../tray/useTrayItem';

const bridge = vi.hoisted(() => ({
	keepAwakeStatus: vi.fn(),
	setKeepAwake: vi.fn(),
	onAwakeChanged: vi.fn()
}));
vi.mock('../bridge/awake', () => bridge);

import KeepAwakeHost from './KeepAwakeHost';

const ON: AwakeStatus = { active: true, screen: true, until_ms: null };
let announce: (status: AwakeStatus) => void;
const unlisten = vi.fn();
const settle = () => act(async () => undefined);
const toggle = () => screen.getByRole('switch');
const listed = () => {
	let items: unknown;
	trayRegistry.connect((now) => (items = now))();
	return items;
};

beforeEach(() => {
	vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	bridge.keepAwakeStatus.mockResolvedValue(ASLEEP);
	bridge.setKeepAwake.mockImplementation(async (on: boolean) => (on ? ON : ASLEEP));
	bridge.onAwakeChanged.mockImplementation(async (run) => {
		announce = run;
		return unlisten;
	});
});
afterEach(() => {
	cleanup();
	vi.resetAllMocks();
	vi.restoreAllMocks();
});

describe('KeepAwakeHost', () => {
	it('shows the present state, turns on with its settings, and off again', async () => {
		render(<KeepAwakeHost label="Coffee" minutes={30} screen={false} />);
		await settle();
		expect(toggle()).toHaveAccessibleName('Coffee: Off');
		fireEvent.click(toggle());
		await settle();
		expect(bridge.setKeepAwake).toHaveBeenLastCalledWith(true, 30, false);
		expect(toggle()).toBeChecked();
		fireEvent.click(toggle());
		await settle();
		expect(bridge.setKeepAwake).toHaveBeenLastCalledWith(false, 30, false);
		expect(toggle()).not.toBeChecked();
	});

	it('follows changes made elsewhere, and stops listening with the widget', async () => {
		const { unmount } = render(<KeepAwakeHost />);
		await settle();
		act(() => announce(ON));
		expect(toggle()).toHaveAccessibleName('Keep awake: On');
		unmount();
		expect(unlisten).toHaveBeenCalled();
	});

	it('survives a failing cleanup', async () => {
		unlisten.mockImplementation(() => {
			throw new Error('gone');
		});
		const { unmount } = render(<KeepAwakeHost />);
		await settle();
		expect(unmount).not.toThrow();
		expect(console.warn).toHaveBeenCalledWith('keep awake cleanup failed', expect.any(Error));
	});

	it('keeps a change that arrives before the first status', async () => {
		let answer: (status: AwakeStatus) => void = () => undefined;
		bridge.keepAwakeStatus.mockReturnValue(new Promise((resolve) => (answer = resolve)));
		render(<KeepAwakeHost />);
		await settle();
		act(() => announce(ON));
		await act(async () => answer(ASLEEP));
		expect(toggle()).toBeChecked();
	});

	it('has the same switch in the tray menu, unless turned off or a preview', async () => {
		const { rerender } = render(<KeepAwakeHost />);
		await settle();
		expect(listed()).toEqual([{ id: 'app:keepawake', label: 'Keep awake', checked: false }]);
		await act(async () => trayRegistry.select('app:keepawake'));
		expect(listed()).toEqual([{ id: 'app:keepawake', label: 'Keep awake', checked: true }]);
		rerender(<KeepAwakeHost tray={false} />);
		expect(listed()).toEqual([]);
		rerender(<KeepAwakeHost trayIcon />);
		const item = { id: 'app:keepawake', label: 'Keep awake', checked: true };
		expect(listed()).toEqual([item, { ...item, icon: '' }]);
		rerender(<KeepAwakeHost previewMode trayIcon />);
		expect(listed()).toEqual([]);
	});

	it('says when the system refuses, and clears that once it works', async () => {
		bridge.keepAwakeStatus.mockRejectedValue(new Error('no backend'));
		bridge.setKeepAwake.mockRejectedValueOnce(new Error('refused'));
		render(<KeepAwakeHost />);
		await settle();
		fireEvent.click(toggle());
		await settle();
		expect(toggle()).toHaveAccessibleName('Keep awake: Not available');
		fireEvent.click(toggle());
		await settle();
		expect(toggle()).toHaveAccessibleName('Keep awake: On');
	});
});
