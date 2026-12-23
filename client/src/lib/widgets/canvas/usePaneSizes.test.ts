import { beforeEach, describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { clampPane, applyDelta, PANE_DEFAULTS, usePaneSizes, type Edge } from './usePaneSizes';

const KEY = 'widgetsack.studio.columns';

describe('clampPane', () => {
	it('clamps each edge to its limits and rounds', () => {
		expect(clampPane('left', 10)).toBe(220); // below min
		expect(clampPane('left', 9999)).toBe(520); // above max
		expect(clampPane('left', 300.4)).toBe(300); // rounds
		expect(clampPane('right', 300)).toBe(300); // within range
	});
});

describe('applyDelta', () => {
	it('widens the left rail as its divider moves right (+dx)', () => {
		expect(applyDelta(PANE_DEFAULTS, 'left', 250, 40).railL).toBe(290);
		expect(applyDelta(PANE_DEFAULTS, 'left', 250, -40).railL).toBe(220);
	});

	it('widens the RIGHT rail as its divider moves LEFT (-dx grows it)', () => {
		expect(applyDelta(PANE_DEFAULTS, 'right', 264, -50).railR).toBe(314);
		expect(applyDelta(PANE_DEFAULTS, 'right', 264, 50).railR).toBe(280);
	});

	it('only touches the dragged edge', () => {
		const out = applyDelta(PANE_DEFAULTS, 'left', 250, 40);
		expect(out.railR).toBe(PANE_DEFAULTS.railR);
	});

	it('respects the clamp at the extremes', () => {
		expect(applyDelta(PANE_DEFAULTS, 'left', 500, 999).railL).toBe(520);
	});
});

describe('usePaneSizes', () => {
	beforeEach(() => localStorage.clear());

	// A React-pointer-event-shaped object for startResize.
	const reactDown = (clientX: number): ReactPointerEvent => {
		const e = { clientX, preventDefault: () => undefined };
		return e as unknown as ReactPointerEvent;
	};

	it('overlay role uses defaults and emits no inline vars', () => {
		const { result } = renderHook(() => usePaneSizes(false));
		expect(result.current.vars).toEqual({});
	});

	it('studio role seeds from defaults and exposes inline CSS vars', () => {
		const { result } = renderHook(() => usePaneSizes(true));
		expect(result.current.vars).toEqual({
			'--rail-l': '264px',
			'--rail-r': 'min(336px, max(280px, calc(100vw - var(--rail-l) - 400px)))'
		});
	});

	it('studio role loads + clamps persisted sizes (ignoring bad fields)', () => {
		localStorage.setItem(
			KEY,
			JSON.stringify({ railL: 9999, railR: 'nope' }) // railL over max, railR wrong type
		);
		const { result } = renderHook(() => usePaneSizes(true));
		expect(result.current.vars).toEqual({
			'--rail-l': '520px', // clamped to max
			'--rail-r': 'min(336px, max(280px, calc(100vw - var(--rail-l) - 400px)))' // non-number → default
		});
	});

	it('studio role loads all-valid persisted numbers verbatim (within range)', () => {
		localStorage.setItem(KEY, JSON.stringify({ railL: 300, railR: 320 }));
		const { result } = renderHook(() => usePaneSizes(true));
		expect(result.current.vars).toEqual({
			'--rail-l': '300px',
			'--rail-r': 'min(320px, max(280px, calc(100vw - var(--rail-l) - 400px)))'
		});
	});

	it('studio role falls back per-field when a number is missing/wrong type', () => {
		localStorage.setItem(KEY, JSON.stringify({ railR: 300 })); // railL absent → default
		const { result } = renderHook(() => usePaneSizes(true));
		expect(result.current.vars).toEqual({
			'--rail-l': '264px',
			'--rail-r': 'min(300px, max(280px, calc(100vw - var(--rail-l) - 400px)))'
		});
	});

	it('a divider drag updates the matching var and persists on pointerup', () => {
		const { result } = renderHook(() => usePaneSizes(true));

		act(() => result.current.startResize('left', reactDown(100)));
		act(() => {
			window.dispatchEvent(new MouseEvent('pointermove', { clientX: 140 }));
		});
		// 264 (start) + 40 (dx) = 304.
		expect(result.current.vars['--rail-l' as keyof typeof result.current.vars]).toBe('304px');

		act(() => {
			window.dispatchEvent(new MouseEvent('pointerup'));
		});
		// Persisted on release.
		expect(JSON.parse(localStorage.getItem(KEY)!).railL).toBe(304);

		// Listeners removed: a further move after pointerup does nothing.
		act(() => {
			window.dispatchEvent(new MouseEvent('pointermove', { clientX: 999 }));
		});
		expect(result.current.vars['--rail-l' as keyof typeof result.current.vars]).toBe('304px');
	});

	it('the right rail grows as its divider moves left (-dx)', () => {
		const { result } = renderHook(() => usePaneSizes(true));
		act(() => result.current.startResize('right', reactDown(200)));
		act(() => {
			window.dispatchEvent(new MouseEvent('pointermove', { clientX: 150 })); // dx -50
		});
		// Right grows by -dx: 336 + 50 = 386.
		expect(result.current.vars['--rail-r' as keyof typeof result.current.vars]).toBe(
			'min(386px, max(280px, calc(100vw - var(--rail-l) - 400px)))'
		);
	});

	it('both edges resolve a start value', () => {
		const { result } = renderHook(() => usePaneSizes(true));
		// Sanity: starting a resize on each edge does not throw and persists on release.
		for (const edge of ['left', 'right'] as Edge[]) {
			act(() => result.current.startResize(edge, reactDown(0)));
			act(() => {
				window.dispatchEvent(new MouseEvent('pointerup'));
			});
		}
		expect(localStorage.getItem(KEY)).toBeTruthy();
	});
});
