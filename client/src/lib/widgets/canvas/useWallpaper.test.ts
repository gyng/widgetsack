import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BackgroundSpec } from '../../core/layoutTree';

const wallpaperAssetUrl = vi.fn<(name: string) => Promise<string>>();
vi.mock('../../bridge/wallpapers', () => ({
	wallpaperAssetUrl: (name: string) => wallpaperAssetUrl(name)
}));

import { useWallpaper } from './useWallpaper';

beforeEach(() => {
	wallpaperAssetUrl.mockReset();
	wallpaperAssetUrl.mockImplementation(async (name) => `asset://localhost/${name}`);
});

describe('useWallpaper', () => {
	it('resolves an image/video src to an asset URL and caches it by name', async () => {
		const m: BackgroundSpec = { kind: 'image', src: 'wall.png' };
		const { result } = renderHook(() => useWallpaper(m));
		expect(result.current('wall.png')).toBe(''); // not resolved yet
		await waitFor(() => expect(result.current('wall.png')).toBe('asset://localhost/wall.png'));
		expect(wallpaperAssetUrl).toHaveBeenCalledTimes(1); // resolved once, then cached
	});

	it('does not cache a falsy resolved URL (asset lookup failed)', async () => {
		wallpaperAssetUrl.mockResolvedValue('');
		const m: BackgroundSpec = { kind: 'image', src: 'gone.png' };
		const { result } = renderHook(() => useWallpaper(m));
		await act(async () => {
			await Promise.resolve();
		});
		expect(wallpaperAssetUrl).toHaveBeenCalledWith('gone.png');
		expect(result.current('gone.png')).toBe(''); // no entry was written
	});

	it('drops an asset URL that resolves after unmount (cancelled)', async () => {
		let resolveUrl!: (url: string) => void;
		wallpaperAssetUrl.mockReturnValue(new Promise<string>((r) => (resolveUrl = r)));
		const m: BackgroundSpec = { kind: 'image', src: 'late.png' };
		const { unmount } = renderHook(() => useWallpaper(m));
		unmount(); // cleanup flips the cancel guard before the URL arrives
		await act(async () => {
			resolveUrl('asset://localhost/late.png');
		});
		expect(wallpaperAssetUrl).toHaveBeenCalledTimes(1); // resolved, but the state write was skipped
	});

	it('does not resolve a color background (src used verbatim)', () => {
		const { result } = renderHook(() => useWallpaper({ kind: 'color', src: '#123' }));
		expect(wallpaperAssetUrl).not.toHaveBeenCalled();
		expect(result.current('#123')).toBe('');
	});
});
