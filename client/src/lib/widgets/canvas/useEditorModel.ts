import { saveSelectionWidget } from './selectionWidget';
import type { ReadSensor } from '../../core/widget';
import { applyWidgetDesign } from './widgetDesign';
import { makeIndependentCopy, unlinkGroup } from './widgetReuse';
import type { Action } from '../../core/editorReducer';
export { COALESCE_MS } from '../../core/editorReducer';
import { prepareEditorAction, type EditorAction } from './editorActions';
import type { EditorGeometry } from './editorOps';
// React adapter for the pure editor reducer: every edit there is. The state itself is useEditorState,
// so an overlay can hold a layout without loading any of this. Fresh identities are prepared before
// dispatch; commit timestamps are supplied here for history coalescing.
import { useCallback, useMemo, useRef, type RefObject } from 'react';
import { useEditorState } from './useEditorState';
import { DEFAULT_MONITOR } from '../../core/layout';
import { fitted } from '../../core/layoutMode';
import type { Leaf, MonitorLayout } from '../../core/layoutTree';
import { collapseContainer } from '../../core/layoutEdit';
import { getTemplate } from '../../core/templates';
import type { LayoutOp } from '../ops';
import type { EditorState } from './types';
import {
	addBeside,
	addContainer,
	addDefParam,
	addWidget,
	alignFloating,
	bulkPatchConfig,
	bulkSetBasis,
	cfgNum,
	clearTokens,
	clearWidgetTokens,
	clone,
	deleteDef,
	defInUse,
	distributeEvenly,
	distributeFloating,
	dock,
	floatingLeafFrom,
	floatNode,
	inMode,
	indent,
	insertTemplate,
	insertWidget,
	lookup,
	makeWidget,
	outdent,
	patchContainerOp,
	duplicate,
	patchFloating,
	placeNew,
	patchGroup,
	patchUnit,
	rand,
	removeById,
	renameDef,
	reorder,
	reparentNode,
	replaceNodeOp,
	resetWidget,
	setBackground,
	setDefCss,
	setDefSize,
	setGridTracks,
	setLeafAlign,
	setLeafBox,
	setNodeBases,
	setNodeBasis,
	pasteNodes,
	setToken,
	setTokens,
	setWidgetToken,
	splitNode,
	ungroupSelected,
	wrapLeafWith,
	type Patch
} from './editorOps';

// Stable public surface: the editor + the co-located tests import these from here (the ops module
// is an implementation detail of the model).
export {
	addWidget,
	addContainer,
	addBeside,
	splitNode,
	patchContainerOp,
	distributeEvenly,
	setGridTracks,
	floatNode,
	defInUse,
	bulkPatchConfig,
	bulkSetBasis,
	setWidgetToken,
	clearWidgetTokens,
	lookup,
	patchFloating,
	DEFAULT_MONITOR
};

export type EditorModel = {
	state: EditorState;
	dispatch: React.Dispatch<EditorAction>;
	// The Inspector/Outline/context-menu funnel: ports the Svelte handleOp switch verbatim.
	handleOp: (op: LayoutOp, geometry?: EditorGeometry) => void;
	// Convenience wrappers the editor calls directly (drag/drop/marquee/keyboard paths). An optional
	// `coalesceKey` folds a same-key burst (typing, key-repeat) into ONE undo step — see recordHistory.
	// mutate + saveLayout. With `on` null the run has settled what it changes to the monitor's mode itself.
	commitOp: (
		run: (s: EditorState) => Patch,
		coalesceKey?: string,
		on?: EditorGeometry | null
	) => void;
	/** Put a saved layout in place of the monitor's. It keeps its own mode. */
	openLayout: (monitor: MonitorLayout) => void;
	/** What is on screen. The stage keeps it up to date, for edits that depend on it. */
	stageRef: RefObject<EditorGeometry | null>;
	mutateNoSave: (run: (s: EditorState) => Patch) => void; // mutate, no save (transient onChange)
};

// Stable, module-level pure helpers the editor's drag/drop/menu closures call directly (they take
// the current state via the commitOp/mutateNoSave run argument, so no React identity churn).
export const editHelpers = {
	rand,
	clone,
	cfgNum,
	wrapLeafWith,
	floatingLeafFrom,
	removeById,
	makeWidget,
	getTemplate,
	setNodeBases, // splitter drag: set both children's fr in one mutateNoSave/commitOp run
	setGridTracks // grid-track splitter drag: set the two tracks' colFr/rowFr weights
};

export type EditorOps = Omit<EditorModel, 'state'>;

