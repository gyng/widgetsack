import { renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useThemeValues } from './useThemeValues';

const KEYS = ['--np-accent', '--np-gap'];
const root = document.documentElement.style;

afterEach(() => KEYS.forEach((key) => root.removeProperty(key)));

it('follows the theme, and is empty for what it leaves unset', () => {
	const { result, rerender } = renderHook(() => useThemeValues(KEYS));
	expect(result.current['--np-accent'] ?? '').toBe('');
	root.setProperty('--np-accent', 'teal');
	rerender();
	expect(result.current).toEqual({ '--np-accent': 'teal', '--np-gap': '' });
});
