import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const invoke = vi.fn();
const stop = vi.fn();
const listen = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: (...a: unknown[]) => listen(...a) }));

import { onSetup, openSetup } from './setup';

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

it('asks for what is to be set up', async () => {
	invoke.mockResolvedValueOnce(undefined).mockRejectedValueOnce('no');
	openSetup({ plugin: 'rss' });
	expect(invoke).toHaveBeenCalledWith('open_setup', { target: '{"plugin":"rss"}' });
	openSetup({ plugin: 'rss' });
	await settle();
	expect(warn).toHaveBeenCalledOnce();
});

it('shows what was asked for before Studio listened, and after', async () => {
	invoke
		.mockResolvedValueOnce('{"monitor":"a","widget":"b"}')
		.mockResolvedValueOnce('{"plugin":"rss"}')
		.mockResolvedValueOnce(null)
		.mockRejectedValueOnce('no');
	const show = vi.fn();
	const off = onSetup(show);
	await settle();
	expect(show.mock.calls).toEqual([[{ monitor: 'a', widget: 'b' }]]);
	const asked = listen.mock.calls[0]![1] as () => void;
	asked();
	await settle();
	asked();
	await settle();
	expect(show.mock.calls).toEqual([[{ monitor: 'a', widget: 'b' }], [{ plugin: 'rss' }]]);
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
	let answer: (target: string) => void = () => undefined;
	invoke.mockReturnValue(new Promise((done) => (answer = done)));
	const show = vi.fn();
	const off = onSetup(show);
	await settle();
	off();
	answer('{"plugin":"rss"}');
	await settle();
	expect(show).not.toHaveBeenCalled();
});

it('goes without it outside the app', async () => {
	listen.mockRejectedValue('no app');
	onSetup(vi.fn())();
	await settle();
	expect(warn).toHaveBeenCalledOnce();
});