/** The edits on an editor state held elsewhere. Stable for as long as `reduce` and `readSensor` are. */
export function useEditorOps(reduce: React.Dispatch<Action>, readSensor?: ReadSensor): EditorOps {
	const dispatch = useCallback(
		(action: EditorAction) => reduce(prepareEditorAction(action)),
		[reduce]
	);

	const stageRef = useRef<EditorGeometry | null>(null);
	// Whatever makes an edit, what it adds or moves keeps to the monitor's mode.
	const commit = useCallback(
		(
			run: (s: EditorState) => Patch,
			coalesceKey?: string,
			on: EditorGeometry | null = stageRef.current
		) =>
			dispatch({
				type: 'op',
				run: on ? (s) => inMode(s, run(s), on) : run,
				commit: true,
				coalesceKey,
				at: Date.now()
			}),
		[dispatch]
	);

	const openLayout = useCallback(
		(monitor: MonitorLayout) => {
			const area = stageRef.current?.bounds;
			commit(
				({ library }) => ({
					monitor: area ? fitted(monitor, { area, library }) : monitor,
					selectedId: null,
					selectedIds: []
				}),
				undefined,
				null
			);
		},
		[commit]
	);

	const mutateNoSave = useCallback(
		(run: (s: EditorState) => Patch) => dispatch({ type: 'op', run, commit: false }),
		[dispatch]
	);

	// The handleOp switch — ported VERBATIM. `break` cases mutate + saveLayout (commit:true);
	// `return` cases (select / editDef / endDefEdit) dispatch dedicated, non-saving actions.
	const handleOp = useCallback(
		(op: LayoutOp, geometry?: EditorGeometry): void => {
			const commitOp = (run: (s: EditorState) => Patch, coalesceKey?: string) =>
				commit(run, coalesceKey, geometry);
			switch (op.op) {
				case 'select':
					dispatch({ type: 'select', id: op.id });
					return; // no save (selection isn't persisted)
				case 'addWidget':
					commitOp((s) => addWidget(s, op.widgetType, geometry));
					return;
				case 'duplicate':
					commitOp((s) => duplicate(s, op.ids, geometry));
					return;
				case 'cut':
					commitOp((s) => {
						const gone = (now: EditorState, id: string) => ({ ...now, ...removeById(now, id) });
						const { monitor } = op.ids.reduce(gone, s);
						return { monitor, selectedId: null };
					});
					return;
				case 'paste':
					commitOp((s) => pasteNodes(s, op.copied, geometry));
					return;
				case 'placeNew':
					commitOp((s) => placeNew(s, op.item, op.to));
					return;
				case 'addContainer':
					commitOp((s) => addContainer(s, op.kind, op.containerId, op.index));
					return;
				case 'distributeEvenly':
					commitOp((s) => distributeEvenly(s, op.containerId));
					return;
				case 'addBeside':
					commitOp((s) => addBeside(s, op.id, op.kind));
					return;
				case 'split':
					commitOp((s) => splitNode(s, op.id, op.dir, op.cellIndex));
					return;
				case 'collapse':
					commitOp((s) => ({
						monitor: { ...s.monitor, root: collapseContainer(s.monitor.root, op.id) },
						selectedId: op.id
					}));
					return;
				case 'remove':
					commitOp((s) => removeById(s, op.id));
					return;
				case 'moveUp':
					commitOp((s) => reorder(s, op.id, -1));
					return;
				case 'moveDown':
					commitOp((s) => reorder(s, op.id, 1));
					return;
				case 'outdent':
					commitOp((s) => outdent(s, op.id));
					return;
				case 'indent':
					commitOp((s) => indent(s, op.id));
					return;
				case 'dock':
					commitOp((s) => dock(s, op.id));
					return;
				case 'float':
					commitOp((s) => floatNode(s, op.id, undefined, geometry?.solved));
					return;
				case 'saveSelectionWidget':
					commitOp((state) =>
						saveSelectionWidget(state, op.ids, `grp-${rand()}`, `def-${rand()}`, geometry?.solved)
					);
					return;
				case 'makeWidget':
					commitOp((s) => makeWidget(s, op.id));
					return;
				case 'makeIndependentCopy':
					commitOp((s) => makeIndependentCopy(s, op.id, `def-${rand()}`));
					return;
				case 'unlink':
					commitOp((s) => unlinkGroup(s, op.id));
					return;
				case 'ungroup':
					commitOp((s) => ungroupSelected(s, op.id, geometry?.solved));
					return;
				case 'insertWidget':
					commitOp((s) => insertWidget(s, op.defId, geometry));
					return;
				case 'insertTemplate':
					commitOp((s) => insertTemplate(s, op.templateId, op.options, geometry));
					return;
				case 'renameDef':
					commitOp((s) => renameDef(s, op.defId, op.name), `renameDef:${op.defId}`);
					return;
				case 'deleteDef':
					commitOp((s) => deleteDef(s, op.defId));
					return;
				case 'addDefParam':
					commitOp((s) => addDefParam(s, op.defId, op.key, op.target));
					return;
				case 'editDef':
					dispatch({ type: 'enterDefEdit', defId: op.defId });
					return; // no save (just a mode switch)
				case 'openPanel': {
					const { id, part } = op;
					const at = geometry?.solved.get(id) ?? { x: 0, y: 0, w: 320, h: 200 };
					const [x, y, w, h] = [at.x, at.y, at.w, at.h].map(Math.round);
					const rect = { x, y, w, h };
					dispatch({ type: 'openPanel', id, part, rect });
					return;
				}
				case 'endDefEdit':
					dispatch({ type: 'endDefEdit' });
					return;
				case 'setDefSize':
					commitOp((s) => setDefSize(s, op.defId, op.w, op.h), `setDefSize:${op.defId}`);
					return;
				case 'patchGroup':
					commitOp(
						(s) => patchGroup(s, op.id, op.patch),
						`patchGroup:${op.id}:${Object.keys(op.patch).join()}`
					);
					return;
				case 'setDefCss':
					commitOp((s) => setDefCss(s, op.defId, op.css));
					return;
				case 'applyWidgetDesign':
					commitOp((state) => applyWidgetDesign(state, op.ids, op.presentation, op.tokens));
					return;
				case 'setToken':
					commitOp((s) => setToken(s, op.key, op.value));
					return;
				case 'setTokens':
					commitOp((s) => setTokens(s, op.tokens), op.coalesce);
					return;
				case 'clearTokens':
					commitOp((s) => clearTokens(s));
					return;
				case 'setMode':
					commitOp((s) => ({ monitor: { ...s.monitor, mode: op.mode } }));
					return;
				case 'setGrid':
					commitOp((s) => ({ monitor: { ...s.monitor, grid: op.grid } }), 'grid');
					return;
				case 'setBackground':
					commitOp((s) => setBackground(s, op.spec), op.burst && `setBackground:${op.burst}`);
					return;
				case 'setWidgetToken':
					commitOp((s) => setWidgetToken(s, op.id, op.key, op.value));
					return;
				case 'clearWidgetTokens':
					commitOp((s) => clearWidgetTokens(s, op.id));
					return;
				case 'patchWidget':
					commitOp((s) => patchUnit(s, op.id, op.patch), op.coalesce);
					return;
				case 'setConfig':
					commitOp(
						(s) => bulkPatchConfig(s, op.key, op.value, new Set([op.id]), readSensor),
						op.coalesce
					);
					return;
				case 'setBasis':
					commitOp((s) => setNodeBasis(s, op.id, op.basis));
					return;
				case 'setLeafAlign':
					commitOp((s) => setLeafAlign(s, op.id, op.halign, op.valign));
					return;
				case 'setLeafBox':
					commitOp((s) => setLeafBox(s, op.id, op.field, op.value));
					return;
				case 'resetWidget':
					commitOp((s) => resetWidget(s, op.id));
					return;
				case 'patchContainer':
					commitOp((s) => patchContainerOp(s, op.id, op.patch));
					return;
				case 'reparent':
					commitOp((s) => reparentNode(s, op.id, op.containerId, op.index));
					return;
				case 'replaceNode':
					commitOp((s) => replaceNodeOp(s, op.id, op.node));
					return;
				case 'alignSelected':
					commitOp((s) => alignFloating(s, op.ids, op.edge));
					return;
				case 'distributeSelected':
					commitOp((s) => distributeFloating(s, op.ids, op.axis));
					return;
			}
		},
		[commit, dispatch, readSensor]
	);

	return useMemo<EditorOps>(
		() => ({ dispatch, handleOp, commitOp: commit, openLayout, mutateNoSave, stageRef }),
		[dispatch, handleOp, commit, openLayout, mutateNoSave]
	);
}

/** An editor with its own state: Studio, which is always one. */
export function useEditorModel(
	studio: boolean,
	seedFloating: Leaf[],
	readSensor?: ReadSensor
): EditorModel {
	const [state, reduce] = useEditorState(studio, seedFloating);
	const ops = useEditorOps(reduce, readSensor);
	return useMemo<EditorModel>(() => ({ state, ...ops }), [state, ops]);
}
