// Studio zoom-to-fit (item 1 / item 6): the flow tree is solved into the REAL monitor work area,
// then a "world" layer of that size is scaled + panned to fit the stage. The view lives outside React:
// every step of it is painted as --pan-x, --pan-y and --zoom on the canvas, which the CSS places everything
// by, and React is told now and then, and where it comes to rest. In the overlay it stays 1/0/0. Auto-fit runs only AFTER a real measure, once per `${myMonitor}:${w}x${h}` key.
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	type SetStateAction
} from 'react';
import '../../core/controls.defaults';
import {
	listControls,
	matchWheel,
	mergeOverrides,
	type ControlContext,
	type ControlOverrides
} from '../../core/controls';
import type { Stand } from '../../core/desk';
import type { Rect } from '../../core/layout';
import { coast, easeOut, viewBetween, type Pan } from '../../core/cameraPath';
import { PANEL_SELECTOR } from './stageHit';

export type { Pan };

/** How long the view takes to get to another screen, in ms. */
export const GLIDE = 420;
/** ...and to follow a notch of the mouse wheel. */
const NOTCH = 160;
/** How long React waits for more of a pan or zoom before it renders again. */
const COOLDOWN = 150;
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const NOWHERE = { x: 0, y: 0, scale: 1 };

/** Where a screen stands among the others. */
export type Screens = {
	key: string;
	at: Stand;
	/** Around all of them. */
	all: Rect;
};

/** The same view, seen from a screen on the desk and in its px (1), or back from there (-1). */
const shifted = (p: Pan, { x, y, scale }: Stand, way: 1 | -1): Pan => {
	if (!x && !y && scale === 1) return p;
	const zoom = way === 1 ? p.zoom : p.zoom / scale;
	return {
		zoom: way === 1 ? zoom * scale : zoom,
		panX: p.panX + way * x * zoom,
		panY: p.panY + way * y * zoom
	};
};

const NO_OVERRIDES = (): ControlOverrides => ({});

export type ZoomFit = Pan & {
	/** The view as it is painted; the one in here can be a moment behind. */
	now: () => Pan;
	setPan: React.Dispatch<React.SetStateAction<Pan>>;
	/** Show the whole of what is open. It glides there in `ms`, or at once. */
	fit: (ms?: number) => void;
	fitAll: (ms?: number) => void;
	/** The next screen that is opened fills the stage, even if it shows already. */
	enterNext: (ms?: number) => void;
	/** Let go of the canvas at this speed, in px/s. */
	fling: (vx: number, vy: number) => void;
	/** Stop where it is. */
	hold: () => void;
	/** Zoom + pan so `rect` (world coords, e.g. the content or selection bounding box) fills the
	 *  stage with some breathing room — capped at 4× so a lone tiny widget doesn't blow up to a blur. */
	fitRect: (rect: { x: number; y: number; w: number; h: number }) => void;
};

