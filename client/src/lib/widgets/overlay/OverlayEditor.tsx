// Editing right on the desktop: the outline and the properties float over the widgets, and every change is
// saved as it is made. Loaded by Overlay when edit mode is first switched on; it draws nothing while that
// is off.
import { modeOf } from '../../core/layoutMode';
import {
	lazy,
	Suspense,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	type RefObject
} from 'react';
import { useEditExitKeys } from '../../appUpdate';
import { anyAppKeys, keys } from '../../keyNames';
import { formatTrigger, type ControlOverrides } from '../../core/controls';
import type { Action as EditorAction } from '../../core/editorReducer';
import type { Rect } from '../../core/layout';
import type { TelemetryHub } from '../../core/telemetry';
import { Action } from '../../studio/kit';
import ModeChoice from '../../studio/ModeChoice';
import ContextMenu from '../canvas/ContextMenu';
import DefBanner from '../canvas/DefBanner';
import CellGrid from '../canvas/CellGrid';
import DragHint from '../canvas/DragHint';
import { focusCatalogSearch } from '../canvas/focusCatalog';
import LayoutReadStatus from '../canvas/LayoutReadStatus';
import PropertiesPanel from '../canvas/PropertiesPanel';
import { monitorChanged } from '../../core/editorMode';
import type { EditorState } from '../canvas/types';
import { useEditorOps } from '../canvas/useEditorModel';
import type { LayoutDocument } from '../canvas/useLayoutDocument';
import { useLayoutDraft } from '../canvas/useLayoutDraft';
import { useStageEditor } from '../canvas/useStageEditor';
import { paletteItems } from '../registry';
import type { StageLayout } from '../stage/useStageLayout';
import type { EditingSurface } from './Overlay';

const Outline = lazy(() => import('../Outline'));

const UNDO_KEYS = formatTrigger({ type: 'key', key: 'z', ctrl: true });

type Props = {
	/** Edit mode is on. */
	active: boolean;
	hub: TelemetryHub;
	monitorKey: string;
	state: EditorState;
	dispatch: React.Dispatch<EditorAction>;
	document: LayoutDocument;
	layout: StageLayout;
	workArea: Rect;
	surfaceRef: RefObject<HTMLDivElement | null>;
	worldRef: RefObject<HTMLDivElement | null>;
	overrides: () => ControlOverrides;
	developer: boolean;
	/** Set to what writes a pending edit at once. */
	flushRef: RefObject<() => Promise<unknown>>;
	/** Called with what the overlay's stage and surface need, or null when there is nothing to edit. */
	onSurface: (next: EditingSurface | null) => void;
};

