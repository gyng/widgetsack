import { useCallback, useRef, useState, type RefObject } from 'react';
import type { Rect } from '../../core/layout';
import { isGroup, isLeaf, type Group, type Leaf, type MonitorLayout } from '../../core/layoutTree';
import { findNode, flowLeaves, insertChild, moveNode, removeNode } from '../../core/layoutEdit';
import type { Solved } from '../../core/solve';
import { boundsOf, snapRectToPeers, snapResizeToPeers } from '../../core/align';
import { makeRoom } from '../../core/dragPhysics';
import { planDrop, type DragKeys, type DropPlan } from '../../core/dropPlan';
import { snap } from '../../core/geometry';
import { dropPlacement } from './dropPlacement';
import { useSlide } from './dragMotion';
import type { EditorState } from './types';
import type { EditorModel } from './useEditorModel';
import type { DragChange, FlowDrag } from './useWidgetDrag';
import { wrapLeafWith, floatingLeafFrom, patchFloating, type NewAt } from './editorOps';

// How near an edge must come to snap, in screen px, so it feels the same at every zoom.
const SNAP = 6;
// How far neighbours move aside for a drop, in screen px.
const GAP = 6;
const NEW = '__new__';

export type DragHint = { x: number; y: number; text: string; keys: DropPlan['keys'] };
type Feedback = {
	guideXs: number[];
	guideYs: number[];
	line: Rect | null;
	area: Rect | null;
	hint: DragHint | null;
};
const NOTHING: Feedback = { guideXs: [], guideYs: [], line: null, area: null, hint: null };

type Options = {
	solvedRef: RefObject<Solved>;
	monitorForDragRef: RefObject<MonitorLayout>;
	selectedIdsRef: RefObject<string[]>;
	/** The monitor, or the custom widget being designed: its edges and centre are guides too. */
	stage: { w: number; h: number };
	/** Holds every widget's element, for the motion while dragging. */
	worldRef: RefObject<HTMLElement | null>;
	zoom: number;
	toWorld: (x: number, y: number) => { x: number; y: number };
	toCanvas: (x: number, y: number) => { x: number; y: number };
	floatingGroupBox: (leaf: Leaf) => Rect;
	translateSelectedFloating: (dx: number, dy: number) => boolean;
	commitOp: EditorModel['commitOp'];
	mutateNoSave: EditorModel['mutateNoSave'];
};

