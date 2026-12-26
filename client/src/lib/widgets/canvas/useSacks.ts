// Sack import/export (extracted from Canvas, item 10): pack the studio's shareable state
// (library + theme CSS + token overrides) into a named sack file, and import + merge one back.
// The editable state itself stays in the editor model — this hook owns the sacks/ + themes/ file
// I/O around it and funnels the import through ONE commit (one undo step). Theme side-effects go
// through the useThemes seam (adoptTheme / setThemeList) so the live CSS can't drift.
import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText } from '../../core/errorText';
import { invoke } from '@tauri-apps/api/core';
import { COMMANDS } from '../../bridge/contract';
import { safeFileStem, unusedFileName } from '../../core/fileNames';
import { ThemeNotFoundError } from '../../bridge/themes';
import type { Library } from '../../core/layoutTree';
import {
	mergeLibrary,
	packSack,
	sackConsentMessage,
	sanitizeSack,
	unpackSack
} from '../../core/sack';
import {
	listSacks,
	listThemes,
	readSack,
	resolveThemeCss,
	saveThemeCss,
	writeSack
} from '../../overlay';
import type { SectionId } from './studioSections';
import type { EditorModel } from './useEditorModel';
import type { EditorState } from './types';
import type { Themes } from './useThemes';

type Deps = {
	navSection: SectionId;
	editingDefId: string | null;
	monitorKey: string;
	selectedTheme: string;
	library: Library | undefined;
	tokenOverrides: Record<string, string>;
	commitOp: EditorModel['commitOp'];
	themes: Pick<Themes, 'themeLabel' | 'setThemeList' | 'adoptTheme'>;
};

export type SackInfo = {
	name: string;
	/** Reusable widget defs inside; null = the file exists but didn't parse as a sack. */
	widgets: number | null;
	theme: string | null;
	tokens: number;
};

/** One dim summary line for a sack row — what you'd get by importing it. Pure (tested). */
export function sackSummary(info: SackInfo): string {
	if (info.widgets === null) return 'unreadable — not a sack?';
	const parts: string[] = [];
	if (info.widgets) parts.push(`${info.widgets} widget${info.widgets === 1 ? '' : 's'}`);
	if (info.theme) parts.push(`theme “${info.theme}”`);
	if (info.tokens) parts.push(`${info.tokens} token override${info.tokens === 1 ? '' : 's'}`);
	return parts.length ? parts.join(' · ') : 'empty';
}

/** The export name rule, mirroring the backend allowlist (file_io.rs valid_name): 1–64 chars of
 * letters, digits, spaces, `_` and `-`. Returns the user-facing problem, or null when the name is fine. */
export function sackNameError(name: string): string | null {
	const n = name.trim();
	if (!n) return 'Enter a name for the sack';
	if (n.length > 64) return 'Keep the name under 64 characters';
	if (!/^[A-Za-z0-9 _-]+$/.test(n)) return 'Use letters, numbers, spaces, _ or - only';
	return null;
}

/** The one-line result of an import: what landed. Pure (tested). */
export function importSummary(r: {
	widgets: number;
	theme: string | null;
	sandboxed: number;
}): string {
	const parts = [`Imported ${r.widgets} widget${r.widgets === 1 ? '' : 's'}`];
	if (r.theme) parts.push(`theme saved as ${r.theme}`);
	if (r.sandboxed) parts.push(`${r.sandboxed} iframe${r.sandboxed === 1 ? '' : 's'} sandboxed`);
	return parts.join(' · ');
}

/** A result line for the Sacks section: the outcome of the last export / import. */
export type SackNotice = { tone: 'ok' | 'error'; text: string; path?: string };

export type Sacks = {
	/** The saved sacks (name + contents summary), loaded when the Sacks section is open. */
	sackInfos: SackInfo[];
	/** The inline export name field (seeded from the active theme's name) + its validation problem. */
	exportName: string;
	setExportName: (name: string) => void;
	exportNameError: string | null;
	/** Export under `exportName` (validated). Alerts on a mid-def-edit / write failure. */
	exportSack: () => Promise<void>;
	importSack: (name: string) => Promise<void>;
	/** The last export/import outcome, shown inline in the section; null = nothing yet. */
	notice: SackNotice | null;
	clearNotice: () => void;
	/** Open the sacks/ folder in Explorer (the backend `reveal_sacks_dir` command). */
	revealSacksDir: () => Promise<void>;
};

