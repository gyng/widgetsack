// useThemes wires the themes/ file I/O AROUND the selected-theme state, but it carries real logic
// worth pinning: themeLabel (built-in catalog name / '(default)' / filename), the duplicate-name
// collision loop (-copy / -copyN), the destructive-overwrite confirm guard, the built-in FORK
// branch in the editor, the delete-active-theme fallback to default, adoptTheme/setTheme CSS swaps,
// and the per-user-theme swatch effect. We mock only the overlay adapter + window prompts, keep the
// real tokens/builtinThemes core, and assert observable state + the dispatch/commit it drives.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useThemes } from './useThemes';
import type { EditorModel } from './useEditorModel';

const resolveThemeCss = vi.fn<(name: string, requireReadable?: boolean) => Promise<string>>();
const loadThemeCss = vi.fn<(name: string, requireReadable?: boolean) => Promise<string>>();
const listThemes = vi.fn<() => Promise<string[]>>();
const saveThemeCss = vi.fn<(name: string, css: string, overwrite?: boolean) => Promise<void>>();
const deleteThemeCss = vi.fn<(name: string) => Promise<void>>();
vi.mock('../../bridge/themes', () => ({
	resolveThemeCss: (...a: [string, boolean?]) => resolveThemeCss(...a),
	loadThemeCss: (...a: [string, boolean?]) => loadThemeCss(...a),
	listThemes: (...a: []) => listThemes(...a),
	saveThemeCss: (...a: [string, string, boolean?]) => saveThemeCss(...a),
	deleteThemeCss: (...a: [string]) => deleteThemeCss(...a)
}));

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

function setup(opts: { studio?: boolean; selectedTheme?: string } = {}) {
	const dispatch = vi.fn() as unknown as EditorModel['dispatch'];
	// Invoke the run callback like the real reducer does, so the `() => ({})` history-no-op patch
	// arrows execute (they ignore the state arg, so passing none is safe).
	const commitOp = vi.fn((run: (s: never) => unknown) =>
		run(undefined as never)
	) as unknown as EditorModel['commitOp'];
	const hook = renderHook(
		(p: { studio: boolean; selectedTheme: string }) =>
			useThemes({ studio: p.studio, selectedTheme: p.selectedTheme, dispatch, commitOp }),
		{
			initialProps: {
				studio: opts.studio ?? true,
				selectedTheme: opts.selectedTheme ?? ''
			}
		}
	);
	return {
		...hook,
		dispatch: dispatch as unknown as ReturnType<typeof vi.fn>,
		commitOp: commitOp as unknown as ReturnType<typeof vi.fn>
	};
}

beforeEach(() => {
	vi.restoreAllMocks();
	resolveThemeCss.mockReset().mockResolvedValue('/*resolved*/');
	loadThemeCss.mockReset().mockResolvedValue('/*loaded*/');
	listThemes.mockReset().mockResolvedValue([]);
	saveThemeCss.mockReset().mockResolvedValue(undefined);
	deleteThemeCss.mockReset().mockResolvedValue(undefined);
});

describe('theme read failures', () => {
	it.each([false, true])('does not duplicate unreadable CSS (new editor: %s)', async (changed) => {
		const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
		const read = deferred<string>();
		resolveThemeCss.mockReturnValueOnce(read.promise);
		const { result } = setup();
		let copying!: Promise<void>;
		await act(async () => {
			copying = result.current.duplicateTheme('old');
		});
		if (changed) await act(async () => result.current.openThemeEditor('new'));
		await act(async () => {
			read.reject(new Error('Access denied'));
			await copying;
		});
		expect(resolveThemeCss).toHaveBeenCalledWith('old', true);
		expect(saveThemeCss).not.toHaveBeenCalled();
		expect(alert).toHaveBeenCalledTimes(changed ? 0 : 1);
	});

	it('does not open an empty editor when the file cannot be read', async () => {
		const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
		loadThemeCss.mockRejectedValueOnce(new Error('Access denied'));
		const { result } = setup();
		await act(async () => result.current.openThemeEditor('Nord'));
		expect(loadThemeCss).toHaveBeenCalledWith('Nord', true);
		expect(result.current.themeEditorOpen).toBe(false);
		expect(alert).toHaveBeenCalledWith(expect.stringContaining('Access denied'));
	});

	it('does not show a stale read error over a newer editor', async () => {
		const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
		const read = deferred<string>();
		loadThemeCss.mockReturnValueOnce(read.promise);
		const { result } = setup();
		let opening!: Promise<void>;
		act(() => {
			opening = result.current.openThemeEditor('old');
		});
		await act(async () => result.current.openThemeEditor('new'));
		await act(async () => {
			read.reject(new Error('old read failed'));
			await opening;
		});
		expect(alert).not.toHaveBeenCalled();
		expect(result.current.themeDraftName).toBe('new');
	});
});

