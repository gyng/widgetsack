import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { SharedValues } from '../core/sharedSensors';

const { label, invoke } = vi.hoisted(() => ({ label: { now: 'main' }, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('../bridge/studioWindow', () => ({ currentWindowLabel: () => label.now }));
import { useSharedSensor } from './useSharedSensor';

const sent = () => invoke.mock.calls.map(([, { values }]) => values);
const owners = () => new Set(invoke.mock.calls.map(([, { owner }]) => owner));
const start = (name: string, values: SharedValues | null) =>
	renderHook((props) => useSharedSensor(props.name, props.values), {
		initialProps: { name, values }
	});
beforeEach(() => {
	label.now = 'main';
	invoke.mockReset().mockResolvedValue(undefined);
});

it('shares each new value once, keeps the last during a check, and goes with its widget', () => {
	const view = start('CI', null);
	expect(sent()).toEqual([]);
	view.rerender({ name: 'CI', values: { '': 'up', ms: 5 } });
	view.rerender({ name: 'CI', values: { '': 'up', ms: 5 } });
	view.rerender({ name: 'CI', values: null });
	view.rerender({ name: 'CI', values: { '': 'up', ms: 6 } });
	expect(sent()).toEqual([
		{ 'widget.ci': 'up', 'widget.ci.ms': 5 },
		{ 'widget.ci': 'up', 'widget.ci.ms': 6 }
	]);
	view.rerender({ name: 'Build', values: { '': 'up' } });
	expect(sent().slice(2)).toEqual([{}, { 'widget.build': 'up' }]);
	view.unmount();
	expect(sent().at(-1)).toEqual({});
	expect(owners().size).toBe(1);
	start('CI', { '': 1 });
	expect(owners().size).toBe(2);
});

it('shares nothing from Studio, or without a name', () => {
	start('', { '': 1 }).unmount();
	label.now = 'studio';
	start('CI', { '': 1 }).unmount();
	expect(invoke).not.toHaveBeenCalled();
});

it('goes on when a value is refused', async () => {
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	invoke.mockRejectedValueOnce('too long');
	start('CI', { '': 1 });
	await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce());
	warn.mockRestore();
});
