// The pointer gesture that moves or resizes one thing on the canvas, shared by widgets and groups:
// press, slop, drag, release, plus the keys that count while dragging (Alt places freely, Shift shares
// a cell, Escape puts it back). It reports what the pointer asks for; useCanvasDrag decides the rest.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { moveRect, resizeRect, type ResizeHandle } from '../../core/geometry';
import type { Rect } from '../../core/layout';
import type { DragKeys } from '../../core/dropPlan';
import { dragMoveIntent } from './dragIntent';
import { startSwing, type Swing } from './dragMotion';
import { useLatest } from './useLatest';
import { selectionRequest } from './selectionRequest';

// A press only becomes a drag past this many screen px; below it, it is a click that just selects.
const SLOP = 3;

export const HANDLES: ResizeHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

export type DragPoint = { x: number; y: number } & DragKeys;
/** A floating thing moved or resized. `handle` is set for a resize. */
export type DragChange = { id: string; rect: Rect; handle?: ResizeHandle; at?: DragPoint };
/** Something in a row, column or grid dragged by (dx, dy) world px. Nothing changes until the drop. */
export type FlowDrag = { id: string; dx: number; dy: number } & DragPoint;

export type DragCallbacks = {
	onChange?: (e: DragChange) => void;
	onCommit?: () => void;
	/** The gesture ended early. `commit` keeps what was applied; otherwise it goes back. */
	onCancel?: (e: { commit: boolean }) => void;
	onSelect?: (e: { id: string; additive?: boolean }) => void;
	onDragOver?: (e: FlowDrag) => void;
	onDrop?: (e: FlowDrag) => void;
	/** Swallow the context menu that follows a right-button drag. */
	onSuppressContextMenu?: () => void;
};

type Action = 'move' | 'flow' | ResizeHandle;
const NO_GHOST = { dx: 0, dy: 0 };

