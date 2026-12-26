// This overlay's window, kept in step with what it shows: where it takes clicks, how it presents itself
// (border, taskbar, stacking, click-through) and when it may take the keyboard. All of it follows the
// edit mode and the overlay preferences.
import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { screenRectToLayout } from '../../core/measureMath';
import type { Rect } from '../../core/layout';
import type { Renderable, Solved } from '../../core/solve';
import { getMeta } from '../../core/widget';
import { applyOverlayPresentation, setOverlayFocusable, syncInteractiveRects } from '../../overlay';
import { onMac } from '../../keyNames';
import type { OverlayPrefs } from '../canvas/overlayPrefs';
import { useLatest } from '../canvas/useLatest';
import type { StageLayout } from '../stage/useStageLayout';
import { isWholeWindowInteractive, layerNow, overlayPresentation } from './overlayPresentation';
import { useOverlayFocus } from './useOverlayFocus';
import { visibleBox } from './visibleBox';

// What in a widget takes clicks. data-seekable is the now-playing seek bar; data-interactive opts in.
const CONTROLS =
	'button, a[href], input, select, textarea, [data-interactive], [data-seekable="true"]';
// The way to a plugin's settings, in any widget that needs one.
const SETUP = '[data-setup]';
type ClickRect = { rect: Rect; interactive: true };

/** Where clicks are for a widget rather than for what is behind it: its controls that show, or all of an
 * interactive widget that has none. Of any other widget, its link to set up a plugin. The space around
 * them lets clicks through to the desktop. */
function clickRects(world: HTMLElement | null, renderables: Renderable[], measured: Solved) {
	const out: ClickRect[] = [];
	const add = (rect: Rect) => out.push({ rect, interactive: true });
	const origin = world?.getBoundingClientRect();
	for (const r of renderables) {
		const element = world?.querySelector<HTMLElement>(`[data-w="${r.id}"]`);
		const interactive = r.instance.interactive || getMeta(r.instance.type)?.interactive;
		if (!element || !origin) {
			if (interactive) add(measured.get(r.id) ?? r.rect); // not in the page yet
			continue;
		}
		// Hidden by a condition, which keeps its box; or a status widget with nothing to say, which opts out.
		if (element.closest('[data-hidden]')) continue;
		if (element.querySelector('[data-widget-interactive="none"]')) continue;
		const controls = element.querySelectorAll<HTMLElement>(interactive ? CONTROLS : SETUP);
		if (interactive && !controls.length)
			add(screenRectToLayout(element.getBoundingClientRect(), origin, 1));
		for (const control of controls) {
			const box = visibleBox(control, element);
			if (box.width >= 1 && box.height >= 1) add(screenRectToLayout(box, origin, 1));
		}
	}
	return out;
}

type Options = {
	editMode: boolean;
	/** Set together with `editMode`, but at once. */
	editModeRef: RefObject<boolean>;
	prefs: OverlayPrefs;
	layout: StageLayout;
	worldRef: RefObject<HTMLElement | null>;
	/** Hidden behind a full-screen app: it takes no clicks. */
	resting: boolean;
	/** A theme can show or hide a widget's controls. */
	themeCss: string;
};

export function useOverlayWindow(options: Options) {
	const { editMode, editModeRef, prefs, worldRef, resting, themeCss } = options;
	const { renderables, measured, measuredRef, hiddenIds } = options.layout;
	const { debugWindowed: windowed, overlayLayer: layer } = prefs;
	const live = useLatest({ renderables, windowed, layer, resting });

	// --- where it takes clicks ---------------------------------------------------------------------
	const syncRects = useCallback(() => {
		const now = live.current;
		const whole = isWholeWindowInteractive({ ...now, editMode: editModeRef.current });
		const rects = now.resting
			? []
			: clickRects(worldRef.current, now.renderables, measuredRef.current);
		syncInteractiveRects(rects, whole).catch((err) =>
			console.warn('set_interactive_rects failed', err)
		);
	}, [live, editModeRef, worldRef, measuredRef]);
	// Not before the first measure, which would blank them.
	useEffect(() => {
		if (measured.size > 0) syncRects();
	}, [measured, syncRects]);
	// They also change with no widget moving: a theme reveals the transport buttons, a track becomes
	// seekable, a condition hides a row.
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const syncSoon = useCallback(() => {
		clearTimeout(timer.current);
		timer.current = setTimeout(syncRects, 120);
	}, [syncRects]);
	useEffect(() => syncSoon(), [themeCss, hiddenIds, resting, syncSoon]);
	useEffect(() => {
		const world = worldRef.current;
		if (!world) return;
		const inWidget = ({ target }: MutationRecord) =>
			(target instanceof Element ? target : target.parentElement)?.closest('[data-w]');
		const observer = new MutationObserver((records) => {
			if (records.some(inWidget)) syncSoon();
		});
		observer.observe(world, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ['class', 'data-seekable', 'hidden']
		});
		world.addEventListener('scroll', syncSoon, true);
		return () => {
			world.removeEventListener('scroll', syncSoon, true);
			observer.disconnect();
			clearTimeout(timer.current);
		};
	}, [worldRef, syncSoon]);

	// --- how it presents itself --------------------------------------------------------------------
	const present = useCallback(() => {
		const now = layerNow(layer, editMode, onMac);
		return applyOverlayPresentation(overlayPresentation({ windowed, layer: now, editMode }), now);
	}, [windowed, layer, editMode]);
	useEffect(() => {
		void present();
		syncRects();
	}, [present, syncRects]);
	const presentRef = useLatest(present);
	/** Once more, after something outside may have reset it: fitting the window to its monitor. */
	const reapplyPresentation = useCallback(() => presentRef.current(), [presentRef]);
	// As an ordinary window (for debugging) it needs a background: see styles.css.
	useEffect(() => {
		const { classList } = document.documentElement;
		classList.toggle('overlay-windowed', windowed);
		return () => classList.remove('overlay-windowed');
	}, [windowed]);
	useOverlayFocus({ editMode, windowed, apply: setOverlayFocusable });

	return { syncRects, reapplyPresentation };
}
