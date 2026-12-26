import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const invoke = vi.fn();
const stop = vi.fn();
const listen = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: (...a: unknown[]) => listen(...a) }));

import { onPluginSetup, openPluginSetup } from './pluginSetup';

const settle = () => new Promise((done) => setTimeout(done, 0));
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
	warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	listen.mockResolvedValue(stop);
});
afterEach(() => {
	vi.resetAllMocks();
	warn.mockRestore();
});

it('asks for the page of a plugin', async () => {
	invoke.mockResolvedValueOnce(undefined).mockRejectedValueOnce('no');
	openPluginSetup('rss');
	expect(invoke).toHaveBeenCalledWith('open_plugin_setup', { plugin: 'rss' });
	openPluginSetup('rss');
	await settle();
	expect(warn).toHaveBeenCalledOnce();
});

it('shows what was asked for before Studio listened, and after', async () => {
	invoke
		.mockResolvedValueOnce('weather')
		.mockResolvedValueOnce('rss')
		.mockResolvedValueOnce(null)
		.mockRejectedValueOnce('no');
	const show = vi.fn();
	const off = onPluginSetup(show);
	await settle();
	expect(show.mock.calls).toEqual([['weather']]);
	const asked = listen.mock.calls[0]![1] as () => void;
	asked();
	await settle();
	asked();
	await settle();
	expect(show.mock.calls).toEqual([['weather'], ['rss']]);
	asked();
	await settle();
	expect(warn).toHaveBeenCalledOnce();
	off();
	await settle();
	expect(stop).toHaveBeenCalledOnce();
	asked();
	expect(invoke).toHaveBeenCalledTimes(4);
});

it('drops an answer that comes after Studio let go', async () => {
	let answer: (plugin: string) => void = () => undefined;
	invoke.mockReturnValue(new Promise((done) => (answer = done)));
	const show = vi.fn();
	const off = onPluginSetup(show);
	await settle();
	off();
	answer('rss');
	await settle();
	expect(show).not.toHaveBeenCalled();
});

it('goes without it outside the app', async () => {
	listen.mockRejectedValue('no app');
	onPluginSetup(vi.fn())();
	await settle();
	expect(warn).toHaveBeenCalledOnce();
});
