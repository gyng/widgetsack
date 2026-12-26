// widgets.json as this window reads it: load, keep the last good layout when a read fails, and set a
// damaged file aside before anything may write over it. Shared by passive overlays and both editors.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { COMMANDS } from '../../bridge/contract';
import { logClient } from '../../bridge/logging';
import type { Action } from '../../core/editorReducer';
import { decodeLayoutDocument } from '../../core/layoutDocument';
import { emptyRoot, type MonitorLayout } from '../../core/layoutTree';
import type { Monitors } from '../../core/monitors';
import { usedEarlier } from './install';
import type { EditorState } from './types';

/** What reading and restoring a layout does to the editor state. */
export type LayoutAction = Extract<
	Action,
	{ type: 'load' | 'resetHistory' | 'setBaseline' | 'revertToBaseline' }
>;

type Options = {
	state: EditorState;
	myMonitor: string;
	dispatch: React.Dispatch<LayoutAction>;
	stateThemeRef: RefObject<string>;
	adoptTheme: (name: string) => Promise<void>;
	/** Overlays: the saved layout that shows in place of a monitor's own now, if any. */
	shownInstead?: (monitor: string) => Promise<MonitorLayout | null>;
};

export type LayoutDocument = {
	/** The last read failed; what shows is what was there before it. */
	layoutReadFailed: boolean;
	/** There was no widgets.json when this window opened: a new install. */
	isNew: boolean;
	/** This monitor, if the file has nothing for it yet. */
	unsavedMonitor: string | null;
	/** They all have a layout in the file now. */
	noteSaved: (keys: readonly string[]) => void;
	/** Resolves `false` when widgets.json could not be read. */
	reloadLayout: () => Promise<boolean>;
	/** Try again after a failed read, without ever replacing edits. */
	retryLayout: () => Promise<boolean>;
	/** Set when widgets.json was damaged, and what became of the original. */
	layoutBackup: { path: string | null; failed: boolean } | null;
	dismissLayoutBackup: () => void;
	/** Whether the damaged file is safely copied, so writing over it loses nothing. */
	layoutBackedUpRef: RefObject<boolean>;
	/** Goes up with every load, so slow work can tell that its layout is gone. */
	loadRevision: RefObject<number>;
	/** What was loaded last is not this monitor's own layout, and must not be edited. */
	insteadRef: RefObject<boolean>;
	// The latest values, for callbacks that run outside the render.
	stateRef: RefObject<EditorState>;
	monitorRef: RefObject<MonitorLayout>;
	myMonitorRef: RefObject<string>;
};

/** Every monitor's layout in the file, or null when it cannot be read. */
export async function readMonitors(): Promise<Monitors | null> {
	try {
		const decoded = decodeLayoutDocument(await invoke<string | null>(COMMANDS.loadLayout));
		return decoded.kind === 'valid' ? decoded.layout.monitors : null;
	} catch {
		return null; // the next read says what is wrong
	}
}

