import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const menuBarImageFrom = vi.hoisted(() => vi.fn());
vi.mock('../widgets/menuBarImage', () => ({ menuBarImageFrom }));
import { useTrayPicture } from './useTrayPicture';

it('draws the picture it has now, and never an earlier one', async () => {
	const drawn: Record<string, (value: { image: string }) => void> = {};
	menuBarImageFrom.mockImplementation((source) => new Promise((done) => (drawn[source] = done)));
	const view = renderHook(({ source }) => useTrayPicture(source), {
		initialProps: { source: '<svg>a</svg>' }
	});
	expect(view.result.current).toBe('');
	view.rerender({ source: '<svg>b</svg>' });
	await act(async () => drawn['<svg>b</svg>']({ image: 'B' }));
	await act(async () => drawn['<svg>a</svg>']({ image: 'A' }));
	expect(view.result.current).toBe('B');
	view.rerender({ source: '' });
	expect(view.result.current).toBe('');
});

it('falls back when the picture cannot be read', async () => {
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	menuBarImageFrom.mockRejectedValue(new Error('not a picture'));
	const view = renderHook(() => useTrayPicture('<svg'));
	await act(async () => undefined);
	expect(view.result.current).toBe('');
	expect(warn).toHaveBeenCalledOnce();
	warn.mockRestore();
});
