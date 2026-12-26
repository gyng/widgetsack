// Studio's session on a layout: explicit Save, Cancel, switching monitors, changes from elsewhere, and
// closing. Reading the file is useLayoutDocument; live previews of the draft are useLayoutDraft.
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { desktopMonitor, editedLibrary } from '../../core/editorMode';
import { sameLibrary } from '../../core/layoutChanges';
import { disposalScope } from '../../core/disposalScope';
import { monitorHasWidgets } from '../../core/layoutTree';
import { changedMonitors, sameContent } from '../../core/monitors';
import {
	onStudioCloseRequested,
	mainWindowExists,
	reconcileOverlays,
	recreateMain
} from '../../overlay';
import { writeStudioMonitor } from './studioMonitorPref';
import { decideExternalChange } from './externalChange';
import { readMonitors, useLayoutDocument } from './useLayoutDocument';
import { useLayoutDraft } from './useLayoutDraft';
import type { EditorState } from './types';
import type { EditorModel } from './useEditorModel';

type LayoutSessionOptions = {
	state: EditorState;
	myMonitor: string;
	dispatch: EditorModel['dispatch'];
	stateThemeRef: RefObject<string>;
	adoptTheme: (name: string) => Promise<void>;
	applyTheme: () => Promise<void>;
	onMonitorSwitch: () => void;
};