describe('themeLabel', () => {
	it('maps a built-in selection to its catalog name, blank to (default), and a user name verbatim', () => {
		const { result } = setup({ studio: false });
		expect(result.current.themeLabel('builtin:nord')).toBe('Nord');
		expect(result.current.themeLabel('')).toBe('(default)');
		expect(result.current.themeLabel('mytheme.css')).toBe('mytheme.css');
		// An unknown built-in id falls back to the bare id.
		expect(result.current.themeLabel('builtin:does-not-exist')).toBe('does-not-exist');
	});
});

describe('the live CSS follows selectedTheme (undo/redo of a theme switch)', () => {
	it('re-resolves when selectedTheme changes WITHOUT setTheme/adoptTheme (an undo), once', async () => {
		const { result, rerender } = setup({ selectedTheme: 'builtin:nord' });
		resolveThemeCss.mockClear();
		// The reducer restored the previous theme (Ctrl+Z): only the prop changes.
		rerender({ studio: true, selectedTheme: '' });
		await waitFor(() => expect(result.current.themeCss).toBe('/*resolved*/'));
		expect(resolveThemeCss).toHaveBeenCalledTimes(1);
		expect(resolveThemeCss).toHaveBeenCalledWith('');
		expect(result.current.themeRef.current).toBe('');
	});

	it('does NOT double-resolve a change setTheme already announced', async () => {
		const { result, rerender } = setup({ selectedTheme: '' });
		resolveThemeCss.mockClear();
		await act(async () => {
			const done = result.current.setTheme('builtin:nord'); // writes the ref + resolves itself
			rerender({ studio: true, selectedTheme: 'builtin:nord' }); // its dispatch lands (same batch)
			await done;
		});
		await waitFor(() => expect(result.current.themeCss).toBe('/*resolved*/'));
		expect(resolveThemeCss).toHaveBeenCalledTimes(1);
	});
});

describe('applyTheme / adoptTheme / setTheme (CSS swaps)', () => {
	it('applyTheme re-resolves the CURRENT selection into themeCss', async () => {
		resolveThemeCss.mockResolvedValue('/*current*/');
		const { result } = setup({ selectedTheme: 'builtin:nord' });
		await act(async () => {
			await result.current.applyTheme();
		});
		expect(resolveThemeCss).toHaveBeenCalledWith('builtin:nord');
		expect(result.current.themeCss).toBe('/*current*/');
	});

	it('adoptTheme swaps the live CSS WITHOUT dispatching', async () => {
		resolveThemeCss.mockResolvedValue('/*adopted*/');
		const { result, dispatch } = setup();
		await act(async () => {
			await result.current.adoptTheme('imported');
		});
		expect(result.current.themeCss).toBe('/*adopted*/');
		expect(dispatch).not.toHaveBeenCalled();
	});

	it('setTheme dispatches setTheme, swaps CSS, and commits (a history no-op write)', async () => {
		resolveThemeCss.mockResolvedValue('/*set*/');
		const { result, dispatch, commitOp } = setup();
		await act(async () => {
			await result.current.setTheme('builtin:dark');
		});
		expect(dispatch).toHaveBeenCalledWith({ type: 'setTheme', name: 'builtin:dark' });
		expect(commitOp).toHaveBeenCalledTimes(1);
		await waitFor(() => expect(result.current.themeCss).toBe('/*set*/'));
	});

	it('keeps the latest CSS when rapid selections resolve out of order', async () => {
		const first = deferred<string>();
		const second = deferred<string>();
		resolveThemeCss.mockImplementation((name) =>
			name === 'first' ? first.promise : second.promise
		);
		const { result, commitOp } = setup();
		let firstRun!: Promise<void>;
		let secondRun!: Promise<void>;
		act(() => {
			firstRun = result.current.setTheme('first');
			secondRun = result.current.setTheme('second');
		});
		// Persistence is tied to the selection, not delayed behind stylesheet I/O.
		expect(commitOp).toHaveBeenCalledTimes(2);

		await act(async () => {
			second.resolve('/*second*/');
			await secondRun;
		});
		expect(result.current.themeCss).toBe('/*second*/');

		await act(async () => {
			first.resolve('/*first*/');
			await firstRun;
		});
		expect(result.current.themeCss).toBe('/*second*/');
	});
});

