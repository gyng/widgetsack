import { describe, expect, it } from 'vitest';
import {
	EDIT_HOTKEY_OFF,
	defaultEditHotkey,
	editExitKeys,
	editHotkeyLabel,
	editHotkeyOptions,
	editHotkeyPresets
} from './editHotkey';

describe('editHotkey presets', () => {
	it.each([
		[false, 'Ctrl+Alt+E'],
		[true, 'Ctrl+Alt+W']
	])('has a default, offers Off, and never offers the rescue chord (mac: %s)', (mac, chord) => {
		const EDIT_HOTKEY_PRESETS = editHotkeyPresets(mac);
		expect(defaultEditHotkey(mac)).toBe(chord);
		expect(EDIT_HOTKEY_PRESETS[0]).toMatchObject({ value: chord, hint: 'default' });
		expect(EDIT_HOTKEY_PRESETS.map((p) => p.value)).toContain(EDIT_HOTKEY_OFF);
		const normalized = EDIT_HOTKEY_PRESETS.map((p) => p.value.split('+').sort().join('+'));
		expect(normalized).not.toContain(['Alt', 'Ctrl', 'E', 'Shift'].join('+'));
	});

	it('keeps a custom (hand-edited) value selectable alongside the presets', () => {
		expect(editHotkeyOptions('Win+Alt+E')).toEqual(editHotkeyPresets(false));
		expect(editHotkeyOptions('Ctrl+Alt+K')).toEqual([
			...editHotkeyPresets(false),
			{ value: 'Ctrl+Alt+K', label: 'Ctrl+Alt+K', hint: 'custom' }
		]);
	});
});

describe('editExitKeys', () => {
	it.each([
		['unknown status → the default chord', null, 'Ctrl+Alt+E'],
		['registered chord', { hotkey: 'Win+Alt+E', active: true, error: null }, 'Win+Alt+E'],
		['turned off → the in-window Ctrl+E', { hotkey: 'Off', active: false, error: null }, 'Ctrl+E'],
		[
			'registration failed → the in-window Ctrl+E',
			{ hotkey: 'Ctrl+Alt+E', active: false, error: 'taken' },
			'Ctrl+E'
		]
	] as const)('%s', (_name, status, keys) => {
		expect(editExitKeys(status)).toBe(keys);
	});
});

describe('editHotkeyLabel', () => {
	it.each([
		['registered chord', { hotkey: 'Win+Alt+E', active: true, error: null }, 'Win+Alt+E'],
		['turned off', { hotkey: 'Off', active: false, error: null }, 'Off'],
		[
			'registration failed',
			{ hotkey: 'Ctrl+Alt+E', active: false, error: 'taken' },
			'Ctrl+Alt+E (not registered)'
		]
	] as const)('%s', (_name, status, label) => {
		expect(editHotkeyLabel(status)).toBe(label);
	});
});