export function useWidgetDrag({
	id,
	rect,
	editMode,
	movable = true,
	selected,
	grid,
	scale,
	...callbacks
}: DragCallbacks & {
	id: string;
	rect: Rect;
	/** Leaving it ends a drag: what the pointer held is gone from the page. */
	editMode: boolean;
	/** False inside a row, column or grid, where the layout owns the position. */
	movable?: boolean;
	selected: boolean;
	grid: number;
	scale: number;
}) {
	const [action, setAction] = useState<Action | null>(null);
	const [ghost, setGhost] = useState(NO_GHOST);
	// Read by the listeners while a drag runs, so they never see an old render's values.
	const latest = useRef({ id, grid, scale, callbacks });
	useEffect(() => {
		latest.current = { id, grid, scale, callbacks };
	});
	const drag = useRef({
		action: null as Action | null,
		startX: 0,
		startY: 0,
		x: 0,
		y: 0,
		startRect: rect,
		moved: false,
		right: false,
		escaped: false,
		wasSelected: false,
		additive: false,
		el: null as HTMLElement | null,
		swing: null as Swing | null,
		stopKeys: () => {}
	});
	useEffect(() => {
		const d = drag.current;
		return () => {
			d.stopKeys();
			d.swing?.drop();
		};
	}, []);

	function finish() {
		const d = drag.current;
		d.action = null;
		d.swing?.drop();
		d.swing = null;
		d.stopKeys();
		setAction(null);
		setGhost(NO_GHOST);
	}

	const flowDrag = (x: number, y: number, keys: DragKeys): FlowDrag => {
		const d = drag.current;
		const { id: dragged, scale: zoom } = latest.current;
		return { id: dragged, x, y, dx: (x - d.startX) / zoom, dy: (y - d.startY) / zoom, ...keys };
	};
	const keysOf = (e: { altKey: boolean; shiftKey: boolean }): DragKeys => ({
		free: drag.current.right || e.altKey,
		share: e.shiftKey
	});

	function apply(x: number, y: number, keys: DragKeys) {
		const d = drag.current;
		const now = latest.current;
		d.x = x;
		d.y = y;
		if (d.action === 'flow') {
			const over = flowDrag(x, y, keys);
			setGhost({ dx: over.dx, dy: over.dy });
			now.callbacks.onDragOver?.(over);
			return;
		}
		const dx = (x - d.startX) / now.scale;
		const dy = (y - d.startY) / now.scale;
		const step = keys.free && !d.right ? 1 : now.grid;
		const at = { x, y, ...keys };
		if (d.action === 'move')
			now.callbacks.onChange?.({ id: now.id, rect: moveRect(d.startRect, dx, dy, step), at });
		else
			now.callbacks.onChange?.({
				id: now.id,
				rect: resizeRect(d.startRect, d.action as ResizeHandle, dx, dy, step),
				handle: d.action as ResizeHandle,
				at
			});
	}

	function listenForKeys() {
		const d = drag.current;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape' && e.type === 'keydown') {
				// Only this drag answers: Escape must not also clear the selection.
				e.preventDefault();
				e.stopImmediatePropagation();
				const { moved } = d;
				d.escaped = true;
				finish();
				if (moved) latest.current.callbacks.onCancel?.({ commit: false });
			} else if (e.key === 'Alt' || e.key === 'Shift') {
				// Alt alone would focus the window menu on Windows.
				e.preventDefault();
				if (d.moved && !e.repeat) apply(d.x, d.y, keysOf(e));
			}
		};
		window.addEventListener('keydown', onKey, true);
		window.addEventListener('keyup', onKey, true);
		d.stopKeys = () => {
			window.removeEventListener('keydown', onKey, true);
			window.removeEventListener('keyup', onKey, true);
			d.stopKeys = () => {};
		};
	}

	function begin(kind: 'move' | ResizeHandle, e: ReactPointerEvent) {
		const intent = dragMoveIntent(e.button);
		if (!intent) return; // the middle button pans
		if (intent.skipFlow && !(movable && kind === 'move')) return;
		const d = drag.current;
		d.stopKeys();
		d.wasSelected = selected;
		d.additive = e.ctrlKey || e.metaKey || e.shiftKey;
		// Pressing a selected member must not collapse a multi-selection before the drag: a click does that
		// on release. A resize selects now, as it acts on this one thing.
		if (!selected || kind !== 'move')
			callbacks.onSelect?.(selectionRequest(id, kind === 'move' ? e : {}));
		d.moved = false;
		d.escaped = false;
		d.right = intent.skipFlow;
		d.action = movable ? kind : 'flow';
		d.el = e.currentTarget.closest<HTMLElement>('.widget');
		d.startX = e.clientX;
		d.startY = e.clientY;
		d.startRect = rect;
		setAction(d.action);
		listenForKeys();
		e.currentTarget.setPointerCapture(e.pointerId);
		// Preventing a right-button press could cancel the context menu of a plain right-click.
		if (!d.right) e.preventDefault();
		e.stopPropagation();
	}

	function move(e: ReactPointerEvent) {
		const d = drag.current;
		if (d.action === null) return;
		if (!d.moved) {
			if (Math.abs(e.clientX - d.startX) <= SLOP && Math.abs(e.clientY - d.startY) <= SLOP) return;
			d.moved = true;
			if (d.action === 'move' || d.action === 'flow')
				d.swing = startSwing(d.el, d.startX, d.startY);
		}
		d.swing?.move(e.clientX);
		apply(e.clientX, e.clientY, keysOf(e));
	}

	function end(e: ReactPointerEvent) {
		const d = drag.current;
		if (d.action === null) {
			if (d.escaped && d.right) callbacks.onSuppressContextMenu?.();
			d.escaped = false;
			return;
		}
		const ended = d.action;
		const over = flowDrag(e.clientX, e.clientY, keysOf(e));
		finish();
		if (d.moved) {
			if (ended === 'flow') callbacks.onDrop?.(over);
			else callbacks.onCommit?.();
			if (d.right) callbacks.onSuppressContextMenu?.();
		} else if (d.wasSelected && (ended === 'flow' || ended === 'move'))
			// A click on a member of a multi-selection leaves only that one selected.
			callbacks.onSelect?.(selectionRequest(id, { ctrlKey: d.additive }));
	}

	// The pointer was taken away mid-drag (a system gesture, a dialog, the element went away). Keep what a
	// move or resize has applied; a drag within the layout has changed nothing yet. Also runs after every
	// normal release, where there is nothing left to do.
	function cancel() {
		const d = drag.current;
		if (d.action === null) return;
		const commit = d.action !== 'flow' && d.moved;
		finish();
		callbacks.onCancel?.({ commit });
	}

	const cancelRef = useLatest(cancel);
	useEffect(() => {
		if (!editMode) cancelRef.current();
	}, [editMode, cancelRef]);

	const bind = (kind: 'move' | ResizeHandle) => ({
		onPointerDown: (e: ReactPointerEvent) => begin(kind, e),
		onPointerMove: move,
		onPointerUp: end,
		onPointerCancel: cancel,
		onLostPointerCapture: cancel
	});
	return { action, ghost, bind };
}