describe('theme editor dialog', () => {
	it('keeps the latest editor target when theme reads finish out of order', async () => {
		const old = deferred<string>();
		loadThemeCss.mockImplementation((name) =>
			name === 'old' ? old.promise : Promise.resolve('/*new*/')
		);
		const { result } = setup();
		let opening!: Promise<void>;
		act(() => {
			opening = result.current.openThemeEditor('old');
		});
		await act(async () => {
			await result.current.openThemeEditor('new');
		});
		act(() => result.current.setThemeDraft('/*new edits*/'));
		await act(async () => {
			old.resolve('/*old*/');
			await opening;
		});
		expect(result.current.themeDraftName).toBe('new');
		expect(result.current.themeDraft).toBe('/*new edits*/');
	});

	it('does not let an old save select a theme or close a newer editor', async () => {
		const saved = deferred<void>();
		const { result, dispatch } = setup();
		await act(async () => {
			await result.current.openThemeEditor('old');
		});
		saveThemeCss.mockReturnValueOnce(saved.promise);
		let saving!: Promise<void>;
		act(() => {
			saving = result.current.saveThemeEditor();
		});
		await act(async () => {
			await result.current.openThemeEditor('new');
		});
		await act(async () => {
			saved.resolve();
			await saving;
		});
		expect(result.current.themeEditorOpen).toBe(true);
		expect(result.current.themeDraftName).toBe('new');
		expect(dispatch).not.toHaveBeenCalled();
	});

	it('does not reopen an editor after it is cancelled during its read', async () => {
		const read = deferred<string>();
		loadThemeCss.mockReturnValueOnce(read.promise);
		const { result } = setup();
		let opening!: Promise<void>;
		act(() => {
			opening = result.current.openThemeEditor('old');
		});
		act(() => result.current.setThemeEditorOpen(false));
		await act(async () => {
			read.resolve('/*old*/');
			await opening;
		});
		expect(result.current.themeEditorOpen).toBe(false);
	});

	it.each(['preflight', 'write', 'catalog', 'css'] as const)(
		'preserves new editor work when a save is pending at %s',
		async (stage) => {
			const waiting = deferred<void>();
			const catalog = deferred<string[]>();
			const css = deferred<string>();
			const { result } = setup();
			await act(async () => {
				await result.current.openThemeEditor('old');
			});
			if (stage === 'write') saveThemeCss.mockReturnValueOnce(waiting.promise);
			if (stage === 'preflight') listThemes.mockReturnValueOnce(catalog.promise);
			if (stage === 'catalog')
				listThemes.mockResolvedValueOnce([]).mockReturnValueOnce(catalog.promise);
			if (stage === 'css') resolveThemeCss.mockReturnValueOnce(css.promise);
			let saving!: Promise<void>;
			await act(async () => {
				saving = result.current.saveThemeEditor();
			});
			act(() => result.current.setThemeDraft('/*new edits*/'));
			await act(async () => {
				waiting.resolve();
				catalog.resolve(['old']);
				css.resolve('/*saved*/');
				await saving;
			});
			expect(result.current.themeEditorOpen).toBe(true);
			expect(result.current.themeDraft).toBe('/*new edits*/');
		}
	);

	it('opens a USER theme in place: seeds the draft from its file CSS', async () => {
		loadThemeCss.mockResolvedValue('.user{}');
		const { result } = setup();
		await act(async () => {
			await result.current.openThemeEditor('mine');
		});
		expect(result.current.themeEditorOpen).toBe(true);
		expect(result.current.themeDraftName).toBe('mine');
		expect(result.current.themeDraft).toBe('.user{}');
		expect(loadThemeCss).toHaveBeenCalledWith('mine', true);
	});

	it('opening a built-in FORKS it: draft seeded from resolved CSS under its catalog name, no in-place save', async () => {
		resolveThemeCss.mockResolvedValue('/*nord css*/');
		const { result } = setup();
		await act(async () => {
			await result.current.openThemeEditor('builtin:nord');
		});
		expect(result.current.themeDraftName).toBe('Nord');
		expect(result.current.themeDraft).toBe('/*nord css*/');
		expect(resolveThemeCss).toHaveBeenCalledWith('builtin:nord', true);
	});

	it('forking an UNKNOWN built-in id falls back to the bare id as the draft name', async () => {
		// builtinIdOf treats any `builtin:` prefix as a built-in; an id with no catalog entry has no
		// name, so the draft name falls back to the bare id (the `?? builtinId` arm).
		const { result } = setup();
		await act(async () => {
			await result.current.openThemeEditor('builtin:ghost');
		});
		expect(result.current.themeDraftName).toBe('ghost');
	});

	it('open then close drives the focus-management effect (both arms)', async () => {
		const { result } = setup();
		await act(async () => {
			await result.current.openThemeEditor('mine'); // open arm
		});
		expect(result.current.themeEditorOpen).toBe(true);
		act(() => result.current.setThemeEditorOpen(false)); // close arm (focus-return)
		expect(result.current.themeEditorOpen).toBe(false);
	});

	it('themeEditorDirty tracks the draft vs what the editor opened with', async () => {
		loadThemeCss.mockResolvedValue('.user{}');
		const { result } = setup();
		expect(result.current.themeEditorDirty).toBe(false); // closed
		await act(async () => {
			await result.current.openThemeEditor('mine');
		});
		expect(result.current.themeEditorDirty).toBe(false); // untouched
		act(() => result.current.setThemeDraft('.user{color:red}'));
		expect(result.current.themeEditorDirty).toBe(true);
		act(() => result.current.setThemeDraft('.user{}'));
		expect(result.current.themeEditorDirty).toBe(false); // typed back to the original
		act(() => result.current.setThemeDraftName('mine-2'));
		expect(result.current.themeEditorDirty).toBe(true);
		act(() => result.current.setThemeEditorOpen(false));
		expect(result.current.themeEditorDirty).toBe(false); // closed → never dirty
	});

	it('opening with NO name + no active theme scaffolds a starter "custom" theme', async () => {
		const { result } = setup({ selectedTheme: '' });
		await act(async () => {
			await result.current.openThemeEditor();
		});
		expect(result.current.themeDraftName).toBe('custom');
		expect(result.current.themeDraft).toContain('--np-accent');
		expect(loadThemeCss).not.toHaveBeenCalled();
	});

	it('saveTheme writes over the file, refreshes the list and selects the theme', async () => {
		const { result, dispatch } = setup();
		listThemes.mockResolvedValue(['mine.css']);
		await act(() => result.current.saveTheme('mine.css', '.x{}'));
		expect(saveThemeCss).toHaveBeenCalledWith('mine.css', '.x{}', true);
		expect(result.current.themeList).toEqual(['mine.css']);
		expect(dispatch).toHaveBeenCalledWith({ type: 'setTheme', name: 'mine.css' });
	});

	it('saveThemeEditor with a blank name is a no-op', async () => {
		const { result } = setup();
		act(() => result.current.setThemeDraftName('   '));
		await act(async () => {
			await result.current.saveThemeEditor();
		});
		expect(saveThemeCss).not.toHaveBeenCalled();
	});

	it('saveThemeEditor writes, refreshes the list, dispatches the selection, and commits', async () => {
		listThemes.mockResolvedValueOnce([]).mockResolvedValue(['fresh']);
		loadThemeCss.mockResolvedValue('.fresh{}');
		const { result, dispatch, commitOp } = setup();
		act(() => {
			result.current.setThemeDraftName('fresh');
			result.current.setThemeDraft('.fresh{}');
		});
		await act(async () => {
			await result.current.saveThemeEditor();
		});
		expect(saveThemeCss).toHaveBeenCalledWith('fresh', '.fresh{}', false);
		expect(dispatch).toHaveBeenCalledWith({ type: 'setTheme', name: 'fresh' });
		expect(commitOp).toHaveBeenCalledTimes(1);
		expect(result.current.themeEditorOpen).toBe(false);
		await waitFor(() => expect(result.current.themeList).toEqual(['fresh']));
	});

	it('refuses to save a draft whose braces, comment or string never close (it would break every style after it)', async () => {
		const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
		const { result, dispatch } = setup();
		act(() => {
			result.current.setThemeEditorOpen(true);
			result.current.setThemeDraftName('broken');
			result.current.setThemeDraft(':root { --np-accent: gold');
		});
		expect(result.current.themeDraftError).toBe('1 unclosed "{"');
		await act(async () => {
			await result.current.saveThemeEditor();
		});
		expect(saveThemeCss).not.toHaveBeenCalled();
		expect(dispatch).not.toHaveBeenCalled();
		expect(result.current.themeEditorOpen).toBe(true);
		expect(alert).toHaveBeenCalledWith(expect.stringContaining('1 unclosed "{"'));
		act(() => result.current.setThemeDraft(':root { --np-accent: gold }'));
		expect(result.current.themeDraftError).toBeNull();
	});

	it('keeps the editor and draft open when persistence fails', async () => {
		const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
		saveThemeCss.mockRejectedValue(new Error('disk full'));
		const { result, dispatch, commitOp } = setup();
		act(() => {
			result.current.setThemeEditorOpen(true);
			result.current.setThemeDraftName('fresh');
			result.current.setThemeDraft('.fresh{}');
		});

		await act(async () => {
			await result.current.saveThemeEditor();
		});

		expect(result.current.themeEditorOpen).toBe(true);
		expect(result.current.themeDraft).toBe('.fresh{}');
		expect(dispatch).not.toHaveBeenCalled();
		expect(commitOp).not.toHaveBeenCalled();
		expect(alert).toHaveBeenCalledWith(expect.stringContaining('disk full'));
	});

	it('saveThemeEditor confirms before clobbering a DIFFERENT existing theme; declining aborts', async () => {
		const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
		const { result } = setup();
		// The editor list already has "taken"; the user types that name while opened on nothing.
		act(() => result.current.setThemeList(['taken']));
		act(() => result.current.setThemeDraftName('taken'));
		await act(async () => {
			await result.current.saveThemeEditor();
		});
		expect(confirm).toHaveBeenCalled();
		expect(saveThemeCss).not.toHaveBeenCalled();
	});

	it('requires overwrite confirmation for a filename that differs only by case', async () => {
		const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
		const { result } = setup();
		act(() => {
			result.current.setThemeList(['taken']);
			result.current.setThemeDraftName('TAKEN');
		});
		await act(async () => {
			await result.current.saveThemeEditor();
		});
		expect(confirm).toHaveBeenCalled();
		expect(saveThemeCss).not.toHaveBeenCalled();
	});

	it('saveThemeEditor proceeds past the overwrite confirm when accepted', async () => {
		vi.spyOn(window, 'confirm').mockReturnValue(true);
		listThemes.mockResolvedValue(['taken']);
		const { result } = setup();
		act(() => result.current.setThemeList(['taken']));
		act(() => result.current.setThemeDraftName('taken'));
		await act(async () => {
			await result.current.saveThemeEditor();
		});
		expect(saveThemeCss).toHaveBeenCalledWith('taken', expect.any(String), true);
	});
});

