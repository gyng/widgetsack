import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { isOpen, rememberOpen } from './remembered';

const KEY = 'widgetsack.studio.sections';
beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

it('remembers each section and falls back for one never touched', () => {
	expect(isOpen('Code')).toBe(false);
	expect(isOpen('Position', true)).toBe(true);
	rememberOpen('Position', false);
	rememberOpen('Code', true);
	expect(isOpen('Position', true)).toBe(false);
	expect(isOpen('Code')).toBe(true);
});

it.each(['3', 'null', '{"Code":"yes"}'])('ignores saved data of the wrong shape: %s', (saved) => {
	localStorage.setItem(KEY, saved);
	expect(isOpen('Code')).toBe(false);
});

it('keeps the choice for this session when storage is unavailable', () => {
	const blocked = () => {
		throw new Error('blocked');
	};
	vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
	rememberOpen('Code', true);
	expect(isOpen('Code')).toBe(true);
});
