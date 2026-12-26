import { useCallback, useRef, useState, type RefObject } from 'react';
import type { Rect } from '../../core/layout';
import {
	isGroup,
	isLeaf,
	type Group,
	type Leaf,
	type Library,
	type MonitorLayout
} from '../../core/layoutTree';
import { findNode, flowLeaves, moveFloating, removeNode } from '../../core/layoutEdit';
import type { Solved } from '../../core/solve';
import {
	boundsOf,
	snapPlacement,
	snapResizeToPeers,
	usualGap,
	type Neighbour,
	type Placement
} from '../../core/align';
import {
	closestFree,
	moveInCells,
	rectOf,
	sameRect,
	resizeInCells,
	spanOf,
	type Cells,
	type Move
} from '../../core/cells';
import { flowRects, isZone, shiftInCells, withMoves } from '../../core/layoutMode';
import { makeRoom } from '../../core/dragPhysics';
import { nodeName } from '../../core/nodeName';
import { closestSlot, planDrop, type DragKeys, type DropPlan } from '../../core/dropPlan';
import { snap } from '../../core/geometry';
import { dropPlacement } from './dropPlacement';
import { useSlide } from './dragMotion';
import { sendToMonitor, type Sent } from './sendToMonitor';
import type { EditorState } from './types';
import type { EditorModel } from './useEditorModel';
import type { DragChange, FlowDrag } from './useWidgetDrag';
import { floatingLeafFrom, patchFloating, placeAt, type NewAt } from './editorOps';

// How near an edge must come to snap, in screen px, so it feels the same at every zoom.
const SNAP = 6;
// How far neighbours move aside for a drop, in screen px.
const GAP = 6;
const NEW = '__new__';

// Whole sentences, because other languages order the words differently.
const FLOATS_BESIDE = {
	above: 'Floating, {0} px above {1}',
	below: 'Floating, {0} px below {1}',
	'left of': 'Floating, {0} px left of {1}',
	'right of': 'Floating, {0} px right of {1}'
};
/** Where a floating widget is, in words. */
const floatsAt = ({ rect, beside }: Pick<Placement, 'rect' | 'beside'>) =>
	beside
		? FLOATS_BESIDE[beside.side].replace(/\{(\d)\}/g, (_, at) =>
				String(at === '0' ? beside.gap : beside.name)
			)
		: `Floating at ${Math.round(rect.x)}, ${Math.round(rect.y)}`;

/** How far each widget is from where it goes, to show it there before it is. */
const slidesOf = (moves: readonly Move[], from: readonly Move[]) =>
	new Map(
		moves.map(({ id, rect }) => {
			const was = from.find((move) => move.id === id)!.rect;
			return [id, { x: rect.x - was.x, y: rect.y - was.y }];
		})
	);
const placeInCells = (rect: Rect, cells: Cells) => {
	const { col, row } = spanOf(rect, cells);
	return `Column ${col + 1}, row ${row + 1}`;
};
const sizeInCells = (rect: Rect, cells: Cells) => {
	const { w, h } = spanOf(rect, cells);
	return `${w} × ${h} ${w * h === 1 ? 'cell' : 'cells'}`;
};

export type DragHint = { x: number; y: number; text: string; keys: DropPlan['keys'] };
/** Another monitor beside this one. */
export type Beside = {
	key: string;
	name: string;
	/** Its box, seen from the corner of the open one and in the px of that. */
	rect: Rect;
	/** How large its own px are there. */
	scale: number;
	boxes: () => Solved;
};
type Feedback = {
	guideXs: number[];
	guideYs: number[];
	line: Rect | null;
	area: Rect | null;
	/** In grid mode: the cells around this light up. */
	near: Rect | null;
	/** The other monitor that this goes to. */
	over: string | null;
	hint: DragHint | null;
};
const NOTHING: Feedback = {
	guideXs: [],
	guideYs: [],
	line: null,
	area: null,
	near: null,
	over: null,
	hint: null
};
const NONE: readonly Beside[] = [];
const HERE = new Map<string, { x: number; y: number }>();

