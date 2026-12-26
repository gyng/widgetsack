import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

import BrightnessHost from './BrightnessHost';

let level: number | Error;
/** Set to hold changes back until each is let go. */
let held: (() => void)[] | null;
const changes = () =>
	invoke.mock.calls
		.filter(([command]) => command === 'set_monitor_brightness')
		.map(([, { target, percent }]) => [target, percent]);
const reads = () => invoke.mock.calls.filter(([command]) => command === 'monitor_brightness');

beforeEach(() => {
	vi.useFakeTimers();
	level = 40;
	held = null;
	invoke.mockReset().mockImplementation((command: string) => {
		if (command === 'monitor_brightness')
			return level instanceof Error ? Promise.reject(level) : Promise.resolve(level);
		const waiting = held;
		return waiting ? new Promise<void>((done) => waiting.push(done)) : Promise.resolve();
	});
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const show = async (props: Parameters<typeof BrightnessHost>[0] = {}) => {
	const shown = render(<BrightnessHost {...props} />);
	await later(0);
	return shown;
};
const value = () => document.querySelector('[data-part="value"]')?.textContent;
const slide = (to: number) =>
	fireEvent.change(document.querySelector('input')!, { target: { value: String(to) } });

describe('BrightnessHost', () => {
	it('shows what the monitor says, and looks again now and then', async () => {
		await show({ monitor: ' LEFT ', label: 'Left', color: 'red' });
		expect(reads()).toEqual([['monitor_brightness', { target: 'LEFT' }]]);
		expect(value()).toBe('40%');
		expect(document.querySelector('input')).toHaveAccessibleName('Brightness of Left');
		level = 55;
		await later(60_000);
		expect(value()).toBe('55%');
		level = 60;
		await act(async () => void window.dispatchEvent(new Event('focus')));
		expect(value()).toBe('60%');
	});

	it('leaves the monitor alone while its window is hidden', async () => {
		vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
		await show();
		await later(120_000);
		expect(reads()).toEqual([]);
	});

	it('says so when a monitor has no brightness to change', async () => {
		level = new Error('no DDC/CI');
		await show();
		expect(document.body).toHaveTextContent('Not available on this monitor');
		expect(document.querySelector('input')).toBeNull();
	});

	it('sends one change at a time and skips to the latest', async () => {
		await show();
		held = [];
		for (const to of [50, 60, 70]) slide(to);
		expect(value()).toBe('70%');
		expect(changes()).toEqual([['', 50]]);
		held[0]();
		await later(0);
		expect(changes()).toEqual([
			['', 50],
			['', 70]
		]);
		held[1]();
		await later(0);
		// The monitor still says the old value just after.
		await act(async () => void window.dispatchEvent(new Event('focus')));
		expect(value()).toBe('70%');
	});

	it('gives a waiting change to the monitor it was made for', async () => {
		const { rerender } = await show({ monitor: 'LEFT' });
		held = [];
		slide(50);
		slide(60);
		rerender(<BrightnessHost monitor="RIGHT" />);
		held[0]();
		await later(0);
		expect(changes()).toEqual([
			['LEFT', 50],
			['LEFT', 60]
		]);
	});

	it('goes on after a change that failed', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		await show();
		invoke.mockRejectedValueOnce('unplugged');
		slide(50);
		await later(0);
		expect(warn).toHaveBeenCalledOnce();
		slide(60);
		await later(0);
		expect(changes().at(-1)).toEqual(['', 60]);
	});

	it('shows a sample in a preview without asking a monitor', async () => {
		await show({ previewMode: true });
		expect(value()).toBe('70%');
		expect(reads()).toEqual([]);
	});
});
