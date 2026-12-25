// Def editor (widget designer) entry points: every "open a widget in the
// designer" path folds any open def first (foldOpenDef) so the reducer's re-entry guard never
// blocks switching widgets from the list while one is already open. The def-edit MODE itself
// (enterDefEdit / endDefEdit / preview) lives in the editor model's reducer — this hook is just
// the studio-bar/list-side wrappers plus the rename op + the delete confirm around handleOp.
import { useCallback, useEffect, useRef } from 'react';
import { openPanel } from '../../core/editorMode';
import type { LayoutOp } from '../ops';
import { defInUse, type EditorModel } from './useEditorModel';
import type { EditorState } from './types';
import type { MonitorLayout } from '../../core/layoutTree';
import { decodeLayoutDocument } from '../../core/layoutDocument';
import { loadLayoutRaw } from '../../bridge/layouts';

// The layout's OTHER monitors live only in widgets.json (the editor holds just the current one), so
// the delete guard reads their saved records. The current monitor's record is skipped: the live
// editor state supersedes it. An unreadable/absent file has no other monitors to protect.
async function savedMonitorsBesides(myMonitor: string): Promise<MonitorLayout[]> {
	const decoded = decodeLayoutDocument(await loadLayoutRaw(true));
	// No file yet: nothing else can use the def. An unreadable/corrupt one can't vouch for that.
	if (decoded.kind === 'corrupt') throw new Error('saved layout is unreadable');
	if (decoded.kind !== 'valid') return [];
	return Object.entries(decoded.layout.monitors)
		.filter(([key]) => key !== myMonitor)
		.map(([, monitor]) => monitor);
}

type Deps = {
	editingDefId: string | null;
	previewing: boolean;
	/** The editor's live-state mirror (deleteWidget's in-use check reads it synchronously). */
	stateRef: React.RefObject<EditorState>;
	dispatch: EditorModel['dispatch'];
	handleOp: (op: LayoutOp) => void;
	/** The studio's monitor key. When given, deleting checks the other monitors' saved layouts too. */
	myMonitor?: string;
};

export type DefEditor = {
	/** Fold any open def: a read-only preview is discarded; a real def edit is folded back. */
	foldOpenDef: () => void;
	startNewWidget: () => void;
	newFromWidget: (type: string) => void;
	openExistingDef: (defId: string) => void;
	cloneDefToEdit: (defId: string) => void;
	newFromTemplate: (templateId: string) => void;
	/** Clicking a template only PREVIEWS it (read-only); Clone (or the banner) clones it. */
	previewTemplate: (templateId: string) => void;
	clonePreview: () => void;
	closePreview: () => void;
	/** Rename a custom widget. The name comes from the list's inline field (no prompt); blank is a no-op. */
	renameWidget: (defId: string, name: string) => void;
	deleteWidget: (defId: string, name: string) => void;
};

export function useDefEditor({
	editingDefId,
	previewing,
	stateRef,
	dispatch,
	handleOp,
	myMonitor
}: Deps): DefEditor {
	// Latest values for the stable callbacks (read in event handlers — no stale closure). Mirrored in
	// a commit effect (not during render); the callbacks only read these later, from user actions.
	const editingDefIdRef = useRef(editingDefId);
	const previewingRef = useRef(previewing);
	useEffect(() => {
		editingDefIdRef.current = editingDefId;
		previewingRef.current = previewing;
	});

	const foldOpenDef = useCallback(() => {
		// A read-only preview is discarded (endPreview); a real def edit is folded back (endDefEdit).
		if (previewingRef.current) dispatch({ type: 'endPreview' });
		else if (editingDefIdRef.current != null || openPanel(stateRef.current.mode))
			dispatch({ type: 'endDefEdit' });
	}, [dispatch, stateRef]);
	// Create a brand-new empty def + a floating instance, then enter the def editor (one dispatch).
	const startNewWidget = useCallback(() => {
		foldOpenDef();
		dispatch({ type: 'newWidget' });
	}, [foldOpenDef, dispatch]);
	const newFromWidget = useCallback(
		(widgetType: string) => {
			foldOpenDef();
			dispatch({ type: 'newFromWidget', widgetType });
		},
		[foldOpenDef, dispatch]
	);
	const openExistingDef = useCallback(
		(defId: string) => {
			if (!defId) return;
			foldOpenDef();
			dispatch({ type: 'enterDefEdit', defId });
		},
		[foldOpenDef, dispatch]
	);
	const cloneDefToEdit = useCallback(
		(defId: string) => {
			foldOpenDef();
			dispatch({ type: 'cloneDef', defId });
		},
		[foldOpenDef, dispatch]
	);
	const newFromTemplate = useCallback(
		(templateId: string) => {
			foldOpenDef();
			dispatch({ type: 'newFromTemplate', templateId });
		},
		[foldOpenDef, dispatch]
	);
	// Clicking a template only PREVIEWS it (read-only); the Clone button (or the banner) clones it.
	const previewTemplate = useCallback(
		(templateId: string) => {
			foldOpenDef();
			dispatch({ type: 'previewTemplate', templateId });
		},
		[foldOpenDef, dispatch]
	);
	const clonePreview = useCallback(() => dispatch({ type: 'clonePreview' }), [dispatch]);
	const closePreview = useCallback(() => dispatch({ type: 'endPreview' }), [dispatch]);
	// Rename a custom widget (the name arrives from DesignerListPanel's inline field). Works on any
	// def, including the one being designed — the name lives in the library, so renaming mid-edit
	// just updates it (the banner reflects it live). Blank / whitespace is a no-op.
	const renameWidget = useCallback(
		(defId: string, name: string) => {
			const trimmed = name.trim();
			if (trimmed) handleOp({ op: 'renameDef', defId, name: trimmed });
		},
		[handleOp]
	);
	// Delete a custom widget from My widgets. A def placed on a layout can't be deleted (it would
	// orphan the copies) — tell the user instead of silently no-op'ing. If it's the one being
	// designed, fold the def edit first so deleteDef isn't blocked. Destructive → keeps confirm().
	// "Placed" covers other monitors (saved records), queued moves and other defs nesting it.
	const deleteWidget = useCallback(
		(defId: string, name: string) => {
			const decide = (otherMonitors: MonitorLayout[]) => {
				if (defInUse(stateRef.current, defId, otherMonitors)) {
					window.alert(`“${name}” is placed on a layout — remove those copies before deleting it.`);
					return;
				}
				if (!window.confirm(`Delete the custom widget “${name}” from My widgets?`)) return;
				if (defId === editingDefIdRef.current) foldOpenDef();
				handleOp({ op: 'deleteDef', defId });
			};
			if (myMonitor === undefined) decide([]);
			else
				void savedMonitorsBesides(myMonitor).then(decide, () =>
					// Can't tell whether other monitors still use it: refuse rather than orphan them.
					window.alert(`Could not read the saved layout to check where “${name}” is used.`)
				);
		},
		[stateRef, foldOpenDef, handleOp, myMonitor]
	);

	return {
		foldOpenDef,
		startNewWidget,
		newFromWidget,
		openExistingDef,
		cloneDefToEdit,
		newFromTemplate,
		previewTemplate,
		clonePreview,
		closePreview,
		renameWidget,
		deleteWidget
	};
}