export function useLayoutDocument({
	state,
	myMonitor,
	dispatch,
	stateThemeRef,
	adoptTheme,
	shownInstead
}: Options): LayoutDocument {
	const stateRef = useRef(state);
	const monitorRef = useRef(state.monitor);
	const myMonitorRef = useRef(myMonitor);
	useEffect(() => {
		stateRef.current = state;
		monitorRef.current = state.monitor;
		myMonitorRef.current = myMonitor;
	});
	const [layoutReadFailed, setLayoutReadFailed] = useState(false);
	const [isNew, setIsNew] = useState(false);
	const [inFile, setInFile] = useState<ReadonlySet<string> | null>(null);
	const noteSaved = useCallback(
		(keys: readonly string[]) => setInFile((now) => new Set([...(now ?? []), ...keys])),
		[]
	);

	// Set once backupLayoutFile (below) has copied an unparseable widgets.json aside: from then on
	// persistence may write a fresh file over it, so a rebuilt layout can actually be saved.
	const layoutBackedUpRef = useRef(false);
	// An unparseable widgets.json is backed up ONCE per window (the backend copies it aside as
	// widgets.json.bad-<ts>) and the outcome is shown in a banner — the studio used to log this to the
	// client log only, so the user saw a blank stage with no idea their layout had been set aside.
	// `failed`: the copy itself errored — the corrupt file is still the only copy, so persistence
	// keeps refusing to write over it (see layoutBackedUpRef) and the banner says edits won't save.
	const [layoutBackup, setLayoutBackup] = useState<{
		path: string | null;
		failed: boolean;
	} | null>(null);
	const layoutBackupDone = useRef(false);
	const backupLayoutFile = useCallback(() => {
		if (layoutBackupDone.current) return;
		layoutBackupDone.current = true;
		invoke<string | null>(COMMANDS.backupLayout)
			.then((path) => {
				// `null` = there was no file to copy (nothing recoverable to lose) — writes may proceed too.
				if (path) logClient('warn', 'layout', `unparseable widgets.json backed up to ${path}`);
				layoutBackedUpRef.current = true;
				setLayoutBackup({ path, failed: false });
			})
			.catch((err) => {
				logClient('error', 'layout', `layout backup failed: ${String(err)}`);
				setLayoutBackup({ path: null, failed: true });
			});
	}, []);
	const loadRevision = useRef(0);
	const insteadRef = useRef(false);
	useEffect(
		() => () => {
			loadRevision.current++;
		},
		[]
	);
	const reloadLayout = useCallback(async () => {
		const revision = ++loadRevision.current;
		const isCurrent = () => revision === loadRevision.current;
		// Keep editing/history live while reading. Only a successful load replaces the baseline.
		const patch: Partial<EditorState> = {};
		let nextTheme: string | null = null;
		let saved: string[] = [];
		let instead: MonitorLayout | null = null;
		try {
			const raw = await invoke<string | null>(COMMANDS.loadLayout);
			if (!isCurrent()) return true;
			// The one that is open by now: another may have been opened while the file was read.
			const myMon = myMonitorRef.current;
			instead = (await shownInstead?.(myMon)) ?? null;
			if (!isCurrent()) return true;
			const decoded = decodeLayoutDocument(raw);
			const valid = decoded.kind === 'valid' ? decoded : null;
			const { [myMon]: mine, ...others } = valid?.layout.monitors ?? {};
			saved = Object.keys(valid?.layout.monitors ?? {});
			patch.monitorKey = myMon;
			if (stateRef.current.studio) patch.others = others;
			if (
				decoded.kind === 'corrupt' ||
				valid?.droppedMonitors.length ||
				valid?.droppedDefinitions.length
			) {
				logClient('error', 'layout', 'widgets.json is damaged; backing it up before editing');
				backupLayoutFile();
			}
			if (decoded.kind === 'missing' && !stateRef.current.savedBaseline) setIsNew(!usedEarlier());
			// Preserve the first-run demo only when no file exists. An existing document with no
			// entry for this monitor represents an empty desktop, not the previous editor's tree.
			if (decoded.kind !== 'missing' || stateRef.current.savedBaseline) {
				patch.monitor = mine ?? { root: emptyRoot(), floating: [] };
			}
			if (instead) patch.monitor = instead;
			patch.mode = { kind: 'layout' };
			patch.library = valid?.library;
			patch.themeLock = valid?.themeLock ?? true;
			patch.globalTheme = valid?.theme ?? '';
			patch.selectedTheme = !patch.themeLock
				? (instead?.theme ?? mine?.theme ?? patch.globalTheme)
				: patch.globalTheme;
			if (patch.selectedTheme !== stateThemeRef.current) nextTheme = patch.selectedTheme;
			patch.tokenOverrides = valid?.tokens ?? {};
			logClient('info', 'layout', 'saved layout loaded', { monitor: myMon, result: decoded.kind });
		} catch (err) {
			if (!isCurrent()) return true; // superseded by a newer load, not this load's failure
			logClient('error', 'layout', `load_layout failed; keeping the current edits: ${String(err)}`);
			setLayoutReadFailed(true);
			return false;
		}
		// historyReady=false during the load + interim awaits; reset history;
		// set baseline — all folded into one dispatch so the loaded layout is the committed baseline.
		insteadRef.current = instead !== null;
		setLayoutReadFailed(false);
		setInFile(new Set(saved));
		dispatch({ type: 'load', patch: { ...patch, historyReady: false } });
		// Write the loaded monitor into the ref synchronously so syncPrimaryOverlays (called right after
		// reloadLayout during init, before React commits the dispatch) decides primary-window
		// visibility from the post-load monitor — deterministic, like Svelte's synchronous `monitor = mon`.
		if (patch.monitor) monitorRef.current = patch.monitor;
		// Anchor the loaded document before waiting for CSS. Edits made while the theme resolves
		// must remain dirty and undoable, rather than becoming the loaded baseline.
		dispatch({ type: 'resetHistory' });
		dispatch({ type: 'setBaseline' });
		if (nextTheme !== null) await adoptTheme(nextTheme);
		return true;
	}, [dispatch, adoptTheme, backupLayoutFile, stateThemeRef, shownInstead]);

	const retryLayout = useCallback(async () => {
		const current = stateRef.current;
		// A recovery probe must never replace a loaded layout or discard a draft on the seed layout.
		if (current.savedBaseline || current.saveSeq > 0) {
			try {
				const raw = await invoke<string | null>(COMMANDS.loadLayout);
				if (decodeLayoutDocument(raw).kind === 'corrupt') return false;
				if (current.savedBaseline) {
					setLayoutReadFailed(false);
					return true;
				}
			} catch {
				return false;
			}
			return false;
		}
		return reloadLayout();
	}, [reloadLayout]);
	const dismissLayoutBackup = useCallback(() => setLayoutBackup(null), []);

	return {
		isNew,
		unsavedMonitor: inFile && !inFile.has(myMonitor) ? myMonitor : null,
		noteSaved,
		layoutReadFailed,
		reloadLayout,
		retryLayout,
		layoutBackup,
		dismissLayoutBackup,
		layoutBackedUpRef,
		loadRevision,
		insteadRef,
		stateRef,
		monitorRef,
		myMonitorRef
	};
}
