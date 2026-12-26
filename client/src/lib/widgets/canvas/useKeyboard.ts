// Global keyboard, now DISPATCHED THROUGH the central controls registry: each keydown is normalized
// to a chord, matched (with live overrides) against the registered controls under the current
// ControlContext, and the matched control's id is run via the editor-supplied handler map. Two
// controls are serviced locally because they need hook-internal data: `studio.panHold` owns the
// `spaceDown` ref/state shared with the canvas-pointer hook (Space+left-drag pan), and `studio.nudge`
// derives its delta from the arrow key + Shift (grid step). The text-field focus guard and the
// "don't steal Space from a button" guard are DOM concerns and stay here. Importing controls.defaults
// registers the built-in inventory.
import { useEffect, useRef, useState } from 'react';
import '../../core/controls.defaults';
import {
	listControls,
	matchKeyChord,
	mergeOverrides,
	parseKeyEvent,
	setCmdAsCtrl,
	type ControlContext,
	type ControlOverrides
} from '../../core/controls';
import { isMacWebview } from '../../core/platform';

setCmdAsCtrl(isMacWebview(navigator.userAgent));

const GRID = 8;
const NUDGE: Record<string, [number, number]> = {
	arrowleft: [-1, 0],
	arrowright: [1, 0],
	arrowup: [0, -1],
	arrowdown: [0, 1]
};

// The slice of ControlContext the editor supplies; the hook fills scope + spaceDown (its own ref) +
// panning (irrelevant to keyboard matching).
export type KeyboardCtx = Pick<
	ControlContext,
	| 'studio'
	| 'editMode'
	| 'menuOpen'
	| 'dirty'
	| 'hasSelection'
	| 'inPanel'
	| 'previewing'
	| 'offStage'
>;

export type KeyboardDeps = {
	studio: boolean;
	ctx: () => KeyboardCtx; // read latest
	overrides: () => ControlOverrides; // live remaps (empty until Phase 4)
	handlers: Record<string, () => void>; // control id → action (closeMenu, toggleEdit, save, undo, redo, delete)
	nudge: (dx: number, dy: number) => void; // serviced locally: needs the arrow key + Shift step
	gotoSection?: (index: number) => void; // serviced locally: needs the pressed digit (Ctrl+1..9)
};

/** Whether keys typed at `target` belong to a text field: form controls, or a contenteditable
 * editor such as CodeMirror (which types into a contenteditable div, so a tag check misses it). */
function isTypingTarget(target: EventTarget | null): boolean {
	if (!(target instanceof Element)) return false;
	if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return true;
	return target.closest('[contenteditable=""], [contenteditable="true"], .cm-editor') !== null;
}

export function useKeyboard(deps: KeyboardDeps): {
	spaceDownRef: React.RefObject<boolean>;
	spaceDown: boolean;
} {
	// `spaceDown` is BOTH a ref (read synchronously by the pointer hook for a Space+left-drag pan) AND
	// render state (drives the `panmode` class on the canvas).
	const spaceDownRef = useRef(false);
	const [spaceDown, setSpaceDown] = useState(false);
	const setSpace = (v: boolean) => {
		spaceDownRef.current = v;
		setSpaceDown(v);
	};
	// Hold deps in a ref so the window listeners stay stable (registered once) but read latest.
	// Mirrored in a commit effect (before the mount effect below only reads d.current from listeners).
	const d = useRef(deps);
	useEffect(() => {
		d.current = deps;
	});

	useEffect(() => {
		const onKeydown = (event: KeyboardEvent) => {
			// The control in focus used it, such as an arrow in an open list.
			if (event.defaultPrevented) return;
			// Behind a dialog nothing changes. The webview has a Save of its own, for the page.
			if (document.querySelector('[aria-modal="true"]')) {
				if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's')
					event.preventDefault();
				return;
			}
			const dep = d.current;
			const chord = parseKeyEvent(event);
			const ctx: ControlContext = {
				scope: dep.studio ? 'studio' : 'widget',
				spaceDown: spaceDownRef.current,
				panning: false,
				...dep.ctx()
			};
			const controls = mergeOverrides(listControls(), dep.overrides());
			const hit = matchKeyChord(chord, controls, ctx);
			if (!hit) return;

			// Text-field guard: editing keys must not hijack typing; command chords opt in via allowInInput.
			const target = event.target as HTMLElement | null;
			if (!hit.allowInInput && isTypingTarget(target)) return;

			// Space pan-mode (hold): owns spaceDown; never steal Space from a focused button.
			if (hit.id === 'studio.panHold') {
				if (target?.tagName === 'BUTTON') return;
				event.preventDefault();
				setSpace(true);
				return;
			}

			if (hit.preventDefault !== false) event.preventDefault();

			// Nudge derives its delta from the pressed arrow + Shift (grid step), so it can't be a plain
			// id→handler entry. One undo step + persist is the editor-supplied `nudge`.
			if (hit.id === 'studio.nudge') {
				/* v8 ignore next -- the nudge control is registered only for the four Arrow keys. */
				const delta = NUDGE[chord.key ?? ''];
				if (delta) {
					const step = event.shiftKey ? GRID : 1;
					dep.nudge(delta[0] * step, delta[1] * step);
				}
				return;
			}

			// Section jump (Ctrl+1..9, in the order shown) derives the index from the digit
			// (like nudge), so it's serviced locally rather than as a fixed id→handler entry.
			if (hit.id === 'studio.section') {
				const n = Number(chord.key);
				if (Number.isInteger(n) && n >= 1 && n <= 9) dep.gotoSection?.(n - 1);
				return;
			}

			dep.handlers[hit.id]?.();
		};
		const onKeyup = (event: KeyboardEvent) => {
			if (event.code === 'Space') setSpace(false);
		};
		// Losing window focus while Space is held swallows the keyup (Alt+Tab, a native dialog, the
		// tray) — without this the studio stays stuck in pan mode until Space is pressed again.
		const onBlur = () => {
			if (spaceDownRef.current) setSpace(false);
		};
		window.addEventListener('keydown', onKeydown);
		window.addEventListener('keyup', onKeyup);
		window.addEventListener('blur', onBlur);
		return () => {
			window.removeEventListener('keydown', onKeydown);
			window.removeEventListener('keyup', onKeyup);
			window.removeEventListener('blur', onBlur);
		};
	}, []);

	return { spaceDownRef, spaceDown };
}
