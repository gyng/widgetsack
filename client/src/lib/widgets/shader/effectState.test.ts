import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
	beginTrial,
	blockEffect,
	blockUnfinishedTrial,
	effectBlocked,
	effectProblem,
	endTrial,
	failEffect,
	reportTrouble,
	retryEffect,
	useEffectProblem
} from './effectState';

afterEach(() => vi.useRealTimers());

const stored = () => localStorage.getItem('widgetsack.effects.off') ?? '';

it('keeps a blocked effect off until it is retried, in storage too', () => {
	const { result } = renderHook(() => useEffectProblem('a'));
	expect(result.current).toBeUndefined();
	act(() => blockEffect('a', 'slow'));
	expect(result.current).toBe('slow');
	expect(stored()).toContain('slow');
	act(() => retryEffect('a'));
	expect(result.current).toBeUndefined();
});

it('does not store a compile error', () => {
	failEffect('b', 'line 1');
	expect(effectProblem('b')).toBe('line 1');
	expect(stored()).not.toContain('line 1');
});

it('blocks what was running when the app stopped, and only in that window', () => {
	beginTrial('studio', 'c');
	endTrial('studio');
	blockUnfinishedTrial('studio');
	expect(effectProblem('c')).toBeUndefined();
	beginTrial('studio', 'c');
	blockUnfinishedTrial('main');
	expect(effectProblem('c')).toBeUndefined();
	blockUnfinishedTrial('studio');
	expect(effectProblem('c')).toContain('stopped');
});

it('rests a slow effect and brings it back, without storing anything', () => {
	vi.useFakeTimers();
	reportTrouble('d', 'slow', 'Slow.');
	reportTrouble('d', 'slow', 'Slow.'); // the preview beside the stage
	expect(effectProblem('d')).toBe('Slow. It tries again by itself.');
	expect(effectBlocked('d')).toBeUndefined();
	expect(stored()).not.toContain('"d"');
	vi.advanceTimersByTime(5 * 60_000);
	expect(effectProblem('d')).toBeUndefined();
	reportTrouble('d', 'slow', 'Slow.');
	vi.advanceTimersByTime(6 * 60_000);
	expect(effectProblem('d')).toBeDefined(); // longer the second time
	retryEffect('d');
	expect(effectProblem('d')).toBeUndefined();
});

it('tries again when the user comes back', () => {
	vi.useFakeTimers();
	const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
	const show = () => document.dispatchEvent(new Event('visibilitychange'));
	reportTrouble('e', 'slow', 'Slow.');
	hidden.mockReturnValueOnce(true);
	show();
	show();
	expect(effectProblem('e')).toBeDefined(); // only just stopped
	vi.advanceTimersByTime(30_000);
	expect(effectProblem('e')).toBeUndefined();
	retryEffect('e');
	reportTrouble('e', 'slow', 'Slow.');
	vi.advanceTimersByTime(31_000);
	show();
	expect(effectProblem('e')).toBeUndefined();
	hidden.mockRestore();
});

it('keeps one off that loses the graphics card three times in a row', () => {
	vi.useFakeTimers();
	for (const [id, store] of [
		['f', true],
		['g', false]
	] as const) {
		reportTrouble(id, 'lost', 'Lost.', store);
		vi.advanceTimersByTime(2000);
		expect(effectProblem(id)).toBeUndefined();
		reportTrouble(id, 'lost', 'Lost.', store);
		expect(effectBlocked(id)).toBeUndefined();
		vi.advanceTimersByTime(5 * 60_000);
		expect(effectProblem(id)).toBeUndefined();
		reportTrouble(id, 'lost', 'Lost.', store);
		expect(effectBlocked(id)).toContain('three times');
		expect(stored().includes(`"${id}"`)).toBe(store);
	}
});