describe('fresh filename checks', () => {
	it.each(['save', 'duplicate'] as const)('stops %s when discovery fails', async (action) => {
		vi.spyOn(window, 'alert').mockImplementation(() => undefined);
		listThemes.mockRejectedValueOnce(new Error('Access denied'));
		const { result, commitOp } = setup();
		act(() => result.current.setThemeDraftName('new'));
		await act(async () => {
			if (action === 'save') await result.current.saveThemeEditor();
			else await result.current.duplicateTheme('base');
		});
		expect(saveThemeCss).not.toHaveBeenCalled();
		expect(commitOp).not.toHaveBeenCalled();
		expect(listThemes).toHaveBeenCalledWith(true);
	});

	it('checks disk names before overwriting a theme absent from the displayed list', async () => {
		const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
		listThemes.mockResolvedValue(['NEW']);
		const { result } = setup();
		act(() => result.current.setThemeDraftName('new'));
		await act(async () => result.current.saveThemeEditor());
		expect(confirm).toHaveBeenCalled();
		expect(saveThemeCss).not.toHaveBeenCalled();
	});
});

describe('duplicateTheme', () => {
	it.each(['preflight', 'css', 'write', 'catalog'] as const)(
		'does not open a duplicate over a newer editor after a delayed %s',
		async (stage) => {
			const saved = deferred<void>();
			const listed = deferred<string[]>();
			const css = deferred<string>();
			if (stage === 'write') saveThemeCss.mockReturnValueOnce(saved.promise);
			if (stage === 'preflight') listThemes.mockReturnValueOnce(listed.promise);
			if (stage === 'catalog')
				listThemes.mockResolvedValueOnce([]).mockReturnValueOnce(listed.promise);
			if (stage === 'css') resolveThemeCss.mockReturnValueOnce(css.promise);
			const { result } = setup();
			let duplicating!: Promise<void>;
			await act(async () => {
				duplicating = result.current.duplicateTheme('builtin:nord');
			});
			await act(async () => {
				await result.current.openThemeEditor('new');
			});
			await act(async () => {
				saved.resolve();
				listed.resolve(['Nord-copy']);
				css.resolve('/*old*/');
				await duplicating;
			});
			expect(result.current.themeDraftName).toBe('new');
			expect(result.current.themeEditorOpen).toBe(true);
		}
	);

	it('saves to a free "<label>-copy" stem and opens the copy for editing', async () => {
		resolveThemeCss.mockResolvedValue('/*src*/');
		listThemes.mockResolvedValueOnce([]).mockResolvedValue(['nord-copy']);
		const { result } = setup();
		await act(async () => {
			await result.current.duplicateTheme('builtin:nord');
		});
		// Built-in duplicates under its catalog label, not the builtin: id.
		expect(saveThemeCss).toHaveBeenCalledWith('Nord-copy', '/*src*/', false);
		expect(result.current.themeEditorOpen).toBe(true);
	});

	it('bumps the suffix (-copy2, -copy3…) past names already taken', async () => {
		resolveThemeCss.mockResolvedValue('/*src*/');
		const { result } = setup();
		// Seed the editor's themeList so the collision loop has to skip -copy and -copy2.
		act(() => result.current.setThemeList(['base-copy', 'base-copy2']));
		await act(async () => {
			await result.current.duplicateTheme('base');
		});
		expect(saveThemeCss).toHaveBeenCalledWith('base-copy3', '/*src*/', false);
	});

	it('reports a duplicate failure and leaves the editor closed', async () => {
		const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
		saveThemeCss.mockRejectedValueOnce(new Error('disk full'));
		const { result } = setup();
		await act(async () => {
			await result.current.duplicateTheme('base');
		});

		expect(alert).toHaveBeenCalledWith('Could not duplicate theme "base": Error: disk full');
		expect(result.current.themeEditorOpen).toBe(false);
		expect(listThemes).toHaveBeenCalledWith(true);
	});
});