export default function OverlayEditor(props: Props) {
	const { active, hub, monitorKey, state, layout, surfaceRef, onSurface, flushRef } = props;
	const { monitor, library, selectedId, savedBaseline } = state;
	const { layoutReadFailed, retryLayout, monitorRef, stateRef } = props.document;
	const readSensor = useCallback((id: string) => hub.sensor(id).getSnapshot().value, [hub]);
	const ops = useEditorOps(props.dispatch, readSensor);
	const { dispatch } = ops;

	// There is no Save here, so a write that fails has to say so: once, until one succeeds again.
	const failed = useRef(false);
	const { flushPreviewWrite, revertDraftToDisk } = useLayoutDraft(
		state,
		monitorKey,
		dispatch,
		props.document,
		(ok) => {
			const news = !ok && !failed.current;
			failed.current = !ok;
			if (news)
				window.alert(
					'Could not save the layout to disk — your changes are NOT saved. ' +
						'Check that widgets.json is writable, then try again.'
				);
		}
	);
	useEffect(() => {
		flushRef.current = flushPreviewWrite;
	}, [flushRef, flushPreviewWrite]);

	const { innerWidth: w, innerHeight: h } = window;
	const size = useMemo(() => ({ w, h }), [w, h]);
	// The cells of a grid are those of the whole screen, as in Studio, wherever the Dock is.
	const screen = useMemo(() => ({ x: 0, y: 0, w, h }), [w, h]);
	const editor = useStageEditor({
		studio: false,
		active,
		state,
		ops,
		monitorRef,
		stateRef,
		monitorKey,
		layout,
		surfaceRef,
		worldRef: props.worldRef,
		size,
		workArea: screen,
		overrides: props.overrides
	});
	const { editing, handleOp, pointer, drag, editingDefId, panel, defs, clearSelection } = editor;
	const { onCanvasMouseDown } = pointer;
	const { onSurfaceContextMenu, setMenu } = editor;
	const onMouseDown = useStable(onCanvasMouseDown);
	const surface = useMemo(
		() => ({ onMouseDown, onContextMenu: onSurfaceContextMenu }),
		[onMouseDown, onSurfaceContextMenu]
	);
	useLayoutEffect(() => {
		onSurface(editing && { editing, surface });
	}, [editing, surface, onSurface]);
	useLayoutEffect(() => () => onSurface(null), [onSurface]);

	// Leaving edit mode brings the desktop back, rather than the parts of the one widget that was open.
	const { foldOpenDef } = defs;
	useEffect(() => {
		if (active) return;
		setMenu(null);
		if (editingDefId || panel) foldOpenDef();
	}, [active, editingDefId, panel, foldOpenDef, setMenu]);
	// Back from a custom widget, select the copy it was opened from.
	const origin = useRef(selectedId);
	useEffect(() => {
		if (!editingDefId) origin.current = selectedId;
	}, [editingDefId, selectedId]);
	const finishWidget = () => {
		const id = origin.current;
		foldOpenDef();
		if (id) dispatch({ type: 'select', id });
	};

	const exitKeys = useEditExitKeys(active);
	const paletteTypes = useMemo(() => paletteItems(), []);
	const [addRequest, setAddRequest] = useState(0);
	const openCatalog = useCallback(() => {
		// The properties of several widgets take the catalog's place.
		if (stateRef.current.selectedIds.length > 1) clearSelection();
		setAddRequest((n) => n + 1);
		focusCatalogSearch();
	}, [stateRef, clearSelection]);
	const revert = async () => {
		if (
			!window.confirm(
				'Restore the layout as it was when you entered edit mode? Edits made since then are discarded.'
			)
		)
			return;
		if (!(await revertDraftToDisk())) return;
		clearSelection();
		dispatch({ type: 'resetHistory' });
	};

	if (!active) return null;
	const def = library?.defs.find((d) => d.id === editingDefId);
	const { marquee } = pointer;
	return (
		<>
			{layoutReadFailed && (
				<LayoutReadStatus loaded={!!savedBaseline} onRetry={() => void retryLayout()} />
			)}
			{editor.cells && <CellGrid cells={editor.cells} busy={!!drag.hint} near={drag.near} />}
			{marquee && (
				<div
					className="marquee"
					style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }}
				/>
			)}
			{drag.hint && <DragHint {...drag.hint} />}
			{panel && (
				<DefBanner doing="Editing" name={panel.name} size={panel.rect}>
					<Action onClick={foldOpenDef}>Done</Action>
				</DefBanner>
			)}
			{editingDefId && (
				<DefBanner doing="Editing" name={def?.name ?? editingDefId} size={def?.size ?? size}>
					<Action tone="quiet" onClick={finishWidget}>
						Back to layout
					</Action>
					<Action onClick={finishWidget}>Done</Action>
				</DefBanner>
			)}
			<div className="st overlay-powerbar" aria-label="Edit mode shortcuts">
				<span>Editing {monitorKey}</span>
				{state.mode.kind === 'layout' && !panel && (
					<ModeChoice
						mode={modeOf(monitor)}
						onChange={(mode) => handleOp({ op: 'setMode', mode })}
					/>
				)}
				<span className="st-mute">{UNDO_KEYS} undo</span>
				<span className="st-mute">Del remove</span>
				<span className="st-mute">
					{exitKeys === 'Ctrl+E' ? keys(exitKeys) : anyAppKeys(exitKeys)} exit
				</span>
				{savedBaseline && monitorChanged(state, savedBaseline.monitor) && (
					<Action
						title="Go back to how this looked when you started editing"
						onClick={() => void revert()}
					>
						Revert
					</Action>
				)}
			</div>
			<Suspense fallback={null}>
				<div className="st st-float st-float-left">
					<Outline
						showIds={props.developer}
						root={monitor.root}
						mode={state.mode.kind === 'layout' ? modeOf(monitor) : 'free'}
						floating={monitor.floating}
						selectedId={selectedId}
						selected={editor.selected}
						hoverId={editor.hoverId}
						onHover={editor.setHoverId}
						onOp={handleOp}
						onNodeContextMenu={({ id, x, y }) => editor.openMenu(id, { x, y })}
					/>
				</div>
			</Suspense>
			<PropertiesPanel
				state={state}
				solved={layout.solved}
				hub={hub}
				paletteTypes={paletteTypes}
				monitorName={monitorKey}
				floatingIds={editor.floatingIds}
				cells={editor.cells}
				grid={editor.grid}
				developer={props.developer}
				addTarget={editor.addTarget}
				addRequest={addRequest}
				dispatch={dispatch}
				commitOp={ops.commitOp}
				onOp={handleOp}
				onDelete={editor.deleteSelected}
				onAdd={openCatalog}
			/>
			<ContextMenu
				target={editor.menu}
				onTarget={setMenu}
				monitor={monitor}
				selected={editor.selected}
				clipboard={editor}
				floatingIds={editor.floatingIds}
				developer={props.developer}
				nested={state.mode.kind !== 'layout'}
				onOp={handleOp}
				onAdd={openCatalog}
			/>
		</>
	);
}

/** One identity for a handler that changes with every render. */
function useStable<T extends (...args: never[]) => void>(handler: T): T {
	const ref = useRef(handler);
	useLayoutEffect(() => {
		ref.current = handler;
	});
	return useCallback((...args: Parameters<T>) => ref.current(...args), []) as T;
}
