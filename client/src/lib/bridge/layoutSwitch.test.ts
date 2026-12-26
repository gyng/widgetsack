import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { emptyMonitorLayout } from '../core/layoutTree';
import { packLayout } from '../core/savedLayout';
import {
	layoutRules,
	onLayoutSwitched,
	setLayoutRules,
	shownLayout,
	shownLayouts
} from './layoutSwitch';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }));

const with_ = (gap: number) => {
	const monitor = emptyMonitorLayout();
	return { ...monitor, root: { ...monitor.root, gap } };
};
let backend: Record<string, unknown>;

beforeEach(() => {
	backend = {
		shown_layouts: { default: 'Night', side: 'Gone' }
	};
	vi.mocked(invoke).mockImplementation(async (command, args) => {
		if (command === 'read_layout')
			return (args as { name: string }).name === 'Night'
				? JSON.stringify(packLayout(with_(9), 'Night'))
				: null;
		if (backend[command] instanceof Error) throw backend[command];
		return backend[command];
	});
});

describe('layouts that show in place of a monitor’s own', () => {
	it('are read by monitor; one that is gone leaves the monitor its own', async () => {
		expect(await shownLayout('default')).toMatchObject({ root: { gap: 9 } });
		expect(await shownLayout('side')).toBeNull();
		expect(await shownLayout('tv')).toBeNull();
		expect(Object.keys(await shownLayouts())).toEqual(['default']);
	});

	it('are none when the backend cannot say', async () => {
		backend.shown_layouts = new Error('gone');
		expect(await shownLayouts()).toEqual({});
	});

	it('are followed, and their rules are kept', async () => {
		const run = vi.fn();
		await onLayoutSwitched(run);
		expect(listen).toHaveBeenCalledWith('layout_switched', expect.any(Function));
		vi.mocked(listen).mock.calls[0][1]({ payload: { default: 'Night' } } as never);
		expect(run).toHaveBeenCalledWith({ default: 'Night' });
		backend.layout_rules = [];
		backend.set_layout_rules = ['Ctrl+Alt+1'];
		expect(await layoutRules()).toEqual([]);
		expect(await setLayoutRules([])).toEqual(['Ctrl+Alt+1']);
	});
});
