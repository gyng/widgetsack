// Editing on the stage, the same for Studio and for an overlay's edit mode: selecting, dragging, the
// marquee, the keyboard, the context menu and the widget designer's entry points. It turns gestures into
// operations on the editor model and hands the stage its `editing` props; what surrounds the stage is up
// to its owner.
import { sameContent } from '../../core/monitors';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { definitionBaseline, editingDefinitionId, openPanel } from '../../core/editorMode';
import type { ControlOverrides } from '../../core/controls';
import { usualGrid } from '../../core/cells';
import { cellsFor, modeOf, shiftInCells, withMoves } from '../../core/layoutMode';
import type { Rect } from '../../core/layout';
import { findNode, moveFloating, removeNode, stepNode } from '../../core/layoutEdit';
import { isContainer, isGroup, isLeaf, type MonitorLayout } from '../../core/layoutTree';
import type { ContainerBox } from '../../core/solve';
import type { LayoutOp } from '../ops';
import type { StageEditing } from '../stage/Stage';
import type { StageLayout } from '../stage/useStageLayout';
import { keepCopied, readCopied } from './clipboard';
import { copyNodes } from './editorOps';
import { innermostContainerAt } from './containerAt';
import type { MenuTarget } from './ContextMenu';
import { contextMenuAnchor } from './menuPosition';
import { PANEL_SELECTOR } from './stageHit';
import { focusInTextField } from './textFocus';
import type { EditorState } from './types';
import { useCanvasDrag, type Beside } from './useCanvasDrag';
import { useCanvasPointer } from './useCanvasPointer';
import { useDefEditor } from './useDefEditor';
import type { EditorOps } from './useEditorModel';
import { useJustAdded } from './useJustAdded';
import { useKeyboard } from './useKeyboard';
import { useLatest } from './useLatest';
import type { Pan } from './useZoomFit';

/** How the stage is panned and zoomed in its window. An overlay's never is. */
export type Camera = Pan & {
	setPan: React.Dispatch<React.SetStateAction<Pan>>;
	/** The view as it is painted, which React can be a moment behind. */
	now?: () => Pan;
	/** Let go of the canvas at this speed. */
	fling?: (vx: number, vy: number) => void;
};
export const FIXED_CAMERA: Camera = { panX: 0, panY: 0, zoom: 1, setPan: () => undefined };

type Options = {
	studio: boolean;
	/** The stage can be edited now: an overlay's edit mode is on, Studio has loaded. */
	active: boolean;
	/** It shows something read-only. */
	previewing?: boolean;
	/** The stage is what is shown, rather than one of Studio's pages. */
	shown?: boolean;
	/** ...and what is on it can be edited, rather than looked at. */
	editable?: boolean;
	state: EditorState;
	ops: EditorOps;
	/** The latest layout, also between an edit and the render that shows it. */
	monitorRef: RefObject<MonitorLayout>;
	stateRef: RefObject<EditorState>;
	monitorKey: string;
	layout: StageLayout;
	/** The rows, columns and grids that can be right-clicked. An overlay doesn't show them. */
	containers?: readonly ContainerBox[];
	surfaceRef: RefObject<HTMLDivElement | null>;
	worldRef: RefObject<HTMLDivElement | null>;
	/** The size of what is on the stage, whose edges a drag snaps to. */
	size: { w: number; h: number };
	workArea: Rect;
	camera?: Camera;
	/** The other monitors, to drag widgets to. */
	beside?: readonly Beside[];
	/** Open another monitor. False when it cannot be now. */
	openMonitor?: (key: string) => boolean;
	overrides: () => ControlOverrides;
	/** Handle an operation in another way. Return true when it was. */
	intercept?: (op: LayoutOp) => boolean;
	onSelect?: () => void;
	/** Bring what was just added into view. */
	reveal?: (rect: Rect) => void;
	dirty?: boolean;
	keys?: Record<string, () => void>;
	gotoSection?: (index: number) => void;
};

