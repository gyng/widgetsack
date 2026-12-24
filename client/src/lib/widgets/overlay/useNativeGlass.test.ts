import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import type { GlassPane } from '../../core/glass';
import { glassItems } from '../shader/glassItems';
import { useNativeGlass } from './useNativeGlass';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('../shader/glassItems', () => ({ glassItems: vi.fn() }));
const item = (x: number) => ({
	box: { x, y: 100, w: 100, h: 100 },
	style: 'clear' as const,
	dark: true
});
const onMissing = vi.fn();
let world: HTMLElement;

beforeEach(() => {
	vi.useFakeTimers();
	vi.mocked(invoke).mockReset().mockResolvedValue(true);
	vi.mocked(glassItems)
		.mockReset()
		.mockReturnValue([item(100)]);
	onMissing.mockReset();
	world = document.createElement('div');
	document.body.append(world);
});
afterEach(() => {
	vi.useRealTimers();
	world.remove();
});

const run = (on: boolean, editMode = false) =>
	renderHook((props) => useNativeGlass({ ...props, worldRef: { current: world }, onMissing }), {
		initialProps: { on, editMode }
	});
const sent = () =>
	vi.mocked(invoke).mock.calls.map(([command, args]) => {
		expect(command).toBe('set_glass');
		return (args as { panes: GlassPane[] }).panes;
	});
const sentX = () => sent().map((panes) => panes[0]?.x);

it('sends the panes, again only when they changed, and takes them away', async () => {
	const { rerender } = run(true);
	expect(sentX()).toEqual([84]);
	await act(async () => {
		world.className = 'same';
		await vi.advanceTimersByTimeAsync(200);
	});
	expect(sentX()).toEqual([84]);
	vi.mocked(glassItems).mockReturnValue([item(200)]);
	await act(async () => {
		window.dispatchEvent(new Event('resize'));
		await vi.advanceTimersByTimeAsync(200);
	});
	expect(sentX()).toEqual([84, 184]);
	rerender({ on: false, editMode: false });
	expect(sent().at(-1)).toEqual([]);
	expect(onMissing).not.toHaveBeenCalled();
});

it('asks for nothing while no widget wants glass', () => {
	run(false);
	expect(invoke).not.toHaveBeenCalled();
});

it('follows a drag frame by frame, and stops with it', async () => {
	const { unmount } = run(true, true);
	vi.mocked(glassItems).mockReturnValue([item(130)]);
	await act(() => vi.advanceTimersByTimeAsync(40));
	expect(sentX()).toEqual([84, 114]);
	unmount();
	const calls = vi.mocked(glassItems).mock.calls.length;
	await vi.advanceTimersByTimeAsync(100);
	expect(vi.mocked(glassItems).mock.calls.length).toBe(calls);
});

it('says when the system has no glass, and reports a failure', async () => {
	vi.mocked(invoke).mockResolvedValue(false);
	run(true);
	await act(() => vi.advanceTimersByTimeAsync(0));
	expect(onMissing).toHaveBeenCalledOnce();
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
	vi.mocked(invoke).mockRejectedValue('no');
	run(true);
	await act(() => vi.advanceTimersByTimeAsync(0));
	expect(warn).toHaveBeenCalledWith('set_glass failed', 'no');
	warn.mockRestore();
});