describe('deleteTheme', () => {
	it('confirms first; declining skips the delete', async () => {
		vi.spyOn(window, 'confirm').mockReturnValue(false);
		const { result } = setup();
		await act(async () => {
			await result.current.deleteTheme('mine');
		});
		expect(deleteThemeCss).not.toHaveBeenCalled();
	});

	it('deletes + refreshes the list; a non-active theme leaves the selection alone', async () => {
		vi.spyOn(window, 'confirm').mockReturnValue(true);
		listThemes.mockResolvedValue(['other']);
		const { result, dispatch } = setup({ selectedTheme: 'active' });
		await act(async () => {
			await result.current.deleteTheme('mine'); // not the active one
		});
		expect(deleteThemeCss).toHaveBeenCalledWith('mine');
		await waitFor(() => expect(result.current.themeList).toEqual(['other']));
		expect(dispatch).not.toHaveBeenCalled(); // selection untouched
	});

	it('preserves an active theme when the filesystem delete fails', async () => {
		vi.spyOn(window, 'confirm').mockReturnValue(true);
		const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
		deleteThemeCss.mockRejectedValue(new Error('locked'));
		const { result, dispatch, commitOp } = setup({ selectedTheme: 'mine' });

		await act(async () => {
			await result.current.deleteTheme('mine');
		});

		expect(dispatch).not.toHaveBeenCalled();
		expect(commitOp).not.toHaveBeenCalled();
		expect(alert).toHaveBeenCalledWith(expect.stringContaining('locked'));
	});

	it('deleting the ACTIVE theme falls back to (default): dispatch setTheme "" + clears CSS', async () => {
		vi.spyOn(window, 'confirm').mockReturnValue(true);
		listThemes.mockResolvedValue([]);
		const { result, dispatch, commitOp } = setup({ selectedTheme: 'mine' });
		// themeRef tracks selectedTheme; deleting it must reset to default.
		await act(async () => {
			await result.current.deleteTheme('mine');
		});
		expect(dispatch).toHaveBeenCalledWith({ type: 'setTheme', name: '' });
		expect(commitOp).toHaveBeenCalledTimes(1);
		expect(result.current.themeCss).toBe('');
	});
});

