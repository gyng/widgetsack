import { useCallback, useRef, useState, type RefObject } from 'react';
import type { Rect } from '../../core/layout';
import { isGroup, isLeaf, type Group, type Leaf, type MonitorLayout } from '../../core/layoutTree';
import { findNode, flowLeaves, removeNode } from '../../core/layoutEdit';
import type { Solved } from '../../core/solve';
import {
	boundsOf,
	snapPlacement,
	snapResizeToPeers,
	usualGap,
	type Neighbour,
	type Placement
} from '../../core/align';
import { makeRoom } from '../../core/dragPhysics';
import { nodeName } from '../../core/nodeName';
import { planDrop, type DragKeys, type DropPlan } from '../../core/dropPlan';
import { snap } from '../../core/geometry';
import { dropPlacement } from './dropPlacement';
import { useSlide } from './dragMotion';
import type { EditorState } from './types';
import type { EditorModel } from './useEditorModel';
import type { DragChange, FlowDrag } from './useWidgetDrag';
import { floatingLeafFrom, patchFloating, placeAt, type NewAt } from './editorOps';

// How near an edge must come to snap, in screen px, so it feels the same at every zoom.
const SNAP = 6;
// How far neighbours move aside for a drop, in screen px.
const GAP = 6;
const NEW = '__new__';

/** Where a floating widget is, in words. */
const floatsAt = ({ rect, beside }: Pick<Placement, 'rect' | 'beside'>) =>
	beside
		? `Floating, ${beside.gap} px ${beside.side} ${beside.name}`
		: `Floating at ${Math.round(rect.x)}, ${Math.round(rect.y)}`;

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
	/** A custom widget or panel is open: nothing floats in it. */
	docksOnly: boolean;
	/** Holds every widget's element, for the motion while dragging. */
	worldRef: RefObject<HTMLElement | null>;
	zoom: number;
	toWorld: (x: number, y: number) => { x: number; y: number };
	toCanvas: (x: number, y: number) => { x: number; y: number };
	floatingGroupBox: (leaf: Leaf) => Rect;
	translateSelectedFloating: (dx: number, dy: number) => void;
	commitOp: EditorModel['commitOp'];
	mutateNoSave: EditorModel['mutateNoSave'];
};

/** What dragging does to the layout, and what it shows meanwhile. The pointer part is useWidgetDrag. */
export function useCanvasDrag({
	solvedRef,
	monitorForDragRef,
	selectedIdsRef,
	stage,
	docksOnly,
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
	const neighbours = useCallback(
		(without: readonly string[]): Neighbour[] => {
			const mon = monitorForDragRef.current;
			return [
				...mon.floating
					.filter((l) => !without.includes(l.id))
					.map((l) => ({ rect: boxOf(l), name: nodeName(l) })),
				...flowLeaves(mon.root).flatMap((l) => {
					const rect = solvedRef.current.get(l.id);
					return rect ? { rect, name: nodeName(l) } : [];
				})
			];
		},
		[monitorForDragRef, solvedRef, boxOf]
	);
	const threshold = useCallback(() => SNAP * (toWorld(1, 0).x - toWorld(0, 0).x), [toWorld]);
	const settle = useCallback(
		(rect: Rect, without: readonly string[]): Placement => {
			const near = neighbours(without);
			const frame = { x: 0, y: 0, w: stageW, h: stageH };
			// As between the other floating widgets, whatever the columns do.
			const { floating } = monitorForDragRef.current;
			const gap = usualGap(floating.filter((l) => !without.includes(l.id)).map(boxOf));
			return snapPlacement(rect, near, frame, gap, threshold());
		},
		[neighbours, monitorForDragRef, boxOf, stageW, stageH, threshold]
	);
	/** Where nothing floats, what was dragged out of the layout stays, and what is new goes last. */
	const inWords = useCallback(
		(at: Pick<Placement, 'rect' | 'beside'>, inside: string) => (docksOnly ? inside : floatsAt(at)),
		[docksOnly]
	);
	const keysFor = useCallback(
		(keys: DropPlan['keys']) => (docksOnly ? keys.filter((key) => key !== 'free') : keys),
		[docksOnly]
	);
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
			const selected = selectedIdsRef.current;
			if (!handle && selected.length > 1 && selected.includes(id)) {
				const now = boxOf(lf);
				let dx = rect.x - now.x;
				let dy = rect.y - now.y;
				const box = boundsOf(mon.floating.filter((l) => selected.includes(l.id)).map(boxOf))!;
				let guides = {};
				let beside: Placement['beside'] = null;
				if (!free) {
					const snapped = settle({ ...box, x: box.x + dx, y: box.y + dy }, selected);
					dx = snapped.rect.x - box.x;
					dy = snapped.rect.y - box.y;
					guides = { guideXs: snapped.guideXs, guideYs: snapped.guideYs };
					beside = snapped.beside;
				}
				translateSelectedFloating(dx, dy);
				const near = beside ? `, ${beside.gap} px ${beside.side} ${beside.name}` : '';
				show(guides, `${selected.length} widgets${near}`);
				return;
			}

			const next = !handle && at ? plan(id, at.x, at.y, at) : null;
			pending.current = next?.drop ? { id, plan: next } : null;
			const edges = () => [
				{ x: 0, y: 0, w: stageW, h: stageH },
				...neighbours([id]).map((n) => n.rect)
			];
			const snapped: Placement =
				free || next?.drop
					? { rect, guideXs: [], guideYs: [], beside: null }
					: handle
						? { ...snapResizeToPeers(rect, handle, edges(), threshold()), beside: null }
						: settle(rect, [id]);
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
						: floatsAt(snapped)
				);
		},
		[
			monitorForDragRef,
			selectedIdsRef,
			boxOf,
			neighbours,
			settle,
			stageW,
			stageH,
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
			return {
				monitor: { ...s.monitor, floating, root: placeAt(s.monitor.root, drop, lf) },
				selectedId: lf.id
			};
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
					text: next.label ?? inWords({ rect: { ...to, w: 0, h: 0 }, beside: null }, 'Stays here'),
					keys: keysFor(next.keys)
				}
			});
		},
		[plan, floatAt, toCanvas, inWords, keysFor]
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
				if (drop)
					return {
						monitor: { ...s.monitor, root: placeAt(s.monitor.root, drop, node) },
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
			if (next.drop) return { to: next.drop as NewAt, next, at: null };
			const point = toWorld(x, y);
			const placed = { ...dropPlacement(size, point.x, point.y, keys.free ? 1 : 8), ...size };
			const at: Placement = keys.free
				? { rect: placed, guideXs: [], guideYs: [], beside: null }
				: settle(placed, []);
			return { to: at.rect as NewAt, next, at };
		},
		[plan, toWorld, settle]
	);
	const onNewOver = useCallback(
		(size: { w: number; h: number }, x: number, y: number, keys: DragKeys) => {
			const { next, at } = planNew(size, x, y, keys);
			setFeedback({
				...NOTHING,
				...(at && !docksOnly && { guideXs: at.guideXs, guideYs: at.guideYs }),
				line: next.line,
				area: docksOnly ? next.area : (at?.rect ?? next.area),
				hint: {
					...toCanvas(x, y),
					text: next.label ?? inWords(at!, 'Added last'),
					keys: keysFor(next.keys)
				}
			});
		},
		[planNew, toCanvas, docksOnly, inWords, keysFor]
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
