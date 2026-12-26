// Studio's theme state + actions: the user-theme list + per-theme swatches, the set/duplicate/delete
// actions, and the theme-editor dialog state. The active theme's CSS is useThemeCss. The
// SELECTED theme name itself stays in the editor model (it persists with the layout); this hook
// owns the side-effects around it — resolving CSS, the themes/ file I/O, and the editor draft.
import { t } from '../../core/i18n';
import { errorText } from '../../core/errorText';
import { alwaysMoves } from '../../core/effect';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
	deleteThemeCss,
	listThemes,
	loadThemeCss,
	resolveThemeCss,
	saveThemeCss
} from '../../bridge/themes';
import { parseTokens, swatchFromTokens, type Swatch } from '../../core/tokens';
import { useThemeCss, type ThemeCss } from './useThemeCss';
import { unusedFileName } from '../../core/fileNames';
import { cssBraceImbalance } from '../../core/style';
import { builtinById, DEFAULT_THEME_CSS, builtinIdOf } from '../../core/builtinThemes';
import type { EditorModel } from './useEditorModel';

type Deps = {
	selectedTheme: string;
	dispatch: EditorModel['dispatch'];
	commitOp: EditorModel['commitOp'];
};

type UserSwatch = Swatch & { moves?: boolean };
export type Themes = ThemeCss & {
	themeList: string[];
	setThemeList: (names: string[]) => void;
	/** Per-USER-theme {bg,accent,fg} swatch for the picker + app-bar dropdown, and whether it moves. */
	userThemeSwatches: Record<string, UserSwatch>;
	/** Display label for a selection string (built-in catalog name / 'Default' / bare filename). */
	themeLabel: (name: string) => string;
	/** User picked a theme: dispatch + apply CSS + commit (a history no-op that triggers a write). */
	setTheme: (name: string) => Promise<void>;
	// The theme-editor dialog (a real focus-managed dialog).
	themeEditorOpen: boolean;
	setThemeEditorOpen: (open: boolean) => void;
	themeDraft: string;
	setThemeDraft: (css: string) => void;
	themeDraftName: string;
	setThemeDraftName: (name: string) => void;
	/** The draft (name or CSS) differs from what the editor opened with — the close paths confirm. */
	themeEditorDirty: boolean;
	/** Why the open draft can't be saved (unclosed `{` / comment), or null when it can. */
	themeDraftError: string | null;
	openThemeEditor: (name?: string) => Promise<void>;
	saveThemeEditor: () => Promise<void>;
	/** Write `css` as the user theme `name`, replacing one of that name, and select it. */
	saveTheme: (name: string, css: string) => Promise<void>;
	duplicateTheme: (name: string) => Promise<void>;
	deleteTheme: (name: string) => Promise<void>;
};

