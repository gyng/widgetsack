import { desktopMonitor, editedLibrary, type EditorMode } from './editorMode';
// Pure layout write planning. The backend still merges touched fields atomically at commit time.
import { monitorHasWidgets, type Library, type LayoutV2, type MonitorLayout } from './layoutTree';
import { changedMonitors, sameLayout, type Monitors } from './monitors';

export type Baseline = {
	monitor: MonitorLayout;
	/** Every other monitor, as saved. */
	others?: Monitors;
	library: Library | undefined;
	theme: string;
	themeLock: boolean;
	/** Saved global inherit-theme, distinct from `theme` when per-monitor themes are unlocked. */
	globalTheme?: string;
	tokens: Record<string, string>;
};

export type PersistView = {
	myMonitor: string;
	monitor: MonitorLayout;
	others?: Monitors;
	library: Library | undefined;
	selectedTheme: string;
	themeLock: boolean;
	globalTheme: string | undefined;
	tokenOverrides: Record<string, string>;
	mode: EditorMode;
	savedBaseline: Baseline | null;
};

export type GlobalField = 'library' | 'theme' | 'themeLock' | 'tokens';

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function touchedGlobals(
	current: Pick<PersistView, 'selectedTheme' | 'themeLock' | 'tokenOverrides'> & {
		library: Library | undefined;
	},
	baseline: Baseline | null,
	written: readonly GlobalField[]
): GlobalField[] {
	// No loaded baseline means nothing is known to have changed: claim no globals, so the backend
	// keeps the file's library/theme/tokens rather than dropping ones this editor never saw.
	if (!baseline) return [];
	const touched = [...written];
	if (!sameJson(current.library, baseline.library)) touched.push('library');
	if (current.themeLock !== baseline.themeLock) {
		touched.push('theme', 'themeLock');
	} else if (current.themeLock && current.selectedTheme !== baseline.theme) {
		touched.push('theme');
	}
	if (!sameJson(current.tokenOverrides, baseline.tokens)) touched.push('tokens');
	return [...new Set(touched)];
}

export type LayoutFile = {
	monitors: LayoutV2['monitors'];
	fileLib: Library | undefined;
	fileTheme: string | undefined;
	recoverCorrupt: boolean;
};

export type LayoutDocument = LayoutV2 & {
	library?: Library;
	theme?: string;
	themeLock?: false;
	tokens?: Record<string, string>;
};
export type LayoutWritePlan = {
	document: LayoutDocument;
	touchedMonitors: string[];
	touchedGlobals: GlobalField[];
	recoverCorrupt?: true;
};

function assemble(
	file: LayoutFile,
	key: string,
	snapshot: Baseline,
	fields: GlobalField[],
	globalTheme: string | undefined,
	/** The other monitors that this write is about. */
	keys: readonly string[],
	/** The open one is as it was saved: another window may have changed it since. */
	kept = false
): LayoutWritePlan {
	const monitor = { ...snapshot.monitor };
	delete monitor.theme;
	if (!snapshot.themeLock) monitor.theme = snapshot.theme;
	const monitors = kept ? { ...file.monitors } : { ...file.monitors, [key]: monitor };
	const rest = [...new Set(keys)].filter((other) => other !== key);
	const touched = kept ? rest : [key, ...rest];
	for (const other of rest) {
		const layout = snapshot.others?.[other];
		// One that is named but not there is taken out of the file.
		if (layout) monitors[other] = layout;
		else delete monitors[other];
	}
	const document: LayoutDocument = { version: 2, monitors };
	if (snapshot.library !== undefined) document.library = snapshot.library;
	else if (!fields.includes('library') && file.fileLib) document.library = file.fileLib;
	if (globalTheme) document.theme = globalTheme;
	if (!snapshot.themeLock) document.themeLock = false;
	if (Object.keys(snapshot.tokens).length) document.tokens = snapshot.tokens;
	return {
		document,
		touchedMonitors: touched,
		touchedGlobals: fields,
		...(file.recoverCorrupt ? { recoverCorrupt: true as const } : {})
	};
}

/** Monitors with widgets that the file knows nothing of: what a new install starts with. */
const unwritten = (file: LayoutFile, others: Monitors = {}) =>
	Object.keys(others).filter((key) => !file.monitors[key] && monitorHasWidgets(others[key]));

export function planLayoutSave(
	file: LayoutFile,
	view: PersistView,
	/** Monitors that earlier writes changed: what is in the file for them may be out of date. */
	written: readonly string[] = [],
	/** What previews wrote of the rest: an undo has to reach the file as well. */
	writtenGlobals: readonly GlobalField[] = []
): LayoutWritePlan {
	const library = editedLibrary(view);
	const fields = touchedGlobals({ ...view, library }, view.savedBaseline, writtenGlobals);
	const saved = view.savedBaseline;
	const desktop = desktopMonitor(view);
	const kept =
		!!view.others &&
		!!saved &&
		view.mode.kind !== 'panel' &&
		!!file.monitors[view.myMonitor] &&
		!written.includes(view.myMonitor) &&
		view.themeLock === saved.themeLock &&
		(view.themeLock || view.selectedTheme === saved.theme) &&
		sameLayout(desktop, saved.monitor);
	const snapshot: Baseline = {
		monitor: desktop,
		others: view.others,
		library,
		theme: view.selectedTheme,
		themeLock: view.themeLock,
		tokens: view.tokenOverrides
	};
	return assemble(
		file,
		view.myMonitor,
		snapshot,
		fields,
		fields.includes('theme')
			? view.themeLock
				? view.selectedTheme
				: (view.globalTheme ?? file.fileTheme)
			: file.fileTheme,
		[
			...changedMonitors(view.others, view.savedBaseline?.others),
			...unwritten(file, view.others),
			...written
		],
		kept
	);
}

export function planLayoutRevert(
	file: LayoutFile,
	baseline: Baseline,
	key: string,
	current: PersistView,
	written: readonly string[] = [],
	/** What previews wrote of the rest: an undo has to reach the file as well. */
	writtenGlobals: readonly GlobalField[] = []
): LayoutWritePlan {
	const fields = touchedGlobals(
		{ ...current, library: editedLibrary(current) },
		baseline,
		writtenGlobals
	);
	const theme = fields.includes('theme')
		? baseline.themeLock
			? baseline.theme
			: (baseline.globalTheme ?? file.fileTheme)
		: file.fileTheme;
	return assemble(file, key, baseline, fields, theme, [
		...changedMonitors(current.others, baseline.others),
		...unwritten(file, baseline.others),
		...written
	]);
}