type Options = {
	solvedRef: RefObject<Solved>;
	monitorForDragRef: RefObject<MonitorLayout>;
	selectedIdsRef: RefObject<string[]>;
	/** The monitor, or the custom widget being designed: its edges and centre are guides too. */
	stage: { w: number; h: number };
	/** A custom widget or panel is open: nothing floats in it. */
	docksOnly: boolean;
	/** In grid mode, the cells that widgets keep to. */
	cells: Cells | null;
	library?: Library;
	/** Holds every widget's element, for the motion while dragging. */
	worldRef: RefObject<HTMLElement | null>;
	zoom: number;
	toWorld: (x: number, y: number) => { x: number; y: number };
	toCanvas: (x: number, y: number) => { x: number; y: number };
	floatingGroupBox: (leaf: Leaf) => Rect;
	translateSelectedFloating: (dx: number, dy: number) => void;
	stateRef: RefObject<EditorState>;
	beside?: readonly Beside[];
	/** Open another monitor, and select these there. */
	follow?: (key: string, ids: string[]) => void;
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
	cells,
	library,
	worldRef,
	zoom,
	toWorld,
	toCanvas,
	floatingGroupBox,
	translateSelectedFloating,
	stateRef,
	beside = NONE,
	follow,
	commitOp,
	mutateNoSave
}: Options) {
	const [feedback, setFeedback] = useState(NOTHING);
	// Read between the last move and the release, before React has rendered again.
	const pending = useRef<{ id: string; plan: DropPlan } | null>(null);
	const before = useRef<MonitorLayout | null>(null);
	/** In grid mode, where letting go now puts things. */
	const moves = useRef<Move[] | null>(null);
	/** Over another monitor: what letting go now does. */
	const crossing = useRef<{ key: string; sent: Sent; moved: string[] } | null>(null);
	const { w: stageW, h: stageH } = stage;
	const { part, slide, stretch } = useSlide(worldRef, zoom);

	const clear = useCallback(
		(ids?: readonly string[]) => {
			slide(ids);
			crossing.current = null;
			pending.current = null;
			before.current = null;
			moves.current = null;
			// A new object, so this always renders: the slide starts in that render.
			setFeedback({ ...NOTHING });
		},
		[slide]
	);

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
			const point = toWorld(x, y);
			const all = solvedRef.current;
			// Where nothing floats, the closest widget takes what is dropped on a bare spot.
			let next = planDrop(mon, all, point, id, docksOnly ? { ...keys, free: false } : keys);
			if (docksOnly && !next.drop && !next.stays) {
				const slot = closestSlot(mon.root, all, point, id);
				if (slot) next = planDrop(mon, all, slot, id, { ...keys, free: false });
			}
			// Where it already is needs no gap.
			part(makeRoom(mon.root, next.stays ? null : next.drop, id, GAP / zoom));
			return next;
		},
		[monitorForDragRef, solvedRef, toWorld, part, zoom, docksOnly]
	);

	/** The cells something free would land in, near `rect`. */
	const cellsNear = useCallback(
		(rect: Rect, grid: Cells, without?: string): Rect => {
			const mon = monitorForDragRef.current;
			const flow = flowRects(
				without ? { ...mon, root: removeNode(mon.root, without) } : mon,
				solvedRef.current
			);
			const taken = [...flow, ...mon.floating.filter((l) => !isZone(l)).map(boxOf)];
			return rectOf(closestFree(spanOf(rect, grid), taken, grid), grid);
		},
		[monitorForDragRef, solvedRef, boxOf]
	);

	// Something on the floating layer moved or resized in grid mode. What is moved follows the pointer and
	// the cells it would take light up; a resize goes from cell to cell.
	const onCells = useCallback(
		({ id, rect, handle, at }: DragChange, start: MonitorLayout, grid: Cells) => {
			const from = boxOf(start.floating.find((l) => l.id === id)!);
			const others = start.floating
				.filter((l) => l.id !== id && !isZone(l))
				.map((l) => ({ id: l.id, rect: boxOf(l) }));
			const fixed = flowRects(start, solvedRef.current);
			const show = (area: Rect | null, text: string, near = area) =>
				setFeedback({
					...NOTHING,
					area,
					near,
					hint: at ? { ...toCanvas(at.x, at.y), text, keys: [] } : null
				});
			const selected = selectedIdsRef.current;
			if (handle) {
				const taken = [...fixed, ...others.map((other) => other.rect)];
				const next = resizeInCells(from, rect, handle, taken, grid);
				const was = moves.current?.[0].rect ?? from;
				if (!sameRect(was, next)) stretch(id, was, next);
				moves.current = [{ id, rect: next }];
				mutateNoSave(() => ({ monitor: withMoves(start, [{ id, rect: next }]) }));
				show(null, sizeInCells(next, grid), next);
			} else if (selected.length > 1 && selected.includes(id)) {
				const dx = rect.x - from.x;
				const dy = rect.y - from.y;
				const across = Math.round(dx / (grid.w + grid.gap));
				const down = Math.round(dy / (grid.h + grid.gap));
				const measured = { boxes: solvedRef.current, library };
				const next = shiftInCells(start, selected, across, down, grid, measured);
				moves.current = next ?? [];
				mutateNoSave(() => ({ monitor: moveFloating(start, selected, dx, dy) }));
				show(
					next && boundsOf(next.map((move) => move.rect)),
					next ? `${next.length} widgets` : 'No room here'
				);
			} else {
				const next = moveInCells({ id, rect: from }, rect, others, fixed, grid);
				moves.current = next.moves;
				part(slidesOf(next.moves.slice(1), others));
				mutateNoSave(() => ({ monitor: withMoves(start, [{ id, rect }]) }));
				const name = (other: string) => nodeName(start.floating.find((l) => l.id === other)!);
				const target = next.moves[0].rect;
				const aside = next.moves.slice(1);
				const where = placeInCells(target, grid);
				show(
					target,
					next.swaps
						? `Swaps with ${name(next.swaps)}`
						: aside.length
							? `${where}, moves ${aside.length === 1 ? name(aside[0].id) : `${aside.length} widgets`} aside`
							: where
				);
			}
		},
		[boxOf, solvedRef, library, toCanvas, selectedIdsRef, mutateNoSave, part, stretch]
	);

	const besideAt = useCallback(
		(x: number, y: number): Beside | null => {
			const p = toWorld(x, y);
			const within = ({ x: left, y: top, w, h }: Rect) =>
				p.x >= left && p.y >= top && p.x < left + w && p.y < top + h;
			if (within({ x: 0, y: 0, w: stageW, h: stageH })) return null;
			return beside.find(({ rect }) => within(rect)) ?? null;
		},
		[beside, toWorld, stageW, stageH]
	);
	/** Show where these land on another monitor. False when nothing can go there. */
	const cross = useCallback(
		(to: Beside, going: { id: string; rect: Rect }[], at: { x: number; y: number }): boolean => {
			const { scale } = to;
			const { x, y, w, h } = to.rect;
			const sent = sendToMonitor(
				stateRef.current,
				going.map(({ id, rect }) => ({
					id,
					rect: { ...rect, x: (rect.x - x) / scale, y: (rect.y - y) / scale }
				})),
				{ key: to.key, area: { x: 0, y: 0, w: w / scale, h: h / scale }, boxes: to.boxes() }
			);
			if (!sent) return false;
			part(HERE);
			pending.current = null;
			moves.current = null;
			crossing.current = { key: to.key, sent, moved: going.map(({ id }) => id) };
			const { area } = sent;
			setFeedback({
				...NOTHING,
				area: area && {
					x: area.x * scale + x,
					y: area.y * scale + y,
					w: area.w * scale,
					h: area.h * scale
				},
				over: to.key,
				hint: { ...toCanvas(at.x, at.y), text: `Moves to ${to.name}`, keys: [] }
			});
			return true;
		},
		[stateRef, part, toCanvas]
	);
	const land = useCallback((): boolean => {
		const to = crossing.current;
		if (!to) return false;
		clear(to.moved);
		const { monitor, others, ids } = to.sent;
		commitOp(() => ({ monitor, others }));
		follow?.(to.key, ids);
		return true;
	}, [clear, commitOp, follow]);

	// Something on the floating layer moved or resized.
	const onChange = useCallback(
		(change: DragChange) => {
			const { id, rect, handle, at } = change;
			const mon = monitorForDragRef.current;
			before.current ??= mon;
			const lf = mon.floating.find((l) => l.id === id);
			if (!lf) return;
			const selected = selectedIdsRef.current;
			const together = !handle && selected.length > 1 && selected.includes(id);
			const zone = isZone(lf) && !together;
			const start = before.current;
			const to = at && !handle ? besideAt(at.x, at.y) : null;
			crossing.current = null;
			if (to) {
				// It follows the pointer there; what it would snap to is on this side.
				const from = boxOf(start.floating.find((l) => l.id === id)!);
				const dx = rect.x - from.x;
				const dy = rect.y - from.y;
				const going = start.floating
					.filter((l) => (together ? selected.includes(l.id) : l.id === id))
					.map((l) => ({ id: l.id, rect: boxOf(l) }))
					.map((move) => ({
						...move,
						rect: { ...move.rect, x: move.rect.x + dx, y: move.rect.y + dy }
					}));
				mutateNoSave(() => ({ monitor: withMoves(start, going) }));
				if (cross(to, going, at!)) return;
			}
			if (cells && !zone) {
				onCells(change, before.current, cells);
				return;
			}
			const free = at?.free ?? false;
			const show = (next: Partial<Feedback>, text: string, keys: DropPlan['keys'] = []) =>
				setFeedback({
					...NOTHING,
					...next,
					hint: at ? { ...toCanvas(at.x, at.y), text, keys } : null
				});
			if (together) {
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

			// Only in free mode does a zone go in a row or column.
			const docks = !zone || !(cells || docksOnly);
			const next = !handle && at && docks ? plan(id, at.x, at.y, at) : null;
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
			mutateNoSave,
			cells,
			docksOnly,
			onCells,
			besideAt,
			cross
		]
	);

	const onCommit = useCallback(() => {
		if (land()) return;
		const landing = pending.current;
		const start = before.current;
		const landed = moves.current;
		clear();
		/** Back where it began: nothing to undo. */
		const unmoved = ({ root, floating }: MonitorLayout) =>
			start !== null &&
			root === start.root &&
			floating.length === start.floating.length &&
			floating.every((l, i) => {
				const was = start.floating[i];
				return l.id === was.id && sameRect(boxOf(l), boxOf(was));
			});
		if (landed && start) {
			slide();
			const end = withMoves(start, landed);
			if (unmoved(end)) mutateNoSave(() => ({ monitor: start }));
			else commitOp(() => ({ monitor: end }));
			return;
		}
		commitOp((s) => {
			const lf = landing && s.monitor.floating.find((l) => l.id === landing.id);
			const drop = landing?.plan.drop;
			// It floats: save what the drag applied.
			if (!lf || !drop) return start && unmoved(s.monitor) ? { monitor: start } : {};
			const floating = s.monitor.floating.filter((l) => l.id !== lf.id);
			return {
				monitor: { ...s.monitor, floating, root: placeAt(s.monitor.root, drop, lf) },
				selectedId: lf.id
			};
		});
	}, [commitOp, mutateNoSave, clear, slide, boxOf, land]);

	const onCancel = useCallback(
		({ commit }: { commit: boolean }) => {
			if (commit) return onCommit();
			const start = before.current;
			clear();
			if (start) mutateNoSave(() => ({ monitor: start }));
		},
		[clear, onCommit, mutateNoSave]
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
			const to = floatAt(e);
			const box = solvedRef.current.get(e.id);
			const there = box && besideAt(e.x, e.y);
			crossing.current = null;
			if (there && cross(there, [{ id: e.id, rect: { ...box, ...to } }], e)) return;
			const next = plan(e.id, e.x, e.y, e);
			if (cells && box && !next.label) {
				const target = cellsNear({ ...box, ...to }, cells, e.id);
				const text = placeInCells(target, cells);
				setFeedback({
					...NOTHING,
					area: target,
					near: target,
					hint: { ...toCanvas(e.x, e.y), text, keys: [] }
				});
				return;
			}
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
		[plan, floatAt, toCanvas, inWords, keysFor, solvedRef, cells, cellsNear, besideAt, cross]
	);

	const onDrop = useCallback(
		(e: FlowDrag) => {
			if (land()) return;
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
		[plan, floatAt, solvedRef, commitOp, clear, land]
	);

	// Something new, dragged in from the catalog. Returns where it would land.
	const planNew = useCallback(
		(size: { w: number; h: number }, x: number, y: number, keys: DragKeys) => {
			const next = plan(NEW, x, y, keys);
			if (next.drop) return { to: next.drop as NewAt, next, at: null };
			const point = toWorld(x, y);
			const placed = { ...dropPlacement(size, point.x, point.y, keys.free ? 1 : 8), ...size };
			// Dropped beside the screen, it goes to the edge of it.
			if (point.x < 0 || point.x > stageW)
				placed.x = point.x < 0 ? 0 : Math.max(0, stageW - size.w);
			if (point.y < 0 || point.y > stageH)
				placed.y = point.y < 0 ? 0 : Math.max(0, stageH - size.h);
			if (cells) {
				const rect = cellsNear(placed, cells);
				return { to: rect as NewAt, next, at: { rect, guideXs: [], guideYs: [], beside: null } };
			}
			const at: Placement = keys.free
				? { rect: placed, guideXs: [], guideYs: [], beside: null }
				: settle(placed, []);
			return { to: at.rect as NewAt, next, at };
		},
		[plan, toWorld, settle, cells, cellsNear, stageW, stageH]
	);
	const onNewOver = useCallback(
		(size: { w: number; h: number }, x: number, y: number, keys: DragKeys) => {
			const { next, at } = planNew(size, x, y, keys);
			setFeedback({
				...NOTHING,
				...(at && !docksOnly && { guideXs: at.guideXs, guideYs: at.guideYs }),
				line: next.line,
				area: docksOnly ? next.area : (at?.rect ?? next.area),
				near: cells && at ? at.rect : null,
				hint: {
					...toCanvas(x, y),
					text: next.label ?? (cells ? placeInCells(at!.rect, cells) : inWords(at!, 'Added last')),
					keys: keysFor(next.keys)
				}
			});
		},
		[planNew, toCanvas, docksOnly, inWords, keysFor, cells]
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
		besideAt,
		slide,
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