/** What dragging does to the layout, and what it shows meanwhile. The pointer part is useWidgetDrag. */
export function useCanvasDrag({
	solvedRef,
	monitorForDragRef,
	selectedIdsRef,
	stage,
	worldRef,
	zoom,
	toWorld,
	toCanvas,
	floatingGroupBox,
	translateSelectedFloating,
	commitOp,
	mutateNoSave
}: Options) {
	const [feedback, setFeedback] = useState(NOTHING);
	// Read between the last move and the release, before React has rendered again.
	const pending = useRef<{ id: string; plan: DropPlan } | null>(null);
	const before = useRef<MonitorLayout | null>(null);
	const { w: stageW, h: stageH } = stage;
	const { part, slide } = useSlide(worldRef, zoom);

	const clear = useCallback(() => {
		slide();
		pending.current = null;
		before.current = null;
		// A new object, so this always renders: the slide starts in that render.
		setFeedback({ ...NOTHING });
	}, [slide]);

	const boxOf = useCallback(
		(lf: Leaf): Rect => (isGroup(lf.unit) ? floatingGroupBox(lf) : lf.unit.rect),
		[floatingGroupBox]
	);
	const peersWithout = useCallback(
		(ids: readonly string[]): Rect[] => {
			const mon = monitorForDragRef.current;
			return [
				{ x: 0, y: 0, w: stageW, h: stageH },
				...mon.floating.filter((l) => !ids.includes(l.id)).map(boxOf),
				...flowLeaves(mon.root).flatMap((l) => solvedRef.current.get(l.id) ?? [])
			];
		},
		[monitorForDragRef, solvedRef, boxOf, stageW, stageH]
	);
	const threshold = useCallback(() => SNAP * (toWorld(1, 0).x - toWorld(0, 0).x), [toWorld]);
	const plan = useCallback(
		(id: string, x: number, y: number, keys: DragKeys) => {
			const mon = monitorForDragRef.current;
			const next = planDrop(mon, solvedRef.current, toWorld(x, y), id, keys);
			// Where it already is needs no gap.
			part(makeRoom(mon.root, next.stays ? null : next.drop, id, GAP / zoom));
			return next;
		},
		[monitorForDragRef, solvedRef, toWorld, part, zoom]
	);

	// Something on the floating layer moved or resized.
	const onChange = useCallback(
		({ id, rect, handle, at }: DragChange) => {
			const mon = monitorForDragRef.current;
			before.current ??= mon;
			const lf = mon.floating.find((l) => l.id === id);
			if (!lf) return;
			const free = at?.free ?? false;
			const show = (next: Partial<Feedback>, text: string, keys: DropPlan['keys'] = []) =>
				setFeedback({
					...NOTHING,
					...next,
					hint: at ? { ...toCanvas(at.x, at.y), text, keys } : null
				});
			const position = (r: Rect) => `${Math.round(r.x)}, ${Math.round(r.y)}`;

			const selected = selectedIdsRef.current;
			if (!handle && selected.length > 1 && selected.includes(id)) {
				const now = boxOf(lf);
				let dx = rect.x - now.x;
				let dy = rect.y - now.y;
				const box = boundsOf(mon.floating.filter((l) => selected.includes(l.id)).map(boxOf))!;
				let guides = {};
				if (!free) {
					const moved = { ...box, x: box.x + dx, y: box.y + dy };
					const snapped = snapRectToPeers(moved, peersWithout(selected), threshold());
					dx = snapped.rect.x - box.x;
					dy = snapped.rect.y - box.y;
					guides = { guideXs: snapped.guideXs, guideYs: snapped.guideYs };
				}
				translateSelectedFloating(dx, dy);
				show(guides, `${selected.length} widgets`);
				return;
			}

			const next = !handle && at ? plan(id, at.x, at.y, at) : null;
			pending.current = next?.drop ? { id, plan: next } : null;
			const snapped =
				free || next?.drop
					? { rect, guideXs: [], guideYs: [] }
					: handle
						? snapResizeToPeers(rect, handle, peersWithout([id]), threshold())
						: snapRectToPeers(rect, peersWithout([id]), threshold());
			// A floating group's position and size live in its config, not in a unit rect.
			mutateNoSave((s) =>
				isGroup(lf.unit)
					? patchFloatingGroupBox(s, id, snapped.rect)
					: patchFloating(s, id, { rect: snapped.rect })
			);
			const { guideXs, guideYs } = snapped;
			if (next?.drop) show({ line: next.line, area: next.area }, next.label!, next.keys);
			else
				show(
					{ guideXs, guideYs },
					handle
						? `${Math.round(snapped.rect.w)} × ${Math.round(snapped.rect.h)}`
						: position(snapped.rect)
				);
		},
		[
			monitorForDragRef,
			selectedIdsRef,
			boxOf,
			peersWithout,
			threshold,
			plan,
			toCanvas,
			translateSelectedFloating,
			mutateNoSave
		]
	);

	const onCommit = useCallback(() => {
		const landing = pending.current;
		clear();
		commitOp((s) => {
			const lf = landing && s.monitor.floating.find((l) => l.id === landing.id);
			const drop = landing?.plan.drop;
			if (!lf || !drop) return {}; // it floats: save what the drag applied
			const floating = s.monitor.floating.filter((l) => l.id !== lf.id);
			const root = drop.merge
				? wrapLeafWith(s.monitor.root, drop.merge, lf.id, lf)
				: insertChild(s.monitor.root, drop.parentId, lf, drop.index);
			return { monitor: { ...s.monitor, floating, root }, selectedId: lf.id };
		});
	}, [commitOp, clear]);

	const onCancel = useCallback(
		({ commit }: { commit: boolean }) => {
			const start = before.current;
			clear();
			if (commit) commitOp(() => ({}));
			else if (start) mutateNoSave(() => ({ monitor: start }));
		},
		[clear, commitOp, mutateNoSave]
	);

	// Where a widget dragged out of the layout lands: where its ghost is, not at the pointer.
	const floatAt = useCallback(
		({ id, dx, dy, free }: FlowDrag) => {
			const r = solvedRef.current.get(id);
			const step = free ? 1 : 8;
			return { x: snap((r?.x ?? 0) + dx, step), y: snap((r?.y ?? 0) + dy, step) };
		},
		[solvedRef]
	);

	// Something in a row, column or grid moved. It keeps its place until it is dropped.
	const onDragOver = useCallback(
		(e: FlowDrag) => {
			const next = plan(e.id, e.x, e.y, e);
			const to = floatAt(e);
			setFeedback({
				...NOTHING,
				line: next.line,
				area: next.area,
				hint: {
					...toCanvas(e.x, e.y),
					text: next.label ?? `Float at ${to.x}, ${to.y}`,
					keys: next.keys
				}
			});
		},
		[plan, floatAt, toCanvas]
	);

	const onDrop = useCallback(
		(e: FlowDrag) => {
			const { id } = e;
			const { drop, stays } = plan(id, e.x, e.y, e);
			const at = floatAt(e);
			const r = solvedRef.current.get(id);
			clear();
			if (stays) return;
			commitOp((s) => {
				const node = findNode(s.monitor.root, id);
				if (!node) return { selectedId: id };
				if (drop?.merge)
					return {
						monitor: { ...s.monitor, root: wrapLeafWith(s.monitor.root, drop.merge, id, node) },
						selectedId: id
					};
				if (drop)
					return {
						monitor: {
							...s.monitor,
							root: moveNode(s.monitor.root, id, drop.parentId, drop.index)
						},
						selectedId: id
					};
				if (!isLeaf(node)) return { selectedId: id };
				return {
					monitor: {
						...s.monitor,
						root: removeNode(s.monitor.root, id),
						floating: [...s.monitor.floating, floatingLeafFrom(node, at.x, at.y, r)]
					},
					selectedId: id
				};
			});
		},
		[plan, floatAt, solvedRef, commitOp, clear]
	);

	// Something new, dragged in from the catalog. Returns where it would land.
	const planNew = useCallback(
		(size: { w: number; h: number }, x: number, y: number, keys: DragKeys) => {
			const next = plan(NEW, x, y, keys);
			if (next.drop) return { to: next.drop as NewAt, next, rect: null, guides: {} };
			const point = toWorld(x, y);
			const placed = { ...dropPlacement(size, point.x, point.y, keys.free ? 1 : 8), ...size };
			if (keys.free) return { to: placed as NewAt, next, rect: placed, guides: {} };
			const { rect, guideXs, guideYs } = snapRectToPeers(placed, peersWithout([]), threshold());
			return { to: rect as NewAt, next, rect, guides: { guideXs, guideYs } };
		},
		[plan, toWorld, peersWithout, threshold]
	);
	const onNewOver = useCallback(
		(size: { w: number; h: number }, x: number, y: number, keys: DragKeys) => {
			const { next, rect, guides } = planNew(size, x, y, keys);
			setFeedback({
				...NOTHING,
				...guides,
				line: next.line,
				area: rect ?? next.area,
				hint: {
					...toCanvas(x, y),
					text: next.label ?? `${Math.round(rect!.x)}, ${Math.round(rect!.y)}`,
					keys: next.keys
				}
			});
		},
		[planNew, toCanvas]
	);
	const newAt = useCallback(
		(size: { w: number; h: number }, x: number, y: number, keys: DragKeys): NewAt => {
			const { to } = planNew(size, x, y, keys);
			clear();
			return to;
		},
		[clear, planNew]
	);

	return {
		...feedback,
		onChange,
		onCommit,
		onCancel,
		onDragOver,
		onDrop,
		onNewOver,
		newAt,
		clearDrag: clear
	};
}

// patchFloatingGroupBox: a floating GROUP's position + size live in its `config` (x/y/w/h), not a
// widget rect — so this is the group counterpart to patchFloating (used by GroupFrame's
// drag/resize). Setting all four covers both move and resize. Returns a patch.
function patchFloatingGroupBox(
	s: { monitor: MonitorLayout },
	id: string,
	rect: Rect
): Partial<EditorState> {
	return {
		monitor: {
			...s.monitor,
			floating: s.monitor.floating.map((l) =>
				l.id === id && isGroup(l.unit)
					? {
							...l,
							unit: {
								...(l.unit as Group),
								config: {
									...(l.unit as Group).config,
									x: rect.x,
									y: rect.y,
									w: rect.w,
									h: rect.h
								}
							}
						}
					: l
			)
		}
	};
}