/** The bounding box of `rects` (null when there are none) — for zoom-to-content / selection. Pure. */
export function boundingBox(
	rects: { x: number; y: number; w: number; h: number }[]
): { x: number; y: number; w: number; h: number } | null {
	if (!rects.length) return null;
	let x0 = Infinity;
	let y0 = Infinity;
	let x1 = -Infinity;
	let y1 = -Infinity;
	for (const r of rects) {
		x0 = Math.min(x0, r.x);
		y0 = Math.min(y0, r.y);
		x1 = Math.max(x1, r.x + r.w);
		y1 = Math.max(y1, r.y + r.h);
	}
	return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** How much one wheel event zooms: 10% for a mouse wheel's notch (100 px or more), and in proportion for
 * a trackpad, which sends a few pixels many times a second. Pure. */
export function wheelZoom(deltaY: number): number {
	return 1.1 ** -Math.max(-1, Math.min(1, deltaY / 100));
}

export function useZoomFit(opts: {
	studio: boolean;
	myMonitor: string;
	monSize: { w: number; h: number };
	stageW: number;
	stageH: number;
	canvasRef: React.RefObject<HTMLDivElement | null>;
	/** Stage px at the top that something covers: fit() centers the world below it. */
	coveredTop?: number;
	/** Absent with one screen, or while a widget is open. */
	screens?: Screens;
	/** How much of the width a screen fills. */
	margin?: number;
	overrides?: () => ControlOverrides; // live remaps (empty until Phase 4)
}): ZoomFit {
	const { studio, myMonitor, monSize, stageW, stageH, canvasRef, coveredTop = 0 } = opts;
	const { screens, margin = 0.95 } = opts;
	// Kept in the coordinates of the desk, so the view holds still when another screen is opened.
	const [view, setView] = useState<Pan>({ panX: 0, panY: 0, zoom: 1 });
	const origin = screens?.at ?? NOWHERE;
	const pan = useMemo(() => shifted(view, origin, 1), [view, origin]);
	// Read the latest overrides without re-subscribing the native wheel listener (its effect deps stay
	// [studio, canvasRef]); a new overrides fn each render just updates the ref (in a commit effect —
	// the wheel listener reads it later).
	const overridesRef = useRef(opts.overrides ?? NO_OVERRIDES);
	useEffect(() => {
		overridesRef.current = opts.overrides ?? NO_OVERRIDES;
	});

	// fit() reads the latest sizes via a ref so it's a stable callback (used by the Fit button + the
	// auto-fit effect) without re-subscribing. Mirrored in a commit effect declared BEFORE the auto-fit
	// effect below, so sizes.current is fresh by the time that effect calls fit().
	const sizes = useRef({ monSize, stageW, stageH, coveredTop, origin, margin, all: screens?.all });
	/** The view, in desk coordinates. */
	const now = useRef(view);
	const paint = useCallback(() => {
		const { panX, panY, zoom } = shifted(now.current, sizes.current.origin, 1);
		const style = canvasRef.current?.style;
		style?.setProperty('--pan-x', `${panX}px`);
		style?.setProperty('--pan-y', `${panY}px`);
		style?.setProperty('--zoom', String(zoom));
	}, [canvasRef]);
	useLayoutEffect(() => {
		sizes.current = { monSize, stageW, stageH, coveredTop, origin, margin, all: screens?.all };
	});
	useLayoutEffect(() => {
		if (studio) paint();
	}, [studio, paint, origin]);

	/** React renders the first of many small steps, and then the latest every COOLDOWN. */
	const cooldown = useRef<{ timer: ReturnType<typeof setTimeout>; late: boolean } | null>(null);
	const commit = useCallback(() => {
		clearTimeout(cooldown.current?.timer);
		cooldown.current = null;
		setView(now.current);
	}, []);
	const move = useCallback(
		(to: Pan) => {
			now.current = to;
			paint();
			if (cooldown.current) {
				cooldown.current.late = true;
				return;
			}
			const wait = () => {
				const timer = setTimeout(() => {
					const late = cooldown.current?.late;
					cooldown.current = null;
					if (!late) return;
					setView(now.current);
					wait();
				}, COOLDOWN);
				cooldown.current = { timer, late: false };
			};
			setView(to);
			wait();
		},
		[paint]
	);

	// --- moving there ---
	const frame = useRef(0);
	/** Where the view is going, while it is on its way. */
	const goal = useRef<Pan | null>(null);
	const stop = useCallback(() => {
		cancelAnimationFrame(frame.current);
		goal.current = null;
	}, []);
	const hold = useCallback(() => {
		if (!goal.current && !cooldown.current?.late) return;
		stop();
		commit();
	}, [stop, commit]);
	useEffect(
		() => () => {
			stop();
			clearTimeout(cooldown.current?.timer);
		},
		[stop]
	);
	const show = useCallback(
		(to: Pan, ms = 0) => {
			stop();
			if (!ms || calm()) {
				now.current = to;
				paint();
				commit();
				return;
			}
			const from = now.current;
			goal.current = to;
			let start: number | undefined;
			const step = (time: number) => {
				start ??= time;
				const t = Math.min(1, (time - start) / ms);
				now.current = viewBetween(from, to, easeOut(t));
				paint();
				if (t < 1) {
					frame.current = requestAnimationFrame(step);
					return;
				}
				goal.current = null;
				commit();
			};
			frame.current = requestAnimationFrame(step);
		},
		[stop, paint, commit]
	);
	const setPan = useCallback(
		(next: SetStateAction<Pan>) => {
			const at = sizes.current.origin;
			const to = typeof next === 'function' ? next(shifted(now.current, at, 1)) : next;
			stop();
			move(shifted(to, at, -1));
		},
		[stop, move]
	);
	const fling = useCallback(
		(vx: number, vy: number) => {
			if (calm()) return;
			const x = coast(vx);
			const y = coast(vy);
			const from = now.current;
			if (x || y) show({ ...from, panX: from.panX + x, panY: from.panY + y }, 600);
		},
		[show]
	);

	// The view fit() last set. While it is still the one shown, a stage of another size is fitted again.
	const fitted = useRef<Pan | null>(null);
	const fittedAll = useRef(false);
	/** The stage as it is now. A section switch can change the canvas inset in the same commit that
	 * requests fit(); ResizeObserver updates stageW/H later. */
	const stageSize = useCallback(() => {
		const { stageW: w0, stageH: h0 } = sizes.current;
		return {
			sw: canvasRef.current?.clientWidth || w0,
			sh: canvasRef.current?.clientHeight || h0
		};
	}, [canvasRef]);
	const fit = useCallback(
		(ms = 0) => {
			const { monSize: m, coveredTop: top, origin: at, margin: part } = sizes.current;
			const { sw, sh: full } = stageSize();
			const sh = full - top;
			if (!m.w || !m.h || !sw || sh <= 0) return;
			const zoom = Math.min((sw / m.w) * part, (sh / m.h) * 0.95);
			fitted.current = shifted(
				{ zoom, panX: (sw - m.w * zoom) / 2, panY: top + (sh - m.h * zoom) / 2 },
				at,
				-1
			);
			fittedAll.current = false;
			show(fitted.current, ms);
		},
		[stageSize, show]
	);
	/** Every screen at once. */
	const fitAll = useCallback(
		(ms = 0) => {
			const { all } = sizes.current;
			const { sw, sh } = stageSize();
			if (!all || !sw || !sh) return;
			// Room for the names above the screens.
			const zoom = Math.min((sw - 48) / all.w, (sh - 96) / all.h);
			if (zoom <= 0) return;
			fitted.current = {
				zoom,
				panX: sw / 2 - (all.x + all.w / 2) * zoom,
				panY: (sh + 24) / 2 - (all.y + all.h / 2) * zoom
			};
			fittedAll.current = true;
			show(fitted.current, ms);
		},
		[stageSize, show]
	);

	const fitRect = useCallback(
		(rect: Rect) => {
			const { sw, sh } = stageSize();
			if (!sw || !sh || rect.w <= 0 || rect.h <= 0) return;
			// 24px of stage padding around the box; never zoom past 4× (the wheel's ceiling).
			const pad = 24;
			if (sw <= pad * 2 || sh <= pad * 2) return;
			const zoom = Math.min(4, (sw - pad * 2) / rect.w, (sh - pad * 2) / rect.h);
			const cx = rect.x + rect.w / 2;
			const cy = rect.y + rect.h / 2;
			const to = { zoom, panX: sw / 2 - cx * zoom, panY: sh / 2 - cy * zoom };
			show(shifted(to, sizes.current.origin, -1), GLIDE);
		},
		[stageSize, show]
	);

	// Auto-fit on first measure, when a widget is opened or closed, and when the stage is resized (a
	// column opens, the window grows) unless the user has zoomed or panned. Another screen is glided to,
	// unless all of it shows already.
	const lastFitKey = useRef('');
	const lastStage = useRef('');
	const lastScreen = useRef<string | undefined>(undefined);
	const enter = useRef<number | null>(null);
	const screen = screens?.key;
	useEffect(() => {
		if (!(studio && stageW > 0 && stageH > 0 && monSize.w > 0)) return;
		const key = `${myMonitor}:${monSize.w}x${monSize.h}`;
		const stage = `${stageW}x${stageH}-${coveredTop}`;
		const resized = stage !== lastStage.current && (goal.current ?? now.current) === fitted.current;
		const moved =
			screen !== undefined && lastScreen.current !== undefined && screen !== lastScreen.current;
		lastStage.current = stage;
		lastScreen.current = screen;
		const wanted = enter.current;
		enter.current = null;
		if (moved) {
			lastFitKey.current = key;
			const at = shifted(goal.current ?? now.current, origin, 1);
			const inView =
				at.panX >= 0 &&
				at.panY >= 0 &&
				at.panX + monSize.w * at.zoom <= stageW &&
				at.panY + monSize.h * at.zoom <= stageH;
			if (wanted !== null || !inView) fit(wanted ?? GLIDE);
		} else if (key !== lastFitKey.current || resized) {
			lastFitKey.current = key;
			if (resized && fittedAll.current) fitAll();
			else fit();
		}
		// oxlint-disable-next-line react-hooks/exhaustive-deps -- `origin` goes with `screen`
	}, [studio, stageW, stageH, coveredTop, monSize.w, monSize.h, myMonitor, screen, fit, fitAll]);
	const enterNext = useCallback((ms = GLIDE) => {
		enter.current = ms;
	}, []);
	const current = useCallback(() => shifted(now.current, sizes.current.origin, 1), []);

	// Zoom toward the cursor on wheel (studio only). Mirrors Svelte's onWheel exactly. Attached as a
	// NATIVE non-passive listener so event.preventDefault() works — React's synthetic onWheel is
	// registered passively at the root (React 17+), where preventDefault would no-op/warn.
	useEffect(() => {
		const el = canvasRef.current;
		if (!el) return;
		const onWheel = (event: WheelEvent) => {
			// The panels and pages lie over the stage, inside this element: the wheel scrolls those.
			if (event.target instanceof Element && event.target.closest(PANEL_SELECTOR)) return;
			// Gate on the registry's wheel control (studio-only by default; remappable/disable-able).
			const ctx: ControlContext = {
				scope: 'studio',
				studio,
				editMode: studio,
				menuOpen: false,
				dirty: false,
				hasSelection: false,
				spaceDown: false,
				panning: false,
				previewing: false
			};
			const hit = matchWheel(
				{ ctrl: event.ctrlKey, shift: event.shiftKey, alt: event.altKey },
				mergeOverrides(listControls(), overridesRef.current()),
				ctx
			);
			if (hit?.id !== 'studio.zoom') return;
			event.preventDefault();
			const r = el.getBoundingClientRect();
			const cx = event.clientX - r.left;
			const cy = event.clientY - r.top;
			// A mouse wheel turns in notches, which add up while the view follows. A trackpad sends every
			// small step itself.
			const notch = Math.abs(event.deltaY) >= 100;
			const p = (notch && goal.current) || now.current;
			const wx = (cx - p.panX) / p.zoom;
			const wy = (cy - p.panY) / p.zoom;
			const { scale } = sizes.current.origin;
			const wanted = p.zoom * wheelZoom(event.deltaY);
			const next = Math.min(4 / scale, Math.max(0.05 / scale, wanted));
			const to = { zoom: next, panX: cx - wx * next, panY: cy - wy * next };
			if (notch) return show(to, NOTCH);
			stop();
			move(to);
		};
		el.addEventListener('wheel', onWheel, { passive: false });
		return () => el.removeEventListener('wheel', onWheel);
	}, [studio, canvasRef, show, stop, move]);

	return { ...pan, now: current, setPan, fit, fitAll, fitRect, enterNext, fling, hold };
}
