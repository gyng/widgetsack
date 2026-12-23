import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import {
	beginTrial,
	blockEffect,
	blockUnfinishedTrial,
	effectProblem,
	endTrial,
	failEffect,
	retryEffect,
	useEffectProblem
} from './effectState';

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
