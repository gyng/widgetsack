import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useShowWallpaper } from './useShowWallpaper';

afterEach(() => localStorage.clear());

it('is off at first, and remembered', () => {
	const first = renderHook(() => useShowWallpaper());
	expect(first.result.current[0]).toBe(false);
	act(() => first.result.current[1]());
	expect(first.result.current[0]).toBe(true);
	const next = renderHook(() => useShowWallpaper());
	expect(next.result.current[0]).toBe(true);
	act(() => next.result.current[1]());
	expect(next.result.current[0]).toBe(false);
	expect(renderHook(() => useShowWallpaper()).result.current[0]).toBe(false);
});
