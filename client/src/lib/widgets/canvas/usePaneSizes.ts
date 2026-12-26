// Resizable Studio columns. Their widths live as CSS custom properties on the `.canvas` root (--list-l,
// --rail-r) and the stage fills what is left. This hook holds them in state, seeds from localStorage,
// exposes them as inline vars (overriding the CSS defaults), and drives a divider drag. Persisted per-machine (a UI pref, not part of the portable widgets.json). The drag math is
// pure (clampPane / applyDelta) and unit-tested in usePaneSizes.test.ts.
import {
	useCallback,
	useEffect,
	useRef,
	useState,
	type CSSProperties,
	type KeyboardEvent,
	type PointerEvent
} from 'react';

import { readJson, writeJson } from '../../../stores/persist';

export type Edge = 'left' | 'right';
export type PaneSizes = { railL: number; railR: number };

export const PANE_DEFAULTS: PaneSizes = { railL: 264, railR: 336 };
const LIMITS: Record<Edge, [number, number]> = {
	left: [220, 520],
	right: [280, 800]
};
const KEY = 'widgetsack.studio.columns';

/** Clamp a pane width to its edge's [min, max] (and round to a whole px). Pure. */
export function clampPane(edge: Edge, value: number): number {
	const [lo, hi] = LIMITS[edge];
	return Math.max(lo, Math.min(hi, Math.round(value)));
}

/** In a wide window both columns are on the left (studio.css), so both grow to the right. */
const bothLeft = () => window.matchMedia('(min-width: 1400px)').matches;

/** New sizes after dragging `edge` by `dx` px from `startVal`. On the right side the details grow
 * leftward, so their width increases as the divider moves left. Other widths are untouched. Pure. */
export function applyDelta(
	sizes: PaneSizes,
	edge: Edge,
	startVal: number,
	dx: number,
	onLeft = false
): PaneSizes {
	if (edge === 'left') return { ...sizes, railL: clampPane('left', startVal + dx) };
	return { ...sizes, railR: clampPane('right', onLeft ? startVal + dx : startVal - dx) };
}

function load(): PaneSizes {
	const o = readJson(KEY) as Partial<PaneSizes> | null;
	if (!o) return PANE_DEFAULTS;
	return {
		railL: clampPane('left', typeof o.railL === 'number' ? o.railL : PANE_DEFAULTS.railL),
		railR: clampPane('right', typeof o.railR === 'number' ? o.railR : PANE_DEFAULTS.railR)
	};
}

export type PaneSizing = {
	vars: CSSProperties; // inline CSS custom properties for the `.canvas` root
	startResize: (edge: Edge, e: PointerEvent) => void;
	/** Arrow keys on a focused divider. */
	resizeKey: (edge: Edge, e: KeyboardEvent) => void;
};

export function usePaneSizes(): PaneSizing {
	const [sizes, setSizes] = useState<PaneSizes>(load);
	// Mirror the latest sizes for the pointer handlers (startResize / onUp read it later, off-render).
	const sizesRef = useRef(sizes);
	useEffect(() => {
		sizesRef.current = sizes;
	});

	const startResize = useCallback((edge: Edge, e: PointerEvent) => {
		e.preventDefault();
		const s = sizesRef.current;
		const startVal = edge === 'left' ? s.railL : s.railR;
		const startX = e.clientX;
		const onLeft = bothLeft();
		const onMove = (ev: globalThis.PointerEvent) => {
			setSizes((cur) => applyDelta(cur, edge, startVal, ev.clientX - startX, onLeft));
		};
		const onUp = () => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
			window.removeEventListener('pointercancel', onUp);
			writeJson(KEY, sizesRef.current);
		};
		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
		window.addEventListener('pointercancel', onUp); // interrupted: keep the width it has
	}, []);

	const resizeKey = useCallback((edge: Edge, e: KeyboardEvent) => {
		const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
		if (!step) return;
		e.preventDefault();
		e.stopPropagation(); // the arrows also nudge the selected widget
		const now = sizesRef.current;
		const from = edge === 'left' ? now.railL : now.railR;
		const next = applyDelta(now, edge, from, step * (e.shiftKey ? 40 : 8), bothLeft());
		setSizes(next);
		writeJson(KEY, next);
	}, []);

	const vars = {
		'--list-l': `${sizes.railL}px`, // --rail-l follows it (studio.css): it can have the navigation beside it
		'--rail-r': `min(${sizes.railR}px, max(280px, calc(100vw - var(--rail-l) - 400px)))`
	} as CSSProperties;

	return { vars, startResize, resizeKey };
}
