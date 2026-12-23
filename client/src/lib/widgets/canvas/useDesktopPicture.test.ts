import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { desktopPicture, onDesktopPictureChanged } from '../../bridge/desktopPicture';
import { useDesktopPicture } from './useDesktopPicture';

vi.mock('../../bridge/desktopPicture', () => ({
	desktopPicture: vi.fn(),
	onDesktopPictureChanged: vi.fn()
}));
const read = vi.mocked(desktopPicture);
const off = vi.fn();
let changed: () => void;

beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(onDesktopPictureChanged).mockImplementation((cb) => {
		changed = cb;
		return off;
	});
});

it('reads nothing until it is needed', () => {
	const { result } = renderHook(() => useDesktopPicture(false));
	expect(result.current).toBeUndefined();
	expect(read).not.toHaveBeenCalled();
});

it('follows changes, and a slow old answer does not replace a new one', async () => {
	let slow!: (url: string) => void;
	read.mockReturnValueOnce(new Promise((resolve) => (slow = resolve)));
	read.mockResolvedValueOnce('new');
	const { result, unmount } = renderHook(() => useDesktopPicture(true));
	await act(async () => changed());
	expect(result.current).toBe('new');
	await act(async () => slow('old'));
	expect(result.current).toBe('new');
	unmount();
	expect(off).toHaveBeenCalledOnce();
});

it('forgets the picture when nothing needs it any more', async () => {
	read.mockResolvedValueOnce('one');
	const { result, rerender } = renderHook(({ on }) => useDesktopPicture(on), {
		initialProps: { on: true }
	});
	await act(async () => undefined);
	expect(result.current).toBe('one');
	rerender({ on: false });
	expect(result.current).toBeUndefined();
});

it('has no picture when reading fails', async () => {
	read.mockRejectedValueOnce(new Error('denied'));
	const { result } = renderHook(() => useDesktopPicture(true));
	await act(async () => undefined);
	expect(result.current).toBeNull();
});
