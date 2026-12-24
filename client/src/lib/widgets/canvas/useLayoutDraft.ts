// An editor's unsaved work on its way to disk: every commit becomes a debounced preview write, so the
// desktop follows along, and a revert puts the last baseline back. Studio and an overlay's edit mode
// share it; what a "baseline" is differs (the last Save, or how it looked when editing began).
import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { LayoutAction, LayoutDocument } from './useLayoutDocument';
import type { EditorState } from './types';
import { usePersistence, type Persistence } from './usePersistence';

export type LayoutDraft = Persistence & {
	/** Set it to keep edits in memory only: something else changed the file. */
	holdPreview: RefObject<boolean>;
	/** Restore the baseline here and on disk. Resolves `false` when that failed (the edits stay). */
	revertDraftToDisk: () => Promise<boolean>;
};

export function useLayoutDraft(
	state: EditorState,
	myMonitor: string,
	dispatch: React.Dispatch<LayoutAction>,
	document: Pick<LayoutDocument, 'stateRef' | 'myMonitorRef' | 'layoutBackedUpRef'>,
	onPreviewWriteResult?: (ok: boolean) => void
): LayoutDraft {
	const { saveSeq } = state;
	const { stateRef, myMonitorRef, layoutBackedUpRef } = document;
	const persistence = usePersistence(state, myMonitor, {
		layoutBackedUp: () => layoutBackedUpRef.current,
		onPreviewWriteResult
	});
	const { schedulePreviewWrite, clearPreviewWrite, writeBaseline } = persistence;

	// --- the save chokepoint bridge (saveLayout): the reducer bumps saveSeq on each commit; here we
	// schedule the debounced preview write — the SAME path for the studio and an overlay's edit mode.
	// Cross-monitor extras are queued in the reducer's pendingExtras (set by moveNodeToMonitor before
	// the commit), so the preview write omits them. ---
	const firstSave = useRef(true);
	// While the "Layout changed on disk" banner is up, edits stay in memory: a preview write would
	// overwrite the external change before the user chose Reload or Keep mine.
	const holdPreview = useRef(false);
	useEffect(() => {
		if (firstSave.current) {
			firstSave.current = false;
			return; // saveSeq starts at 0; don't write on mount
		}
		if (holdPreview.current) return;
		// No layout has loaded yet (the initial load failed): the editor still holds the seed tree,
		// and writing it would replace this monitor and drop the file's library/theme/tokens.
		if (!stateRef.current.savedBaseline) return;
		schedulePreviewWrite();
	}, [saveSeq, schedulePreviewWrite, stateRef]);

	// Restore the editor AND the on-disk layout to the saved baseline, reverting the live preview.
	// We write the baseline values DIRECTLY (writeBaseline) rather than via persistToDisk because
	// the reducer's revert set lags a render — the disk write must use the baseline immediately.
	const revertDraftToDisk = useCallback(async () => {
		const b = stateRef.current.savedBaseline;
		if (!b) return true;
		clearPreviewWrite();
		if (!(await writeBaseline(b, myMonitorRef.current))) {
			window.alert(
				'Could not restore the saved layout to disk — your edits are still available. Try again.'
			);
			return false;
		}
		dispatch({ type: 'revertToBaseline' });
		return true;
	}, [dispatch, clearPreviewWrite, writeBaseline, stateRef, myMonitorRef]);

	return { ...persistence, holdPreview, revertDraftToDisk };
}
