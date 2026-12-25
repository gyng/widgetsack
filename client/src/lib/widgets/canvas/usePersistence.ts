// Live-preview persistence (item 3): the only place that touches disk. persistToDisk re-reads
// widgets.json to merge OTHER monitors' layouts + library + theme + tokens, folds the in-progress
// def, and writes. A commit (saveSeq bump) — in the studio AND in an overlay's edit mode — debounces
// a preview write ~150ms via a ref timer so the desktop overlays preview unsaved changes without
// per-keystroke disk thrash; `dirty` still tracks divergence from the saved baseline. commitSave
// flushes; cancelEdits/revertDraftToDisk revert; a pending preview write is FLUSHED (not dropped)
// on unmount so the last edit before a close still lands. Token write is authoritative (empty ->
// omit tokens).
//
// Preview, Save, and revert share one ordered queue. Waiting previews for the same monitor
// coalesce, while Save and revert are barriers. Flush waits for active and queued work, even after
// the debounce timer has fired. Each preview retains its original monitor key.
import { useCallback, useEffect, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { COMMANDS } from '../../bridge/contract';
import {
	planLayoutSave,
	planLayoutRevert,
	type GlobalField,
	type PersistView,
	type LayoutFile,
	type LayoutWritePlan
} from '../../core/layoutPersistence';
import type { MonitorLayout } from '../../core/layoutTree';
import { sameContent, sameLayout, type Monitors } from '../../core/monitors';
import { decodeLayoutDocument } from '../../core/layoutDocument';
import { writeQueue } from '../../core/writeQueue';
import type { Baseline, EditorState } from './types';

export type Persistence = {
	/** What other windows wrote, of the monitors in a file. Those are no longer written again from here. */
	foreign: (monitors: Monitors) => Monitors;
	// Flush the debounced preview write now (Save): writes incl. queued cross-monitor moves. Resolves
	// `true` on a successful disk write, `false` if save_layout rejected — the caller (commitSave) must
	// NOT clear the dirty flag / show "saved" on `false`, else an unwritten layout looks persisted.
	persistToDisk: () => Promise<boolean>;
	// Write a specific saved baseline back to disk (revertDraftToDisk / discard-on-switch). Used
	// instead of persistToDisk because the reducer's revert set lags a render — we write the
	// baseline values directly so the overlays return to the last-saved state immediately.
	writeBaseline: (b: Baseline, myMonitor: string) => Promise<boolean>;
	schedulePreviewWrite: () => void;
	// Drop a pending preview write (the revert paths, which write the baseline directly instead).
	clearPreviewWrite: () => void;
	// Run a pending preview write NOW (monitor switch / studio close): resolves once it has landed
	// (`true`), or immediately with `true` when nothing was pending.
	flushPreviewWrite: () => Promise<boolean>;
	// A preview write is pending (debounce timer armed) or in flight — the studio uses it to decide
	// whether an external layout change can be reloaded silently.
	previewPending: () => boolean;
};

export type PersistenceOptions = {
	// Told the outcome of every DEBOUNCED preview write (not Save / revert, whose callers already get
	// the boolean). An overlay's edit mode has no Save button: this is how a failed live write reaches
	// the user there, instead of the edits silently never landing on disk.
	onPreviewWriteResult?: (ok: boolean) => void;
	// `true` once this window has SUCCESSFULLY copied an unparseable widgets.json aside (Canvas's
	// backupLayoutFile). Until then a write over a file that no longer parses is refused — the corrupt
	// original must never be silently overwritten before it is backed up. Once it is, the file is
	// treated as empty so the user can rebuild (and Save) instead of every write failing forever.
	layoutBackedUp?: () => boolean;
};

// Re-read widgets.json before a write. Resolves `null` (→ the write is refused) when the file can't
// be read, or when it reads but doesn't parse and has NOT been backed up yet. With a backup in place
// an unparseable file is read as empty: whatever was recoverable is already in widgets.json.bad-*.
async function readLayoutFile(
	backedUp: boolean
): Promise<(LayoutFile & { raw: Record<string, unknown> }) | null> {
	try {
		const raw = await invoke<string | null>(COMMANDS.loadLayout);
		const decoded = decodeLayoutDocument(raw);
		const damaged =
			decoded.kind === 'corrupt' ||
			(decoded.kind === 'valid' &&
				decoded.droppedMonitors.length + decoded.droppedDefinitions.length > 0);
		if (damaged && !backedUp) throw new Error('layout is damaged and has not been backed up');
		if (damaged) console.warn('widgets.json is damaged but backed up; recovering the layout');
		return {
			monitors: decoded.kind === 'valid' ? decoded.layout.monitors : {},
			fileLib: decoded.kind === 'valid' ? decoded.library : undefined,
			fileTheme: decoded.kind === 'valid' ? decoded.theme : undefined,
			raw: decoded.kind === 'valid' ? decoded.raw : {},
			recoverCorrupt: decoded.kind === 'corrupt'
		};
	} catch (err) {
		console.warn('load_layout failed; refusing to overwrite widgets.json', err);
		return null;
	}
}

async function writePlan({ document, ...fields }: LayoutWritePlan): Promise<boolean> {
	try {
		await invoke(COMMANDS.saveLayout, { contents: JSON.stringify(document, null, 2), ...fields });
		return true;
	} catch (err) {
		console.warn('save_layout failed', err);
		return false;
	}
}

export function usePersistence(
	state: EditorState,
	myMonitor: string,
	options: PersistenceOptions = {}
): Persistence {
	// Latest callback without re-creating the (stable) scheduler; read when the timer fires.
	const optionsRef = useRef(options);
	useEffect(() => {
		optionsRef.current = options;
	});
	// Mirror the live state into a ref each render so the debounced writer + Save read the latest.
	const view = useRef<PersistView>({
		myMonitor,
		monitor: state.monitor,
		others: state.others,
		library: state.library,
		selectedTheme: state.selectedTheme,
		themeLock: state.themeLock,
		globalTheme: state.globalTheme,
		tokenOverrides: state.tokenOverrides,
		mode: state.mode,
		savedBaseline: state.savedBaseline
	});
	// Refresh the mirror in a commit effect (not during render); the debounced writer + Save read
	// view.current later (via setTimeout / a button press), never synchronously in this render.
	useEffect(() => {
		view.current = {
			myMonitor,
			monitor: state.monitor,
			others: state.others,
			library: state.library,
			selectedTheme: state.selectedTheme,
			themeLock: state.themeLock,
			globalTheme: state.globalTheme,
			tokenOverrides: state.tokenOverrides,
			mode: state.mode,
			savedBaseline: state.savedBaseline
		};
	});

	// While editing a def we must fold the scoped editing tree back into the library before a
	// write — but the library set is reducer-owned. The editor runs `endDefEdit`/save through the
	// reducer; for a mid-def preview write we fold a LOCAL copy here (mirrors syncEditingDef) so the
	// on-disk library stays in sync without mutating reducer state.
	const queue = useRef<ReturnType<typeof writeQueue> | null>(null);
	if (!queue.current) queue.current = writeQueue();
	// What this window last wrote for each monitor: undoing a change to one must reach the file as well.
	const written = useRef(new Map<string, MonitorLayout | undefined>());
	const globals = useRef(new Map<GlobalField, unknown>());
	/** The rest of the file that is still as this window wrote it. */
	const ownGlobals = ({ raw: now }: { raw: Record<string, unknown> }) =>
		[...globals.current].flatMap(([field, it]) => (sameContent(it, now[field]) ? [field] : []));
	const outdated = (now: Monitors | undefined, open: string) =>
		now
			? [...written.current].flatMap(([key, it]) =>
					key === open || !sameLayout(it, now[key]) ? [key] : []
				)
			: [];
	const foreign = useCallback((monitors: Monitors): Monitors => {
		const theirs = Object.entries(monitors).filter(
			([key, it]) => !written.current.has(key) || !sameLayout(written.current.get(key), it)
		);
		for (const [key] of theirs) written.current.delete(key);
		return Object.fromEntries(theirs);
	}, []);
	const write = useCallback(async (plan: LayoutWritePlan): Promise<boolean> => {
		if (!(await writePlan(plan))) return false;
		const { monitors } = plan.document;
		for (const key of plan.touchedMonitors) written.current.set(key, monitors[key]);
		for (const field of plan.touchedGlobals) globals.current.set(field, plan.document[field]);
		return true;
	}, []);
	const persistNow = useCallback(
		async (key: string, v = view.current): Promise<boolean> => {
			// This window shows another monitor now, and kept nothing of the one this was about.
			if (!v.others && view.current.myMonitor !== key) return false;
			const file = await readLayoutFile(optionsRef.current.layoutBackedUp?.() ?? false);
			if (!file) return false;
			return write(planLayoutSave(file, v, outdated(v.others, v.myMonitor), ownGlobals(file)));
		},
		[write]
	);
	const persistToDisk = useCallback((): Promise<boolean> => {
		const snapshot = view.current;
		const key = snapshot.myMonitor;
		// An explicit Save must run even if a newer preview is queued behind it.
		return queue.current!.enqueue(() => persistNow(key, snapshot));
	}, [persistNow]);

	// Write a specific baseline straight to disk (revert path): merge the file's other monitors +
	// library/theme/tokens with the baseline's values for THIS monitor. Mirrors persistToDisk but
	// sources the editor values from `b` (and the baseline is never mid-def, so no def fold).
	const writeBaselineNow = useCallback(
		async (b: Baseline, myMonitor: string, v: PersistView): Promise<boolean> => {
			const file = await readLayoutFile(optionsRef.current.layoutBackedUp?.() ?? false);
			if (!file) return false;
			return write(
				planLayoutRevert(file, b, myMonitor, v, outdated(b.others, myMonitor), ownGlobals(file))
			);
		},
		[write]
	);

	const preview = useRef<{ timer: ReturnType<typeof setTimeout>; key: string } | null>(null);
	const clearPreviewWrite = useCallback(() => {
		clearTimeout(preview.current?.timer);
		preview.current = null;
	}, []);
	const writeBaseline = useCallback(
		(b: Baseline, key: string): Promise<boolean> => {
			clearPreviewWrite();
			// Capture before React applies the revert, including the globals that need restoring.
			const v = view.current;
			return queue.current!.enqueue(() => writeBaselineNow(b, key, v));
		},
		[clearPreviewWrite, writeBaselineNow]
	);
	const schedulePreviewWrite = useCallback(() => {
		clearPreviewWrite();
		// The monitor the edit belongs to: an overlay may show another one when the timer fires.
		const key = view.current.myMonitor;
		const timer = setTimeout(() => {
			preview.current = null;
			void queue
				.current!.enqueue(() => persistNow(key), key)
				.then((ok) => optionsRef.current.onPreviewWriteResult?.(ok));
		}, 150);
		preview.current = { timer, key };
	}, [clearPreviewWrite, persistNow]);
	const flushPreviewWrite = useCallback(async (): Promise<boolean> => {
		if (preview.current) {
			const { key } = preview.current;
			clearPreviewWrite();
			await queue.current!.enqueue(() => persistNow(key), key);
		}
		return queue.current!.flush();
	}, [clearPreviewWrite, persistNow]);
	const previewPending = useCallback(
		() => preview.current !== null || queue.current!.pending(),
		[]
	);

	// Flush (not drop) a pending preview write on unmount: the studio closing right after an edit
	// must still land that edit — dropping it left the overlays one edit behind the editor.
	useEffect(() => () => void flushPreviewWrite(), [flushPreviewWrite]);

	return {
		foreign,
		persistToDisk,
		writeBaseline,
		schedulePreviewWrite,
		clearPreviewWrite,
		flushPreviewWrite,
		previewPending
	};
}