const NO_CONTAINERS: readonly ContainerBox[] = [];
const UNKNOWN_AREA: Rect = { x: 0, y: 0, w: 1920, h: 1080 };

export type StageEditor = ReturnType<typeof useStageEditor>;

/** Changes that move widgets which nobody is holding. */
const SLIDES: ReadonlySet<LayoutOp['op']> = new Set<LayoutOp['op']>([
	'setMode',
	'setGrid',
	'alignSelected',
	'distributeSelected',
	'dock',
	'float',
	'remove',
	'cut',
	'moveUp',
	'moveDown',
	'addWidget'
]);

export function useStageEditor(options: Options) {
	const { studio, active, previewing = false, shown = true, editable = true } = options;
	const { state, ops, monitorRef, stateRef, layout, containers = NO_CONTAINERS } = options;
	const { surfaceRef, worldRef, workArea, camera = FIXED_CAMERA, intercept, onSelect } = options;
	const { dispatch, mutateNoSave, handleOp: dispatchOp } = ops;
	const { solved, renderables, floatingGroupBox } = layout;
	const { monitor, selectedId, selectedIds } = state;
	const editingDefId = editingDefinitionId(state.mode);
	const baseline = definitionBaseline(state.mode);
	const panel = openPanel(state.mode);

	const bounds = workArea.w > 0 && workArea.h > 0 ? workArea : UNKNOWN_AREA;
	const geometry = useMemo(() => ({ solved, bounds }), [solved, bounds]);
	/** The cells that widgets keep to, in grid mode. */
	const cells = useMemo(
		() => (state.mode.kind === 'layout' ? cellsFor(monitor, bounds) : null),
		[monitor, state.mode.kind, bounds]
	);
	/** Set once the drag is: a change that moves things lets them slide there. */
	const slideRef = useRef<() => void>(() => {});
	const handleOp = useCallback(
		(op: LayoutOp) => {
			if (intercept?.(op)) return;
			if (SLIDES.has(op.op)) slideRef.current();
			dispatchOp(op, geometry);
		},
		[intercept, dispatchOp, geometry]
	);
	const { commitOp, stageRef } = ops;
	useLayoutEffect(() => {
		stageRef.current = geometry;
	}, [stageRef, geometry]);

	// --- selection ---------------------------------------------------------------------------------
	const [hoverId, setHoverId] = useState<string | null>(null);
	/** What an action applies to. */
	const targets = useMemo(
		() => (selectedIds.length ? selectedIds : selectedId ? [selectedId] : []),
		[selectedIds, selectedId]
	);
	const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
	const floatingIds = useMemo(
		() => selectedIds.filter((id) => monitor.floating.some((l) => l.id === id)),
		[selectedIds, monitor.floating]
	);
	const setSelection = useCallback(
		(ids: string[], primary: string | null) => dispatch({ type: 'setSelectedIds', ids, primary }),
		[dispatch]
	);
	const clearSelection = useCallback(() => setSelection([], null), [setSelection]);
	const deleteSelected = useCallback(
		() =>
			commitOp((s) => {
				const ids = s.selectedIds.length ? s.selectedIds : s.selectedId ? [s.selectedId] : [];
				if (!ids.length) return {};
				return {
					monitor: {
						...s.monitor,
						floating: s.monitor.floating.filter((l) => !ids.includes(l.id)),
						root: ids.reduce((root, id) => removeNode(root, id), s.monitor.root)
					},
					selectedId: null,
					selectedIds: []
				};
			}),
		[commitOp]
	);
	const copy = useCallback(
		(ids: string[]): boolean => {
			const copied = copyNodes(stateRef.current, ids);
			if (copied) keepCopied(copied);
			return !!copied;
		},
		[stateRef]
	);
	const cut = useCallback(
		(ids: string[]) => {
			if (copy(ids)) handleOp({ op: 'cut', ids });
		},
		[copy, handleOp]
	);
	const paste = useCallback(() => {
		const copied = readCopied();
		if (copied) handleOp({ op: 'paste', copied });
	}, [handleOp]);
	/** The container that new widgets go into, since the last one did. */
	const addTarget = useMemo(() => {
		const node = state.addTarget ? findNode(monitor.root, state.addTarget) : null;
		if (!node || !isContainer(node)) return null;
		const kind = node.kind === 'col' ? 'column' : node.kind;
		return { id: node.id, label: node.id === monitor.root.id ? 'the layout' : kind };
	}, [state.addTarget, monitor.root]);

	const defs = useDefEditor({
		editingDefId,
		previewing,
		stateRef,
		dispatch,
		handleOp,
		myMonitor: options.monitorKey
	});

	// --- latest values for what runs outside a render ----------------------------------------------
	const solvedRef = useLatest(solved);
	const monitorForDragRef = useLatest(monitor);
	const selectedIdsRef = useLatest(selectedIds);
	const cameraRef = useLatest(camera);
	const [menu, setMenu] = useState<MenuTarget | null>(null);
	const live = useLatest({
		active,
		previewing,
		shown,
		editable,
		renderables,
		containers,
		targets,
		menuOpen: menu !== null,
		dirty: options.dirty ?? false,
		inPanel: panel !== null
	});
	const selectAll = useCallback(() => {
		const ids = [...new Set(live.current.renderables.map((r) => r.selectId))];
		if (ids.length) setSelection(ids, ids[ids.length - 1]);
	}, [live, setSelection]);

	// --- dragging ----------------------------------------------------------------------------------
	const toCanvas = useCallback(
		(x: number, y: number) => {
			const at = surfaceRef.current?.getBoundingClientRect();
			return at ? { x: x - at.left, y: y - at.top } : { x, y };
		},
		[surfaceRef]
	);
	const toWorld = useCallback(
		(x: number, y: number) => {
			if (!surfaceRef.current) return { x, y };
			const at = toCanvas(x, y);
			const { panX, panY, zoom } = cameraRef.current.now?.() ?? cameraRef.current;
			return { x: (at.x - panX) / zoom, y: (at.y - panY) / zoom };
		},
		[surfaceRef, toCanvas, cameraRef]
	);
	const translateSelectedFloating = useCallback(
		(dx: number, dy: number) =>
			mutateNoSave((s) => {
				const ids = s.selectedIds.length ? s.selectedIds : s.selectedId ? [s.selectedId] : [];
				return { monitor: moveFloating(s.monitor, ids, dx, dy) };
			}),
		[mutateNoSave]
	);
	const { openMonitor } = options;
	const follow = useCallback(
		(key: string, ids: string[]) => {
			if (openMonitor?.(key)) setSelection(ids, ids[ids.length - 1]);
		},
		[openMonitor, setSelection]
	);
	const drag = useCanvasDrag({
		stateRef,
		beside: state.mode.kind === 'layout' ? options.beside : undefined,
		follow,
		solvedRef,
		monitorForDragRef,
		selectedIdsRef,
		stage: options.size,
		docksOnly: state.mode.kind !== 'layout' || modeOf(monitor) === 'flow',
		cells,
		library: state.library,
		worldRef,
		zoom: camera.zoom,
		toWorld,
		toCanvas,
		floatingGroupBox,
		translateSelectedFloating,
		commitOp,
		mutateNoSave
	});
	const { slide } = drag;
	useLayoutEffect(() => {
		slideRef.current = slide;
	}, [slide]);
	const pointer = useCanvasPointer({
		editMode: active,
		studio,
		overrides: options.overrides,
		spaceDown: () => spaceDownRef.current,
		pan: () => cameraRef.current.now?.() ?? cameraRef.current,
		setPan: camera.setPan,
		fling: camera.fling,
		canvasRef: surfaceRef,
		stageSize: studio ? () => options.size : undefined,
		renderables: () => live.current.renderables,
		selectedIds: () => selectedIdsRef.current,
		setSelection,
		clearSelection
	});

	// --- the context menu --------------------------------------------------------------------------
	const openMenu = useCallback(
		(id: string, at: { x: number; y: number }, cellIndex?: number) =>
			setMenu({ id, ...at, world: toWorld(at.x, at.y), cellIndex }),
		[toWorld]
	);
	const closeMenu = useCallback(() => setMenu(null), []);
	// Moving a widget with the right button ends in a context menu event, on whatever is under the pointer
	// by then. It is swallowed once; where a system sends none, the next task forgets it.
	const swallowMenu = useRef(false);
	const onSuppressContextMenu = useCallback(() => {
		swallowMenu.current = true;
		setTimeout(() => (swallowMenu.current = false), 0);
	}, []);
	const suppressContextMenu = useCallback(() => {
		const swallow = swallowMenu.current;
		swallowMenu.current = false;
		return swallow;
	}, []);
	const onSurfaceContextMenu = useCallback(
		(event: React.MouseEvent) => {
			const now = live.current;
			if (!now.active || now.previewing || !now.editable) return;
			const target = event.target as HTMLElement;
			// A panel's own right-click, such as a text field's, stays the system's.
			if (target.closest(PANEL_SELECTOR)) return;
			event.preventDefault();
			if (suppressContextMenu()) return;
			// From the keyboard there is no pointer position: use the box that has the focus.
			const at = contextMenuAnchor(event, target.getBoundingClientRect());
			const { root } = monitorForDragRef.current;
			openMenu(innermostContainerAt(now.containers, toWorld(at.x, at.y), root.id), at);
		},
		[live, monitorForDragRef, suppressContextMenu, openMenu, toWorld]
	);

	// --- the keyboard ------------------------------------------------------------------------------
	const undo = useCallback(() => {
		if (stateRef.current.undoStack.length) slideRef.current();
		dispatch({ type: 'undo' });
	}, [dispatch, stateRef]);
	const redo = useCallback(() => {
		if (stateRef.current.redoStack.length) slideRef.current();
		dispatch({ type: 'redo' });
	}, [dispatch, stateRef]);
	const { spaceDownRef, spaceDown } = useKeyboard({
		studio,
		ctx: () => {
			const now = live.current;
			return {
				studio,
				editMode: now.active,
				menuOpen: now.menuOpen,
				dirty: now.dirty,
				hasSelection: now.targets.length > 0,
				inPanel: now.inPanel,
				textSelected: !!window.getSelection()?.toString(),
				previewing: now.previewing,
				offStage: !now.shown || !!document.querySelector('[aria-modal="true"]')
			};
		},
		overrides: options.overrides,
		handlers: {
			// Escape closes what is open first. Not while typing: losing the selection would take the field
			// away mid-edit, and a code editor has its own use for the key.
			'studio.closeMenu': () => {
				const popover = document.querySelector<HTMLElement>(':popover-open');
				if (popover) popover.hidePopover();
				else if (live.current.menuOpen) closeMenu();
				else if (focusInTextField()) return;
				else if (live.current.targets.length) clearSelection();
				else if (live.current.inPanel) defs.foldOpenDef();
			},
			'studio.undo': undo,
			'studio.redo': redo,
			'studio.duplicate': () => handleOp({ op: 'duplicate', ids: targets }),
			'studio.delete': deleteSelected,
			'studio.copy': () => void copy(targets),
			'studio.cut': () => cut(targets),
			'studio.paste': paste,
			'studio.selectAll': selectAll,
			...options.keys
		},
		gotoSection: options.gotoSection,
		nudge: (dx, dy) => {
			const ids = live.current.targets;
			const move = (from: MonitorLayout): MonitorLayout => {
				const floats = ids.filter((id) => from.floating.some((l) => l.id === id));
				if (cells && floats.length) {
					const { library } = state;
					const step = [Math.sign(dx), Math.sign(dy)] as const;
					const moves = shiftInCells(from, floats, ...step, cells, { boxes: solved, library });
					return moves ? withMoves(from, moves) : from;
				}
				const floated = moveFloating(from, ids, dx, dy);
				if (floated !== from || ids.length !== 1) return floated;
				const root = stepNode(from.root, ids[0], dx, dy);
				return root === from.root ? from : { ...from, root };
			};
			if (move(monitorRef.current) === monitorRef.current) return;
			// A held arrow key folds into one undo step.
			commitOp((s) => ({ monitor: move(s.monitor) }), `nudge:${ids.join(',')}`);
		}
	});

	useJustAdded({ added: state.justAdded, worldRef, solvedRef, reveal: options.reveal });

	// --- what the stage gets -----------------------------------------------------------------------
	const { onChange, onCommit, onCancel, onDragOver, onDrop } = drag;
	// One group at a time: what is in an open one is edited there, or ungrouped.
	const canOpen = state.mode.kind === 'layout';
	const open = useCallback(
		(id: string, part?: string) => {
			const now = monitorRef.current;
			const node = now.floating.find((l) => l.id === id) ?? findNode(now.root, id);
			if (!node || !isLeaf(node) || !isGroup(node.unit)) return;
			const { def } = node.unit;
			const linked = def && stateRef.current.library?.defs.some((d) => d.id === def);
			handleOp(linked ? { op: 'editDef', defId: def } : { op: 'openPanel', id, part });
		},
		[monitorRef, stateRef, handleOp]
	);
	const callbacks = useMemo(
		(): StageEditing['callbacks'] => ({
			onChange,
			onCommit,
			onCancel,
			onDragOver,
			onDrop,
			onSelect: (e) => {
				onSelect?.();
				dispatch({ type: 'selectClick', ...e });
			},
			onContextMenu: ({ id, x, y }) => openMenu(id, { x, y }),
			onHover: setHoverId,
			onOpen: canOpen ? open : undefined,
			onSuppressContextMenu,
			suppressContextMenu
		}),
		[
			onChange,
			onCommit,
			onCancel,
			onDragOver,
			onDrop,
			onSelect,
			dispatch,
			openMenu,
			open,
			canOpen,
			onSuppressContextMenu,
			suppressContextMenu
		]
	);
	const { guideXs, guideYs, line, area } = drag;
	const marks = useMemo(() => ({ guideXs, guideYs, line, area }), [guideXs, guideYs, line, area]);
	const { zoom } = camera;
	const editing = useMemo(
		(): StageEditing | null =>
			active ? { selectedId, selected, hoverId, scale: zoom, callbacks, marks } : null,
		[active, selectedId, selected, hoverId, zoom, callbacks, marks]
	);

	const defDirty = useMemo(
		() => editingDefId !== null && baseline !== null && !sameContent(monitor, baseline),
		[editingDefId, baseline, monitor]
	);

	return {
		editing,
		cells,
		grid: cells ? (monitor.grid ?? usualGrid(bounds)) : undefined,
		handleOp,
		undo,
		redo,
		/** The custom widget open for editing or preview, and whether it has unsaved changes. */
		editingDefId,
		/** The group whose parts are being edited. */
		panel,
		defDirty,
		defs,
		hoverId,
		setHoverId,
		selected,
		targets,
		floatingIds,
		select: (ids: string[]) => setSelection(ids, ids[ids.length - 1]),
		clearSelection,
		deleteSelected,
		copy,
		cut,
		paste,
		selectAll,
		addTarget,
		drag,
		pointer,
		spaceDown,
		menu,
		setMenu,
		openMenu,
		onSurfaceContextMenu,
		solvedRef,
		live
	};
}
