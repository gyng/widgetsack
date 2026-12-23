import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { desktopPicture, onDesktopPictureChanged } from './desktopPicture';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }));

let fire: () => void = () => undefined;
const unlisten = vi.fn();
/** The `active` flags sent to the backend, in order. */
const watched = () =>
	vi
		.mocked(invoke)
		.mock.calls.filter(([command]) => command === 'watch_desktop_picture')
		.map(([, args]) => (args as { active: boolean }).active);
const settle = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
	vi.mocked(invoke).mockReset().mockResolvedValue(null);
	unlisten.mockReset();
	vi.mocked(listen)
		.mockReset()
		.mockImplementation(async (event, cb) => {
			fire = () => cb({ id: 1, event, payload: null as never });
			return unlisten;
		});
});

describe('desktopPicture', () => {
	it('returns the URL the backend made', async () => {
		vi.mocked(invoke).mockResolvedValue('desktoppicture://localhost/1');
		await expect(desktopPicture(960)).resolves.toBe('desktoppicture://localhost/1');
		expect(invoke).toHaveBeenCalledWith('desktop_picture', { maxWidth: 960 });
	});

	it('is null, never an error, when there is none', async () => {
		vi.mocked(invoke).mockResolvedValueOnce(undefined);
		await expect(desktopPicture(960)).resolves.toBeNull();
		vi.mocked(invoke).mockRejectedValueOnce(new Error('gone'));
		await expect(desktopPicture(960)).resolves.toBeNull();
	});
});

describe('onDesktopPictureChanged', () => {
	it('shares one subscription and releases it with the last callback', async () => {
		const [a, b] = [vi.fn(), vi.fn()];
		const [stopA, stopB] = [onDesktopPictureChanged(a), onDesktopPictureChanged(b)];
		await settle();
		expect(listen).toHaveBeenCalledExactlyOnceWith('desktop_picture_changed', expect.any(Function));
		fire();
		stopA();
		stopA(); // harmless twice
		fire();
		expect([a.mock.calls.length, b.mock.calls.length]).toEqual([1, 2]);
		await settle();
		expect(watched()).toEqual([true]);
		stopB();
		await settle();
		expect(unlisten).toHaveBeenCalledOnce();
		expect(watched()).toEqual([true, false]);
	});

	it('keeps the subscription through a quick off and on', async () => {
		const stop = onDesktopPictureChanged(vi.fn());
		await settle();
		stop();
		const again = onDesktopPictureChanged(vi.fn());
		await settle();
		expect(watched()).toEqual([true]);
		again();
		await settle();
		expect(watched()).toEqual([true, false]);
	});

	it('survives a failure, and tries again for the next callback', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		vi.mocked(listen).mockRejectedValueOnce(new Error('gone'));
		const first = onDesktopPictureChanged(vi.fn());
		await settle();
		expect(warn).toHaveBeenCalledOnce();
		expect(watched()).toEqual([]);
		const second = onDesktopPictureChanged(vi.fn());
		await settle();
		expect(watched()).toEqual([true]);
		first();
		second();
		await settle();
		expect(watched()).toEqual([true, false]);
		warn.mockRestore();
	});
});