describe('per-user-theme swatches', () => {
	it('parses a {bg,accent,fg} swatch for each theme once the list is set (studio only)', async () => {
		loadThemeCss.mockImplementation(async (name: string) =>
			name === 'a'
				? ':root{--ui-bg:#101010;--np-accent:#ff0000;--np-fg:#eeeeee}'
				: ':root{--np-accent:#00ff00}'
		);
		const { result } = setup({ studio: true });
		act(() => result.current.setThemeList(['a', 'b']));
		await waitFor(() => expect(Object.keys(result.current.userThemeSwatches)).toHaveLength(2));
		expect(result.current.userThemeSwatches.a).toEqual({
			bg: '#101010',
			accent: '#ff0000',
			fg: '#eeeeee'
		});
		// Missing tokens fall back to the defaults inside swatchFromTokens.
		expect(result.current.userThemeSwatches.b.accent).toBe('#00ff00');
	});

	it('marks a theme that is always moving', async () => {
		loadThemeCss.mockResolvedValue(':root { --np-shader: overdrive; }');
		const { result } = setup({ studio: true });
		act(() => result.current.setThemeList(['a']));
		await waitFor(() => expect(result.current.userThemeSwatches.a?.moves).toBe(true));
	});

	it('does not compute swatches outside the studio', async () => {
		const { result } = setup({ studio: false });
		act(() => result.current.setThemeList(['a']));
		// Give any (suppressed) async effect a tick; loadThemeCss must not have been called for swatches.
		await act(async () => {
			await Promise.resolve();
		});
		expect(result.current.userThemeSwatches).toEqual({});
	});
});