export function useThemes({ selectedTheme, dispatch, commitOp }: Deps): Themes {
	const [themeList, setThemeList] = useState<string[]>([]);
	// Per-USER-theme {bg,accent,fg} swatch for the picker + app-bar dropdown (built-ins carry their
	// own). Parsed from each theme's CSS by the effect below; absent until then → a neutral chip.
	const [userThemeSwatches, setUserThemeSwatches] = useState<Record<string, UserSwatch>>({});

	const { themeCss, themeRef, applyTheme, adoptTheme } = useThemeCss(selectedTheme);
	const editorRequestRef = useRef(0);
	useEffect(
		() => () => {
			editorRequestRef.current++;
		},
		[]
	);
	// Display label for a selection string: a built-in shows its catalog name, '' is the default
	// reset, and a user theme is its bare filename. Also the basis for fork/export filenames.
	const themeLabel = useCallback((name: string): string => {
		const id = builtinIdOf(name);
		if (id) return builtinById(id)?.name ?? id;
		return name || t('Default');
	}, []);

	const setTheme = useCallback(
		async (name: string) => {
			dispatch({ type: 'setTheme', name });
			// Persist the selection immediately; stylesheet I/O is a presentation side effect and must
			// neither delay the write nor let an older resolution overwrite a newer selection.
			commitOp(() => ({}));
			await adoptTheme(name);
		},
		[dispatch, commitOp, adoptTheme]
	);

	// Theme editor (item 5). A real (focus-managed) dialog: autofocus on open, focus-return on
	// close, Esc-to-close handled locally (useKeyboard suppresses registry controls while a field
	// is focused).
	const [themeEditorOpen, setEditorOpen] = useState(false);
	const setThemeEditorOpen = useCallback((open: boolean) => {
		editorRequestRef.current++;
		setEditorOpen(open);
	}, []);
	const [themeDraft, setThemeDraft] = useState('');
	const [themeDraftName, setThemeDraftName] = useState('');
	useEffect(() => {
		editorRequestRef.current++;
	}, [themeDraft, themeDraftName]);
	// The theme whose CSS we opened in the editor ('' = a brand-new theme). Used to tell an in-place
	// save (no surprise) from a save that would clobber a DIFFERENT existing theme (confirm first).
	const [themeOpenedName, setThemeOpenedName] = useState('');
	// What the editor opened with (name + CSS), so a close can tell edits from a no-change dismiss.
	const [themeOpened, setThemeOpened] = useState<{ name: string; css: string }>({
		name: '',
		css: ''
	});
	const themeEditorDirty =
		themeEditorOpen && (themeDraftName !== themeOpened.name || themeDraft !== themeOpened.css);
	const themeTriggerRef = useRef<HTMLElement | null>(null);
	const themeOpenPrev = useRef(false);
	useEffect(() => {
		// Opening is the dialog's job (it focuses its name field); closing returns to the control that opened it.
		if (!themeEditorOpen && themeOpenPrev.current) themeTriggerRef.current?.focus?.();
		themeOpenPrev.current = themeEditorOpen;
	}, [themeEditorOpen]);
	// Open the editor on a SPECIFIC theme (the per-row ✎) or, with no name, the active theme (the
	// toolbar button) — '' falls through to a starter scaffold for a new theme.
	const openThemeEditor = useCallback(
		async (name?: string) => {
			const request = ++editorRequestRef.current;
			themeTriggerRef.current = document.activeElement as HTMLElement;
			const target = name ?? selectedTheme;
			const builtinId = builtinIdOf(target);
			let opened: { name: string; css: string };
			try {
				if (builtinId) {
					// Built-ins are immutable: opening one in the editor FORKS it into a new user theme. Seed
					// the draft from the preset's CSS under its name, and treat it as brand-new (no in-place
					// save).
					opened = {
						name: builtinById(builtinId)?.name ?? builtinId,
						css: await resolveThemeCss(target, true)
					};
				} else {
					opened = {
						name: target || 'custom',
						css: target ? await loadThemeCss(target, true) : DEFAULT_THEME_CSS
					};
				}
			} catch (error) {
				if (request === editorRequestRef.current)
					window.alert(`Could not open theme "${target}": ${errorText(error)}`);
				return;
			}
			if (request !== editorRequestRef.current) return;
			setThemeOpenedName(builtinId ? '' : target);
			setThemeDraftName(opened.name);
			setThemeDraft(opened.css);
			setThemeOpened(opened);
			setEditorOpen(true);
		},
		[selectedTheme]
	);
	const themeDraftError = themeEditorOpen ? cssBraceImbalance(themeDraft) : null;
	const saveThemeEditor = useCallback(async () => {
		const request = editorRequestRef.current;
		const name = themeDraftName.trim();
		if (!name) return;
		// The theme shares one <style> with every token override and widget style: a draft with an
		// unclosed `{` or comment would be dropped at render anyway, so don't save it.
		const problem = cssBraceImbalance(themeDraft);
		if (problem) {
			window.alert(`Fix the theme CSS before saving: ${problem}.`);
			return;
		}
		let existing: string[];
		try {
			existing = await listThemes(true);
		} catch (error) {
			window.alert(`Could not check existing themes: ${errorText(error)}`);
			return;
		}
		if (request !== editorRequestRef.current) return;
		// Guard a destructive overwrite: saving under a name that already exists AND isn't the theme
		// we opened in place. (Re-saving the theme you're editing under its own name is expected.)
		const inPlace = name.toLowerCase() === themeOpenedName.toLowerCase();
		const exists = [...themeList, ...existing].some(
			(saved) => saved.toLowerCase() === name.toLowerCase()
		);
		if (!inPlace && exists) {
			if (!window.confirm(`Overwrite the existing theme "${name}"?`)) return;
		}
		try {
			await saveThemeCss(name, themeDraft, inPlace || exists);
		} catch (err) {
			window.alert(`Could not save theme "${name}": ${errorText(err)}`);
			return;
		}
		if (request !== editorRequestRef.current) return;
		const names = await listThemes();
		if (request !== editorRequestRef.current) return;
		setThemeList(names);
		dispatch({ type: 'setTheme', name });
		commitOp(() => ({})); // saveLayout()
		await adoptTheme(name);
		if (request === editorRequestRef.current) setEditorOpen(false);
	}, [themeDraftName, themeDraft, themeOpenedName, themeList, dispatch, commitOp, adoptTheme]);
	const saveTheme = useCallback(
		async (name: string, css: string) => {
			await saveThemeCss(name, css, true);
			setThemeList(await listThemes());
			await setTheme(name);
		},
		[setTheme]
	);
	// Duplicate a theme to a free "<name>-copy" stem and open the copy for editing.
	const duplicateTheme = useCallback(
		async (name: string) => {
			const request = ++editorRequestRef.current;
			const base = themeLabel(name).replace(/^\(default\)$/, 'theme');
			let candidate: string;
			try {
				const existing = await listThemes(true);
				if (request !== editorRequestRef.current) return;
				candidate = unusedFileName(base, [...themeList, ...existing], '-copy', true);
				const css = await resolveThemeCss(name, true);
				if (request !== editorRequestRef.current) return;
				await saveThemeCss(candidate, css, false);
			} catch (err) {
				if (request === editorRequestRef.current)
					window.alert(`Could not duplicate theme "${name}": ${errorText(err)}`);
				return;
			}
			if (request !== editorRequestRef.current) return;
			const names = await listThemes();
			if (request !== editorRequestRef.current) return;
			setThemeList(names);
			await openThemeEditor(candidate);
		},
		[themeList, themeLabel, openThemeEditor]
	);
	// Delete a theme's file (after a confirm). If it was the active theme, fall back to (default) so
	// the picker + overlays don't dangle on a now-missing name.
	const deleteTheme = useCallback(
		async (name: string) => {
			if (!window.confirm(`Delete the theme "${name}"? This removes themes/${name}.css.`)) return;
			try {
				await deleteThemeCss(name);
			} catch (err) {
				window.alert(`Could not delete theme "${name}": ${errorText(err)}`);
				return;
			}
			setThemeList(await listThemes());
			if (themeRef.current === name) {
				dispatch({ type: 'setTheme', name: '' });
				commitOp(() => ({}));
				await adoptTheme('');
			}
		},
		[themeRef, dispatch, commitOp, adoptTheme]
	);

	// Parse a {bg,accent,fg} swatch for each USER theme (built-ins carry their own) — load each
	// theme's CSS once and extract its tokens. Runs whenever the theme list changes (NOT gated on
	// the Themes section) so BOTH the panel picker AND the app-bar dropdown have swatches.
	useEffect(() => {
		let cancelled = false;
		Promise.all(
			themeList.map(async (n) => {
				const css = await loadThemeCss(n);
				const swatch: UserSwatch = swatchFromTokens(parseTokens(css));
				return [n, alwaysMoves(css) ? { ...swatch, moves: true } : swatch] as const;
			})
		).then((entries) => {
			if (!cancelled) setUserThemeSwatches(Object.fromEntries(entries));
		});
		return () => {
			cancelled = true;
		};
	}, [themeList]);

	return {
		themeCss,
		themeList,
		setThemeList,
		userThemeSwatches,
		themeRef,
		applyTheme,
		themeLabel,
		adoptTheme,
		setTheme,
		themeEditorOpen,
		setThemeEditorOpen,
		themeDraft,
		setThemeDraft,
		themeDraftName,
		setThemeDraftName,
		themeEditorDirty,
		themeDraftError,
		openThemeEditor,
		saveThemeEditor,
		saveTheme,
		duplicateTheme,
		deleteTheme
	};
}
