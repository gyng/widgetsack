import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

import StreamDeckSettings from './StreamDeckSettings';

let fails: string | null;
const calls = () => invoke.mock.calls.filter(([command]) => command !== 'get_app_prefs');
beforeEach(() => {
	fails = null;
	invoke.mockReset().mockImplementation(async (command: string, args?: { on: boolean }) => {
		if (command === fails) throw 'Install the Stream Deck app first';
		if (command === 'get_app_prefs') return { stream_deck: false };
		return args?.on;
	});
});
const connect = () => screen.findByRole('checkbox', { name: /Let the plugin connect/ });
const install = () => fireEvent.click(screen.getByRole('button', { name: 'Install the plugin' }));

it('installs the plugin and lets it connect', async () => {
	render(<StreamDeckSettings />);
	expect(await connect()).not.toBeChecked();
	install();
	expect(await screen.findByRole('status')).toHaveTextContent('Confirm in the Stream Deck app');
	await vi.waitFor(async () => expect(await connect()).toBeChecked());
	expect(calls()).toEqual([['install_stream_deck_plugin'], ['set_stream_deck', { on: true }]]);
	fireEvent.click(await connect());
	await vi.waitFor(async () => expect(await connect()).not.toBeChecked());
	expect(calls().at(-1)).toEqual(['set_stream_deck', { on: false }]);
});

it('says why it could not be installed, and does not connect', async () => {
	fails = 'install_stream_deck_plugin';
	render(<StreamDeckSettings />);
	install();
	expect(await screen.findByText(/Install the Stream Deck app first/)).toBeVisible();
	expect(screen.queryByRole('status')).toBeNull();
	expect(calls()).toEqual([['install_stream_deck_plugin']]);
});

it('does not touch settings that arrive after it is closed', async () => {
	const { unmount } = render(<StreamDeckSettings />);
	unmount();
	await Promise.resolve();
	expect(calls()).toEqual([]);
});