/** Reveal the `sacks/` folder in Explorer. Best-effort (a missing command just logs). */
async function revealSacksDir(): Promise<void> {
	try {
		await invoke(COMMANDS.revealSacksDir);
	} catch (err) {
		console.warn('reveal_sacks_dir failed', err);
	}
}

export function useSacks({
	navSection,
	editingDefId,
	monitorKey,
	selectedTheme,
	library,
	tokenOverrides,
	commitOp,
	themes
}: Deps): Sacks {
	const { themeLabel, setThemeList, adoptTheme } = themes;
	const [sackInfos, setSackInfos] = useState<SackInfo[]>([]);
	const [notice, setNotice] = useState<SackNotice | null>(null);
	const importQueue = useRef(Promise.resolve());
	const importRevision = useRef(0);
	useEffect(
		() => () => {
			importRevision.current++;
		},
		[editingDefId, monitorKey]
	);
	const clearNotice = useCallback(() => setNotice(null), []);
	// The inline export name: seeded from the active theme's label (what the old prompt defaulted to)
	// until the user types their own (null = untouched → use the seed).
	const [exportNameRaw, setExportName] = useState<string | null>(null);
	const exportName = exportNameRaw ?? safeFileStem(themeLabel(selectedTheme), 'my-sack');
	const exportNameError = sackNameError(exportName);

	// Names + a peek inside each (count of defs, theme name, override count) so the Import list can
	// say what a sack contains instead of a bare filename. Sacks are small local JSON; reading each
	// on section-open is cheap. A file that doesn't parse still lists (widgets: null → "unreadable").
	// Pure I/O (no setState) so it can be awaited from an effect's async closure without the compiler
	// treating it as a synchronous effect state update.
	const loadSackInfos = useCallback(async (): Promise<SackInfo[]> => {
		const names = await listSacks();
		return Promise.all(
			names.map(async (name): Promise<SackInfo> => {
				const raw = await readSack(name);
				const sack = raw ? unpackSack(raw) : null;
				if (!sack) return { name, widgets: null, theme: null, tokens: 0 };
				return {
					name,
					widgets: sack.library?.defs.length ?? 0,
					theme: sack.theme?.name ?? null,
					tokens: sack.tokens ? Object.keys(sack.tokens).length : 0
				};
			})
		);
	}, []);
	// Reload the list into state — used by event handlers (exportSack), not from an effect body.
	const refreshSacks = useCallback(async () => {
		setSackInfos(await loadSackInfos());
	}, [loadSackInfos]);

	const exportSack = useCallback(async () => {
		if (editingDefId != null) {
			// Mid def-edit the in-progress def isn't folded back into `library` yet — exporting now would
			// pack the stale pre-edit version. Make the user finish first (matches importSack's guard).
			window.alert('Finish editing the current widget (Done) before exporting a sack.');
			return;
		}
		const problem = sackNameError(exportName);
		if (problem) {
			setNotice({ tone: 'error', text: problem });
			return;
		}
		const name = exportName.trim();
		let existing: string[];
		try {
			existing = await listSacks(true);
		} catch (error) {
			setNotice({ tone: 'error', text: `Could not check existing sacks: ${errorText(error)}` });
			return;
		}
		const exists = existing.some((saved) => saved.toLowerCase() === name.toLowerCase());
		if (exists && !window.confirm(`Overwrite the sack "${name}"?`)) return;
		// Re-read the theme CSS at export time so a not-yet-loaded `themeCss` can't silently drop it. A
		// built-in is baked into the sack under its catalog name (the `builtin:` id never leaves the app).
		// A theme file deleted outside the app leaves the selection dangling: export without it and say
		// so, rather than refusing the whole export. Any other read failure still aborts (no empty CSS).
		let theme: { name: string; css: string } | undefined;
		let missingTheme: string | null = null;
		try {
			if (selectedTheme)
				theme = {
					name: themeLabel(selectedTheme),
					css: await resolveThemeCss(selectedTheme, true)
				};
		} catch (error) {
			if (!(error instanceof ThemeNotFoundError)) {
				setNotice({
					tone: 'error',
					text: `Could not read the theme for export: ${errorText(error)}`
				});
				return;
			}
			missingTheme = themeLabel(selectedTheme);
		}
		const sack = packSack({ name, library, theme, tokens: tokenOverrides });
		const path = await writeSack(name, JSON.stringify(sack, null, '\t'), exists);
		await refreshSacks();
		if (!path) {
			// writeSack swallows the backend error (it logs + returns null): say so plainly, or a failed
			// export reads as a silent success.
			const text = `Could not write the sack "${name}" — check the sacks folder is writable.`;
			setNotice({ tone: 'error', text });
			window.alert(text);
			return;
		}
		const note = missingTheme
			? ` · theme “${missingTheme}” is missing, so the sack has no theme`
			: '';
		setNotice({ tone: 'ok', text: `Exported ${name}${note}`, path });
	}, [editingDefId, exportName, selectedTheme, themeLabel, library, tokenOverrides, refreshSacks]);

	const importSackNow = useCallback(
		async (name: string, current: () => boolean) => {
			if (editingDefId != null) {
				window.alert('Finish editing the current widget (Done) before importing a sack.');
				return;
			}
			const raw = await readSack(name);
			if (!current()) return;
			const unpacked = raw ? unpackSack(raw) : null;
			if (!unpacked) {
				window.alert('Could not read that sack.');
				return;
			}
			// A sack is shared content: its theme CSS is injected verbatim into the studio + overlays, and
			// its widget defs can carry embedded web pages, remote images, service-call buttons and
			// per-widget CSS. ONE confirm states everything (core/sack sackConsentMessage), then the sack
			// is hardened (iframe sandbox forced on, prototype-walking param specs dropped) before merge.
			const consent = sackConsentMessage(unpacked);
			if (consent && !window.confirm(consent)) return;
			const { sack, changed } = sanitizeSack(unpacked);
			// Theme first: resolve a name collision so an import never clobbers an existing user theme.
			let themeName: string | null = null;
			if (sack.theme) {
				const existing = await listThemes(true);
				if (!current()) return;
				// The display name comes from a shared file: fold it to a stem the backend accepts (`Rosé`,
				// `a.b` would otherwise fail valid_name and abort the whole import after consent).
				themeName = unusedFileName(safeFileStem(sack.theme.name, 'theme'), existing, '-imported');
				try {
					await saveThemeCss(themeName, sack.theme.css, false);
				} catch (err) {
					window.alert(`Could not import theme "${themeName}": ${errorText(err)}`);
					return;
				}
				const names = await listThemes();
				if (!current()) return;
				setThemeList(names);
			}
			// One commit applies the persisted parts: merged library + token overrides + selected theme.
			commitOp((s) => {
				const patch: Partial<EditorState> = {};
				if (sack.library?.defs.length) {
					patch.library = mergeLibrary(s.library, sack.library.defs).library;
				}
				if (sack.tokens && Object.keys(sack.tokens).length) {
					patch.tokenOverrides = { ...s.tokenOverrides, ...sack.tokens };
				}
				if (themeName) patch.selectedTheme = themeName;
				return patch;
			});
			// Live-apply the theme CSS (the commit set selectedTheme; mirror it for the live styles).
			if (themeName) await adoptTheme(themeName);
			if (!current()) return;
			setNotice({
				tone: 'ok',
				text: importSummary({
					widgets: sack.library?.defs.length ?? 0,
					theme: themeName,
					sandboxed: changed
				})
			});
		},
		[editingDefId, commitOp, setThemeList, adoptTheme]
	);

	const importSack = useCallback(
		(name: string): Promise<void> => {
			const revision = importRevision.current;
			const current = () => revision === importRevision.current;
			const pending = importQueue.current
				.then(async () => {
					if (current()) await importSackNow(name, current);
				})
				.catch((error: unknown) => {
					if (current())
						setNotice({ tone: 'error', text: `Could not import the sack: ${errorText(error)}` });
				});
			importQueue.current = pending;
			return pending;
		},
		[importSackNow]
	);

	// Load the saved sacks (+ their summaries) when the Sacks section opens. setState lives in the
	// async .then() (not the effect body), and a cancel guard drops a stale load if the section
	// closes / the studio unmounts mid-flight.
	useEffect(() => {
		if (navSection !== 'sacks') return;
		let cancelled = false;
		void loadSackInfos().then((infos) => {
			if (!cancelled) setSackInfos(infos);
		});
		return () => {
			cancelled = true;
		};
	}, [navSection, loadSackInfos]);

	return {
		sackInfos,
		exportName,
		setExportName,
		exportNameError,
		exportSack,
		importSack,
		notice,
		clearNotice,
		revealSacksDir
	};
}
