// Studio's session on a layout: explicit Save, Cancel, switching monitors, changes from elsewhere, and
// closing. Reading the file is useLayoutDocument; live previews of the draft are useLayoutDraft.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { definitionBaseline, editingDefinitionId } from '../../core/editorMode';
import { disposalScope } from '../../core/disposalScope';
import { emptyRoot } from '../../core/layoutTree';
import {
	onStudioCloseRequested,
	mainWindowExists,
	reconcileOverlays,
	recreateMain
} from '../../overlay';
import { writeStudioMonitor } from './studioMonitorPref';
import { decideExternalChange } from './externalChange';
import { useLayoutDocument } from './useLayoutDocument';
import { useLayoutDraft } from './useLayoutDraft';
import type { EditorState } from './types';
import type { EditorModel } from './useEditorModel';

type LayoutSessionOptions = {
	state: EditorState;
	myMonitor: string;
	setMyMonitor: (key: string) => void;
	dispatch: EditorModel['dispatch'];
	stateThemeRef: RefObject<string>;
	adoptTheme: (name: string) => Promise<void>;
	applyTheme: () => Promise<void>;
	onMonitorSwitch: () => void;
};

export function useLayoutSession({
	state,
	myMonitor,
	setMyMonitor,
	dispatch,
	stateThemeRef,
	adoptTheme,
	applyTheme,
	onMonitorSwitch
}: LayoutSessionOptions) {
	const {
		monitor,
		library,
		selectedTheme,
		themeLock,
		tokenOverrides,
		savedBaseline,
		pendingExtras
	} = state;
	const editingDefId = editingDefinitionId(state.mode);
	const defEditBaseline = definitionBaseline(state.mode);
	const file = useLayoutDocument({ state, myMonitor, dispatch, stateThemeRef, adoptTheme });
	const { reloadLayout, loadRevision, stateRef, myMonitorRef } = file;
	const {
		persistToDisk,
		schedulePreviewWrite,
		clearPreviewWrite,
		flushPreviewWrite,
		previewPending,
		holdPreview,
		revertDraftToDisk
	} = useLayoutDraft(state, myMonitor, dispatch, file);
	const switchUiRef = useRef(onMonitorSwitch);
	// dirty (item 2): immutable edits reassign these to new objects, so reference inequality = unsaved.
	const dirty =
		savedBaseline != null &&
		((!editingDefId && monitor !== savedBaseline.monitor) ||
			// While editing a def, `monitor` is the scoped tree; it's dirty once it diverges from the
			// def-edit baseline (so Save / Ctrl+S work mid-def-edit, as in Svelte).
			(editingDefId != null && defEditBaseline != null && monitor !== defEditBaseline) ||
			library !== savedBaseline.library ||
			selectedTheme !== savedBaseline.theme ||
			themeLock !== savedBaseline.themeLock ||
			tokenOverrides !== savedBaseline.tokens ||
			pendingExtras.length > 0);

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

	const commitSave = useCallback(async (): Promise<boolean> => {
		clearPreviewWrite();
		const snapshot = stateRef.current;
		const monitorKey = myMonitorRef.current;
		const revision = loadRevision.current;
		if (!snapshot.savedBaseline) {
			// The layout never loaded: saving the seed tree would replace this monitor and drop the
			// file's library/theme/tokens.
			window.alert('The layout has not loaded yet, so there is nothing to save. Try again.');
			return false;
		}
		const ok = await persistToDisk(snapshot.pendingExtras);
		if (!ok) {
			// Hard failure (disk full / file locked / permissions): keep `dirty` true and the pending
			// cross-monitor moves queued (so a retry re-attempts them), and tell the user plainly. Flashing
			// "✓ saved" + clearing the dirty cue here — as we used to — would hide real data loss.
			window.alert(
				'Could not save the layout to disk — your changes are NOT saved. ' +
					'Check that widgets.json is writable, then try again.'
			);
			return false;
		}
		// The extras are on the other monitors' records now: clear them from the state AND from the
		// undo history, so an undo can't re-queue one (a second Save would duplicate it there).
		if (monitorKey !== myMonitorRef.current || revision !== loadRevision.current) return false;
		dispatch({ type: 'extrasFlushed', extras: snapshot.pendingExtras });
		dispatch({ type: 'setBaseline', snapshot });
		// An explicit Save is a "Keep mine": this editor's state now IS the file, so the
		// "Layout changed on disk" banner and its preview hold are resolved.
		holdPreview.current = false;
		setExternalChange(false);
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
		holdPreview
	]);
	// Mirrored in the effect below (read only from the studio-close listener).
	const pendingExtrasRef = useRef(pendingExtras);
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
		const hasDraft = dirtyRef.current || pendingExtrasRef.current.length > 0;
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

	const cancelEdits = useCallback(async () => {
		if (!dirtyRef.current || !stateRef.current.savedBaseline) return;
		if (!window.confirm('Discard all unsaved changes since the last save?')) return;
		// The file changed under us ("Layout changed on disk"): discarding means adopting it, not
		// writing the old baseline over the other writer's change.
		if (holdPreview.current) {
			reloadExternalRef.current();
			return;
		}
		if (!(await revertDraftToDisk())) return;
		// Drop out of def editing only once the saved baseline has reached disk.
		dispatch({
			type: 'patch',
			patch: { mode: { kind: 'layout' }, selectedId: null, selectedIds: [] }
		});
		applyTheme();
		dispatch({ type: 'resetHistory' });
	}, [dispatch, revertDraftToDisk, applyTheme, stateRef, holdPreview]);
	const dirtyRef = useRef(dirty); // mirrored in the effect below
	// --- studio: switch monitor ---
	const switchMonitorNow = useCallback(
		async (key: string) => {
			// No preview timer may outlive this point: one that fired after the switch used to write
			// the placeholder EMPTY tree (below) under the NEW key. A pending write for the old
			// monitor is landed now (flushed, not dropped — an undo back to baseline still debouncing
			// would otherwise leave the old monitor's file one edit behind); the dirty path then
			// reverts it to the baseline on confirm, exactly as before.
			if (!(await flushPreviewWrite())) {
				window.alert(
					'Could not save the current monitor — try saving again before switching monitors.'
				);
				return;
			}
			if (dirtyRef.current) {
				if (!window.confirm('Discard unsaved changes to this monitor and switch?')) return;
				// While the "Layout changed on disk" banner holds edits, the file already has the
				// other writer's version: discarding must not write the old baseline over it.
				if (!holdPreview.current && !(await revertDraftToDisk())) return;
			}
			const previousKey = myMonitorRef.current;
			const previousMonitor = stateRef.current.monitor;
			setMyMonitor(key);
			// Eager latest-ref sync (mirrors the ref-sync effect below); read by later async steps in this
			// handler. (react-hooks/immutability flagged this under eslint-plugin-react-hooks v7; oxlint's
			// react plugin has no equivalent rule, so this is now just a plain mutation, no directive needed.)
			myMonitorRef.current = key;
			writeStudioMonitor(key); // sticky across reloads
			dispatch({ type: 'patch', patch: { selectedId: null, selectedIds: [] } });
			switchUiRef.current();
			dispatch({ type: 'replaceMonitor', monitor: { root: emptyRoot(), floating: [] } });
			if (await reloadLayout()) {
				// The banner was about the previous monitor's draft, now discarded.
				holdPreview.current = false;
				setExternalChange(false);
				return;
			}
			// The new monitor could not be read: an edit now would write the empty placeholder over
			// its saved layout. Go back to the monitor that was showing.
			setMyMonitor(previousKey);
			myMonitorRef.current = previousKey;
			writeStudioMonitor(previousKey);
			// Back to the saved state: a draft was either clean (it equals the baseline) or discarded
			// above, and `stateRef` may still hold that pre-revert draft (or a def's scoped tree).
			// Without a baseline (no load ever succeeded) only the tree that was showing is left.
			if (stateRef.current.savedBaseline) dispatch({ type: 'revertToBaseline' });
			else dispatch({ type: 'replaceMonitor', monitor: previousMonitor });
			window.alert('Could not load that monitor’s layout. Staying on the current monitor.');
		},
		[
			dispatch,
			revertDraftToDisk,
			reloadLayout,
			flushPreviewWrite,
			setMyMonitor,
			stateRef,
			myMonitorRef,
			holdPreview
		]
	);
	// A switch awaits disk work and confirms: a second request while one is in flight is ignored,
	// or both would revert/reload and race over myMonitor.
	const switchingRef = useRef(false);
	const switchMonitor = useCallback(
		async (key: string) => {
			if (key === myMonitorRef.current || switchingRef.current) return;
			switchingRef.current = true;
			try {
				await switchMonitorNow(key);
			} finally {
				switchingRef.current = false;
			}
		},
		[switchMonitorNow, myMonitorRef]
	);
	// --- widgets.json changed under the studio by ANOTHER writer (an overlay's edit mode, a hand
	// edit, a sync tool). Reload silently when nothing here would be lost; otherwise raise the
	// "Layout changed on disk" banner — the studio used to ignore every change (it is always
	// editing) and then clobber the external edit on its next preview write. ---
	const onForeignLayoutChange = useCallback(() => {
		const verdict = decideExternalChange({
			dirty: dirtyRef.current,
			previewPending: previewPending(),
			designing: stateRef.current.mode.kind !== 'layout'
		});
		if (verdict === 'reload') void reloadLayout();
		else {
			holdPreview.current = true;
			clearPreviewWrite(); // a still-debouncing edit is kept in memory, not written over it
			setExternalChange(true);
		}
	}, [previewPending, reloadLayout, clearPreviewWrite, stateRef, holdPreview]);
	const reloadExternal = useCallback(() => {
		holdPreview.current = false;
		setExternalChange(false);
		clearPreviewWrite(); // don't let a debouncing edit overwrite what we're about to load
		// Leave any open def edit / template preview first: the reload replaces `monitor` wholesale.
		dispatch({
			type: 'patch',
			patch: {
				mode: { kind: 'layout' },
				selectedId: null,
				selectedIds: []
			}
		});
		void reloadLayout();
	}, [clearPreviewWrite, dispatch, reloadLayout, holdPreview]);
	// Keep mine: the next preview write / Save reasserts this editor's state over the external edit.
	const keepMine = useCallback(() => {
		holdPreview.current = false;
		setExternalChange(false);
		schedulePreviewWrite();
	}, [schedulePreviewWrite, holdPreview]);
	const onForeignLayoutChangeRef = useRef(onForeignLayoutChange); // mirrored in the effect below
	const reloadExternalRef = useRef(reloadExternal); // mirrored in the effect below

	useEffect(() => {
		pendingExtrasRef.current = pendingExtras;
		commitSaveRef.current = commitSave;
		dirtyRef.current = dirty;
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
		cancelEdits,
		switchMonitor,
		reloadExternal,
		keepMine,
		flushPreviewWrite,
		onForeignLayoutChangeRef
	};
}