export function useLayoutSession({
	state,
	myMonitor,
	dispatch,
	stateThemeRef,
	adoptTheme,
	applyTheme,
	onMonitorSwitch
}: LayoutSessionOptions) {
	const { monitor, mode, library, selectedTheme, themeLock, tokenOverrides, savedBaseline } = state;
	const file = useLayoutDocument({ state, myMonitor, dispatch, stateThemeRef, adoptTheme });
	const { reloadLayout, loadRevision, stateRef, myMonitorRef, noteSaved } = file;
	/** The last write did not reach the disk. */
	const [writeFailed, setWriteFailed] = useState(false);
	const {
		foreign,
		persistToDisk,
		schedulePreviewWrite,
		clearPreviewWrite,
		flushPreviewWrite,
		previewPending,
		holdPreview,
		revertDraftToDisk
	} = useLayoutDraft(state, myMonitor, dispatch, file, (ok) => setWriteFailed(!ok));
	const switchUiRef = useRef(onMonitorSwitch);
	// Compared by what is in them: a widget moved there and back leaves nothing to save.
	const layoutChanged = useMemo(
		() =>
			savedBaseline != null &&
			(!sameContent(desktopMonitor({ mode, monitor }), savedBaseline.monitor) ||
				!sameLibrary(editedLibrary({ mode, monitor, library }), savedBaseline.library) ||
				!sameContent(tokenOverrides, savedBaseline.tokens)),
		[mode, monitor, library, tokenOverrides, savedBaseline]
	);
	const othersChanged = useMemo(
		() => changedMonitors(state.others, savedBaseline?.others).length > 0,
		[state.others, savedBaseline?.others]
	);
	const dirty =
		savedBaseline != null &&
		(layoutChanged ||
			selectedTheme !== savedBaseline.theme ||
			themeLock !== savedBaseline.themeLock ||
			othersChanged);

	// Transient "✓ saved" confirmation in the powerbar after an explicit Save reaches disk — positive
	// feedback proportional to the studio's most consequential action (pushing the layout to overlays).
	const [savedFlash, setSavedFlash] = useState(false);
	const savedFlashTimer = useRef<number | null>(null);
	useEffect(
		() => () => {
			if (savedFlashTimer.current) clearTimeout(savedFlashTimer.current);
		},
		[]
	);

	// Raised by onForeignLayoutChange, resolved by Reload, Keep mine or Save.
	const [externalChange, setExternalChange] = useState(false);
	/** What was here when it was raised. An edit that was written before and is undone since is not a
	 * change to what was saved, but the file still has it. */
	const [conflict, setConflict] = useState({ edited: false, saveSeq: 0 });
	const held = externalChange && (conflict.edited || state.saveSeq !== conflict.saveSeq);
	const heldRef = useRef(held); // mirrored in the effect below
	/** Goes up with every change by another window, so that one is not answered for the next. */
	const foreignChanges = useRef(0);

	// What this editor has no changes to is not its own: that follows the file.
	const followFile = useCallback(async () => {
		const monitors = await readMonitors();
		if (monitors) dispatch({ type: 'followSaved', monitors: foreign(monitors) });
	}, [dispatch, foreign]);

	const commitSave = useCallback(async (): Promise<boolean> => {
		clearPreviewWrite();
		const snapshot = stateRef.current;
		const revision = loadRevision.current;
		if (!snapshot.savedBaseline) {
			// The layout never loaded: saving the seed tree would replace this monitor and drop the
			// file's library/theme/tokens.
			window.alert('The layout has not loaded yet, so there is nothing to save. Try again.');
			return false;
		}
		// Another window changed the file: what of it stays is taken over below.
		const shared = holdPreview.current;
		const answers = foreignChanges.current;
		if (shared) foreign((await readMonitors()) ?? {});
		const ok = await persistToDisk();
		setWriteFailed(!ok);
		if (!ok) {
			// Hard failure (disk full / file locked / permissions): keep `dirty` true, and tell the user plainly. Flashing
			// "✓ saved" + clearing the dirty cue here — as we used to — would hide real data loss.
			window.alert(
				'Could not save the layout to disk — your changes are NOT saved. ' +
					'Check that widgets.json is writable, then try again.'
			);
			return false;
		}
		if (revision !== loadRevision.current) return false;
		const others = Object.entries(snapshot.others ?? {}).filter(([, it]) => monitorHasWidgets(it));
		noteSaved([snapshot.monitorKey ?? myMonitorRef.current, ...others.map(([key]) => key)]);
		dispatch({ type: 'setBaseline', snapshot });
		if (shared) await followFile();
		// An explicit Save is a "Keep mine": this editor's state now IS the file, so the
		// "Layout changed on disk" banner and its preview hold are resolved.
		if (answers === foreignChanges.current) {
			holdPreview.current = false;
			setExternalChange(false);
		}
		// Flash a transient confirmation in the powerbar (the write reached disk → the overlays reload).
		setSavedFlash(true);
		if (savedFlashTimer.current) clearTimeout(savedFlashTimer.current);
		savedFlashTimer.current = window.setTimeout(() => setSavedFlash(false), 2200);
		return true;
	}, [
		clearPreviewWrite,
		persistToDisk,
		dispatch,
		stateRef,
		myMonitorRef,
		loadRevision,
		noteSaved,
		holdPreview,
		foreign,
		followFile
	]);
	// Mirrored in the effect below (read only from the studio-close listener).
	const commitSaveRef = useRef(commitSave);

	// Close only after all edits reach disk. Failure keeps the retryable draft alive.
	const prepareClose = useCallback(async (): Promise<boolean> => {
		const revision = loadRevision.current;
		const sequence = stateRef.current.saveSeq;
		const unchanged = () =>
			revision === loadRevision.current && sequence === stateRef.current.saveSeq;
		// The layout never loaded, so nothing here can be saved (commitSave refuses): don't trap the
		// window open — the user was already told edits are not being saved.
		if (!stateRef.current.savedBaseline) return true;
		const hasDraft = dirtyRef.current || heldRef.current;
		// "Layout changed on disk" is up: saving now would be an implicit Keep mine over the other
		// writer's change. Ask — keep mine (save), discard (close, the file stays), or stay open.
		let discard = false;
		if (holdPreview.current && hasDraft) {
			if (
				!window.confirm(
					'The layout changed on disk while you were editing.\n\n' +
						'OK: keep your changes (they replace the change on disk).\n' +
						'Cancel: choose whether to discard them.'
				)
			) {
				if (!window.confirm('Discard your unsaved changes and close? The layout on disk is kept.'))
					return false;
				discard = true;
			}
		}
		try {
			if (discard) {
				// Nothing to write: the file already holds the other writer's layout.
			} else if (hasDraft) {
				if (!(await commitSaveRef.current())) return false;
			} else if (!(await flushPreviewWrite()) && !(await commitSaveRef.current())) {
				return false;
			}
		} catch (err) {
			console.warn('save on studio close failed', err);
			window.alert(
				'Could not save the layout to disk — the studio will stay open. Try saving again.'
			);
			return false;
		}
		if (!unchanged()) return false; // new edits must survive a close-time Save
		// While `main` is destroyed to reclaim its renderer (empty primary), nothing drives overlay
		// reconcile. The studio is the editing surface, so on close it applies the final layout: spawn
		// /close secondary overlays for the edited monitors, and bring `main` back if the primary was
		// re-populated. ONLY when `main` is absent: a live `main` already reconciles on the
		// `layout_changed` this save emits, and two reconciles in different webviews don't share a
		// single-flight — both would try to create the same window (the loser errors).
		try {
			if (!(await mainWindowExists())) {
				await reconcileOverlays();
				await recreateMain();
			}
		} catch (err) {
			console.warn('overlay reconcile on studio close failed', err);
		}
		return unchanged();
	}, [flushPreviewWrite, stateRef, loadRevision, holdPreview]);
	useEffect(() => {
		const scope = disposalScope((err) => console.warn('studio close cleanup failed', err));
		onStudioCloseRequested(prepareClose).then(scope.add);
		return () => scope.dispose();
	}, [prepareClose]);

	/** The dialog with the unsaved changes: only to see them, or to discard them too. */
	const [asking, setAsking] = useState<'see' | 'revert' | null>(null);
	const cancelEdits = useCallback(async () => {
		setAsking(null);
		if (!dirtyRef.current || !stateRef.current.savedBaseline) return;
		// The file changed under us ("Layout changed on disk"): discarding means adopting it, not
		// writing the old baseline over the other writer's change.
		if (holdPreview.current) {
			await reloadExternalRef.current();
			return;
		}
		if (!(await revertDraftToDisk())) return;
		setWriteFailed(false);
		// Drop out of def editing only once the saved baseline has reached disk.
		dispatch({
			type: 'patch',
			patch: { mode: { kind: 'layout' }, selectedId: null, selectedIds: [] }
		});
		applyTheme();
		dispatch({ type: 'resetHistory' });
	}, [dispatch, revertDraftToDisk, applyTheme, stateRef, holdPreview]);
	const dirtyRef = useRef(dirty); // mirrored in the effect below
	/** Open another monitor. The edits to this one stay in the draft. False when it could not. */
	const switchMonitor = useCallback(
		(key: string): boolean => {
			const { monitorKey, mode } = stateRef.current;
			if (key === monitorKey) return true;
			// Nothing has loaded, or a widget is open that belongs to this monitor.
			if (monitorKey === undefined || mode.kind !== 'layout') return false;
			switchUiRef.current();
			dispatch({ type: 'switchMonitor', key });
			return true;
		},
		[dispatch, stateRef]
	);
	// Undo can go to another monitor too.
	const loadedMonitor = state.monitorKey;
	useEffect(() => {
		if (loadedMonitor !== undefined) writeStudioMonitor(loadedMonitor); // for the next time
	}, [loadedMonitor]);
	// --- widgets.json changed under the studio by ANOTHER writer (an overlay's edit mode, a hand
	// edit, a sync tool). Reload silently when nothing here would be lost; otherwise raise the
	// "Layout changed on disk" banner — the studio used to ignore every change (it is always
	// editing) and then clobber the external edit on its next preview write. ---
	const onForeignLayoutChange = useCallback(() => {
		foreignChanges.current++;
		const verdict = decideExternalChange({
			dirty: dirtyRef.current || heldRef.current,
			previewPending: previewPending(),
			designing: stateRef.current.mode.kind !== 'layout'
		});
		if (verdict === 'reload') {
			holdPreview.current = false;
			setExternalChange(false);
			void reloadLayout().then((ok) => ok && setWriteFailed(false));
		} else {
			if (!holdPreview.current)
				setConflict({
					edited: dirtyRef.current || previewPending(),
					saveSeq: stateRef.current.saveSeq
				});
			holdPreview.current = true;
			clearPreviewWrite(); // a still-debouncing edit is kept in memory, not written over it
			setAsking(null); // its question comes first
			setExternalChange(true);
		}
	}, [previewPending, reloadLayout, clearPreviewWrite, stateRef, holdPreview]);
	const reloadExternal = useCallback(async () => {
		const answers = ++foreignChanges.current;
		clearPreviewWrite(); // don't let a debouncing edit overwrite what we're about to load
		// It replaces everything at once, or nothing. Until then the question stays, and edits are held.
		if (!(await reloadLayout()) || answers !== foreignChanges.current) return;
		holdPreview.current = false;
		setExternalChange(false);
		setWriteFailed(false);
		dispatch({ type: 'patch', patch: { selectedId: null, selectedIds: [] } });
		// Edits to what was loaded were held too, while its theme was read.
		if (dirtyRef.current) schedulePreviewWrite();
	}, [clearPreviewWrite, schedulePreviewWrite, dispatch, reloadLayout, holdPreview]);
	// Keep mine: the next preview write / Save reasserts this editor's state over the external edit.
	const keepMine = useCallback(async () => {
		const answers = foreignChanges.current;
		setExternalChange(false);
		await followFile();
		if (answers !== foreignChanges.current) return; // that one asks again, or has reloaded
		holdPreview.current = false;
		schedulePreviewWrite();
	}, [schedulePreviewWrite, holdPreview, followFile]);
	const onForeignLayoutChangeRef = useRef(onForeignLayoutChange); // mirrored in the effect below
	const reloadExternalRef = useRef(reloadExternal); // mirrored in the effect below

	useEffect(() => {
		commitSaveRef.current = commitSave;
		dirtyRef.current = dirty;
		heldRef.current = held;
		onForeignLayoutChangeRef.current = onForeignLayoutChange;
		reloadExternalRef.current = reloadExternal;
		switchUiRef.current = onMonitorSwitch;
	});
	return {
		...file,
		dirty,
		savedFlash,
		externalChange,
		commitSave,
		prepareClose,
		/** Edits are not written as they are made: a write failed, or another window changed the file. */
		unwritten: writeFailed || held,
		asking,
		setAsking,
		cancelEdits,
		switchMonitor,
		reloadExternal,
		keepMine,
		flushPreviewWrite,
		onForeignLayoutChangeRef
	};
}
