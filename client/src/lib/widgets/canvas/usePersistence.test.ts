// usePersistence is the one disk-touching seam, but it's not *just* glue: persistToDisk /
// writeBaseline assemble the widgets.json object from the live editor state with real branch logic
// (theme lock placement, the mid-def-edit library fold, the cross-monitor `extras` merge, the
// conditional theme/themeLock/tokens fields) and re-read + merge the OTHER monitors off disk. We
// mock only the Tauri `invoke` adapter, then assert the exact JSON handed to save_layout and the
// success/failure boolean contract. The debounce timer is driven with fake timers.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { usePersistence } from './usePersistence';
import { COMMANDS } from '../../bridge/contract';
import { container, leaf, type Library, type MonitorLayout } from '../../core/layoutTree';
import { createWidget } from '../../core/widget';
import type { Baseline, EditorState, Extra } from './types';

// One mocked Tauri command surface for the whole file. invoke(loadLayout) returns whatever
// `loadLayoutRaw` is set to (the on-disk file); invoke(saveLayout) records its args and resolves
// (or rejects when `saveRejects`) so we can read back the written JSON + the resolved boolean.
const invoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({
	invoke: (...args: unknown[]) => invoke(...args)
}));

let loadLayoutRaw: string | null = null;
let saveRejects = false;
let savedContents: string | null = null;
let savedTouchedMonitors: string[] | undefined;
let savedTouchedGlobals: string[] | undefined;

beforeEach(() => {
	loadLayoutRaw = null;
	saveRejects = false;
	savedContents = null;
	savedTouchedMonitors = undefined;
	savedTouchedGlobals = undefined;
	invoke.mockReset();
	invoke.mockImplementation(
		async (
			cmd: string,
			args?: { contents?: string; touchedMonitors?: string[]; touchedGlobals?: string[] }
		) => {
			if (cmd === COMMANDS.loadLayout) return loadLayoutRaw;
			if (cmd === COMMANDS.saveLayout) {
				if (saveRejects) throw new Error('save_layout rejected');
				savedContents = args?.contents ?? null;
				savedTouchedMonitors = args?.touchedMonitors;
				savedTouchedGlobals = args?.touchedGlobals;
				return undefined;
			}
			throw new Error(`unexpected command ${cmd}`);
		}
	);
});
afterEach(() => {
	vi.useRealTimers();
	// A console.warn spy a test forgot to restore would otherwise carry its call count into the next
	// test (vi.spyOn on an already-spied method returns the same spy).
	vi.restoreAllMocks();
});

// The parsed object handed to save_layout (the last write).
function written(): Record<string, unknown> {
	expect(savedContents).not.toBeNull();
	return JSON.parse(savedContents!) as Record<string, unknown>;
}

// A monitor with one docked text widget.
function monitorWith(id = 'w1'): MonitorLayout {
	return {
		root: container('root', 'col', [leaf(createWidget('text', id))], { align: 'stretch' }),
		floating: []
	};
}

// A minimal EditorState — only the persistence-relevant slice is read by the hook.
function editorState(over: Partial<EditorState> = {}): EditorState {
	return {
		mode: { kind: 'layout' },
		monitor: monitorWith(),
		library: undefined,
		selectedId: null,
		selectedIds: [],
		lastPrimary: null,
		selectedTheme: '',
		themeLock: true,
		tokenOverrides: {},
		undoStack: [],
		redoStack: [],
		lastSnap: null,
		historyReady: true,
		savedBaseline: null,
		pendingExtras: [],
		saveSeq: 0,
		studio: true,
		...over
	};
}

describe('persistToDisk — widgets.json assembly', () => {
	it('writes version 2 + this monitor under its key, and omits theme/library/tokens when bare', async () => {
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		let ok = false;
		await act(async () => {
			ok = await result.current.persistToDisk([]);
		});
		expect(ok).toBe(true);
		const out = written();
		expect(out.version).toBe(2);
		// LOCKED + no selected theme + no tokens + no library → only version + monitors are written.
		expect(out).not.toHaveProperty('theme');
		expect(out).not.toHaveProperty('themeLock');
		expect(out).not.toHaveProperty('tokens');
		expect(savedTouchedMonitors).toEqual(['mon-A']);
		expect(out).not.toHaveProperty('library');
		const monitors = out.monitors as Record<string, MonitorLayout>;
		expect(Object.keys(monitors)).toEqual(['mon-A']);
		// A locked theme strips any per-monitor `theme` field off the record.
		expect(monitors['mon-A']).not.toHaveProperty('theme');
	});

	it('LOCKED: the selection becomes the GLOBAL theme and the monitor record carries none', async () => {
		const { result } = renderHook(() =>
			usePersistence(
				editorState({
					themeLock: true,
					selectedTheme: 'builtin:nord',
					// The theme is promoted only as an edit against a loaded baseline.
					savedBaseline: {
						monitor: monitorWith(),
						library: undefined,
						theme: '',
						themeLock: true,
						tokens: {}
					}
				}),
				'mon-A'
			)
		);
		await act(async () => {
			await result.current.persistToDisk([]);
		});
		const out = written();
		expect(out.theme).toBe('builtin:nord');
		expect(out).not.toHaveProperty('themeLock'); // absent ⇒ locked (the default)
		const monitors = out.monitors as Record<string, MonitorLayout>;
		expect(monitors['mon-A']).not.toHaveProperty('theme');
	});

	it('UNLOCKED: the selection pins onto THIS monitor and themeLock:false is written', async () => {
		const { result } = renderHook(() =>
			usePersistence(editorState({ themeLock: false, selectedTheme: 'mytheme' }), 'mon-A')
		);
		await act(async () => {
			await result.current.persistToDisk([]);
		});
		const out = written();
		expect(out.themeLock).toBe(false);
		const monitors = out.monitors as Record<string, MonitorLayout>;
		expect((monitors['mon-A'] as MonitorLayout).theme).toBe('mytheme');
		// The selection is NOT promoted to the global theme when unlocked (none on disk → none global).
		expect(out).not.toHaveProperty('theme');
	});

	it('writes library + tokens when present', async () => {
		const library: Library = { version: 1, defs: [] };
		const { result } = renderHook(() =>
			usePersistence(editorState({ library, tokenOverrides: { '--accent': '#f00' } }), 'mon-A')
		);
		await act(async () => {
			await result.current.persistToDisk([]);
		});
		const out = written();
		expect(out.library).toEqual(library);
		expect(out.tokens).toEqual({ '--accent': '#f00' });
	});

	it('merges the OTHER monitors + library + global theme already on disk', async () => {
		// The file already holds monitor mon-B, a library, and a global theme; persistToDisk must
		// re-read and preserve them while replacing only mon-A.
		const fileLib: Library = { version: 1, defs: [] };
		loadLayoutRaw = JSON.stringify({
			version: 2,
			monitors: { 'mon-B': monitorWith('other') },
			library: fileLib,
			theme: 'builtin:dark'
		});
		// Unlocked here so the GLOBAL theme falls back to the file's existing global (inherit-default).
		const { result } = renderHook(() =>
			usePersistence(
				editorState({
					themeLock: false,
					savedBaseline: {
						monitor: monitorWith(),
						library: undefined,
						theme: '',
						themeLock: false,
						globalTheme: 'builtin:dark',
						tokens: {}
					}
				}),
				'mon-A'
			)
		);
		await act(async () => {
			await result.current.persistToDisk([]);
		});
		const out = written();
		const monitors = out.monitors as Record<string, MonitorLayout>;
		expect(Object.keys(monitors).sort()).toEqual(['mon-A', 'mon-B']);
		expect(out.library).toEqual(fileLib); // editor had no library → fell back to the file's
		expect(out.theme).toBe('builtin:dark'); // unlocked → keep the file's global as inherit-default
	});

	it('appends a cross-monitor `extra` leaf onto its target monitor without clobbering this one', async () => {
		const extras: Extra[] = [
			{
				key: 'mon-B',
				area: { x: 0, y: 0, w: 1920, h: 1080 },
				leaf: leaf(createWidget('text', 'moved'))
			}
		];
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		await act(async () => {
			await result.current.persistToDisk(extras);
		});
		const monitors = written().monitors as Record<string, MonitorLayout>;
		expect(monitors['mon-A']).toBeDefined();
		expect(monitors['mon-B'].floating?.map((l) => l.id)).toEqual(['moved']);
		// That one was bare: it is a grid now, with the widget in its cells.
		expect(monitors['mon-B']).toMatchObject({ mode: 'grid', grid: { cols: 12 } });
	});

	it('an extra whose key === this monitor is skipped (no double-append)', async () => {
		const extras: Extra[] = [
			{
				key: 'mon-A',
				area: { x: 0, y: 0, w: 1920, h: 1080 },
				leaf: leaf(createWidget('text', 'dup'))
			}
		];
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		await act(async () => {
			await result.current.persistToDisk(extras);
		});
		const monitors = written().monitors as Record<string, MonitorLayout>;
		// mon-A is the editor's own monitor (one widget), NOT the extra'd one.
		expect(monitors['mon-A'].root.children.map((c) => c.id)).toEqual(['w1']);
	});

	it('mid def-edit: folds the in-progress def child back into the library and persists the REAL monitor', async () => {
		const editingChild = container('def-root', 'row', [leaf(createWidget('text', 'inner'))]);
		const library: Library = {
			version: 1,
			defs: [{ id: 'd1', name: 'D1', size: { w: 200, h: 100 }, child: container('old', 'col', []) }]
		};
		const realMonitor = monitorWith('real-widget');
		const { result } = renderHook(() =>
			usePersistence(
				editorState({
					mode: {
						kind: 'definition',
						defId: 'd1',
						desktop: realMonitor,
						baseline: { root: editingChild, floating: [] }
					},
					library,
					monitor: { root: editingChild, floating: [] }
				}),
				'mon-A'
			)
		);
		await act(async () => {
			await result.current.persistToDisk([]);
		});
		const out = written();
		const outLib = out.library as Library;
		// The def's child was replaced with the scoped editing tree…
		expect(outLib.defs[0].child).toEqual(editingChild);
		// …and the REAL monitor (savedMonitor), not the scoped tree, is what got written.
		const monitors = out.monitors as Record<string, MonitorLayout>;
		expect(monitors['mon-A'].root.children.map((c) => c.id)).toEqual(['real-widget']);
	});

	it('folds only the matching def, leaving sibling defs untouched', async () => {
		const editingChild = container('def-root', 'row', []);
		const sibling = {
			id: 'd2',
			name: 'D2',
			size: { w: 10, h: 10 },
			child: container('s', 'col', [])
		};
		const library: Library = {
			version: 1,
			defs: [
				{ id: 'd1', name: 'D1', size: { w: 1, h: 1 }, child: container('old', 'col', []) },
				sibling
			]
		};
		const { result } = renderHook(() =>
			usePersistence(
				editorState({
					mode: {
						kind: 'definition',
						defId: 'd1',
						desktop: monitorWith('real'),
						baseline: { root: editingChild, floating: [] }
					},
					library,
					monitor: { root: editingChild, floating: [] }
				}),
				'mon-A'
			)
		);
		await act(async () => {
			await result.current.persistToDisk([]);
		});
		const outLib = written().library as Library;
		expect(outLib.defs[0].child).toEqual(editingChild); // d1 folded
		expect(outLib.defs[1]).toEqual(sibling); // d2 passed through unchanged
	});

	it('appends an extra alongside the on-disk monitor’s EXISTING floating leaves', async () => {
		// mon-B already has a floating leaf on disk → the extra is appended after it (no clobber).
		loadLayoutRaw = JSON.stringify({
			version: 2,
			monitors: {
				'mon-B': {
					root: container('root', 'col', []),
					floating: [leaf(createWidget('text', 'pre'))]
				}
			}
		});
		const extras: Extra[] = [
			{
				key: 'mon-B',
				area: { x: 0, y: 0, w: 1920, h: 1080 },
				leaf: leaf(createWidget('text', 'added'))
			}
		];
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		await act(async () => {
			await result.current.persistToDisk(extras);
		});
		const monitors = written().monitors as Record<string, MonitorLayout>;
		expect(monitors['mon-B'].floating?.map((l) => l.id)).toEqual(['pre', 'added']);
	});

	it('appends an extra onto an on-disk monitor that has no `floating` field', async () => {
		// The on-disk mon-B record omits `floating`, but parseLayoutAny's parseMonitor normalises it
		// to [] before the extras loop ever sees the record — the `t.floating ?? []` arm in the loop
		// itself stays defensive-only (no real input reaches it).
		loadLayoutRaw = JSON.stringify({
			version: 2,
			monitors: { 'mon-B': { root: container('root', 'col', []) } }
		});
		const extras: Extra[] = [
			{
				key: 'mon-B',
				area: { x: 0, y: 0, w: 1920, h: 1080 },
				leaf: leaf(createWidget('text', 'late'))
			}
		];
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		await act(async () => {
			await result.current.persistToDisk(extras);
		});
		const monitors = written().monitors as Record<string, MonitorLayout>;
		expect(monitors['mon-B'].floating?.map((l) => l.id)).toEqual(['late']);
	});

	it('returns false when save_layout rejects (the caller must not mark it saved)', async () => {
		saveRejects = true;
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		let ok = true;
		await act(async () => {
			ok = await result.current.persistToDisk([]);
		});
		expect(ok).toBe(false);
		warn.mockRestore();
	});

	it('refuses to overwrite widgets.json when load_layout throws', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		invoke.mockImplementation(async (cmd: string, args?: { contents?: string }) => {
			if (cmd === COMMANDS.loadLayout) throw new Error('disk read failed');
			if (cmd === COMMANDS.saveLayout) {
				savedContents = args?.contents ?? null;
				return undefined;
			}
		});
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		let ok = true;
		await act(async () => {
			ok = await result.current.persistToDisk([]);
		});
		expect(ok).toBe(false);
		expect(savedContents).toBeNull();
		expect(warn).toHaveBeenCalledOnce();
	});

	// Corrupt-file recovery: a widgets.json that no longer parses must never be silently overwritten
	// BEFORE it is backed up (the on-disk bytes may be hand-recoverable) — but once Canvas has copied it
	// aside, the rebuilt layout must be writable, or Save fails forever and recovery is a dead end.
	it('refuses to overwrite an unparseable widgets.json while no backup has been made', async () => {
		loadLayoutRaw = '{ not json';
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const { result } = renderHook(() =>
			usePersistence(editorState(), 'mon-A', { layoutBackedUp: () => false })
		);
		let ok = true;
		await act(async () => {
			ok = await result.current.persistToDisk([]);
		});
		expect(ok).toBe(false);
		expect(savedContents).toBeNull();
		expect(warn).toHaveBeenCalledOnce();
		warn.mockRestore();
	});

	it('after a successful backup, a write over an unparseable widgets.json succeeds (fresh file)', async () => {
		loadLayoutRaw = '{ not json';
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const { result } = renderHook(() =>
			usePersistence(editorState(), 'mon-A', { layoutBackedUp: () => true })
		);
		let ok = false;
		await act(async () => {
			ok = await result.current.persistToDisk([]);
		});
		expect(ok).toBe(true);
		const out = written();
		expect(out.version).toBe(2);
		expect(Object.keys(out.monitors as object)).toEqual(['mon-A']);
		expect(invoke).toHaveBeenLastCalledWith(
			COMMANDS.saveLayout,
			expect.objectContaining({ recoverCorrupt: true })
		);
		expect(warn).toHaveBeenCalledOnce(); // the fallback is logged, not silent
		warn.mockRestore();
	});

	it('names every monitor changed by a cross-monitor move in the transaction', async () => {
		loadLayoutRaw = JSON.stringify({
			version: 2,
			monitors: { 'mon-B': monitorWith('keep') }
		});
		const extras: Extra[] = [
			{
				key: 'mon-B',
				area: { x: 0, y: 0, w: 1920, h: 1080 },
				leaf: leaf(createWidget('text', 'moved'))
			}
		];
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		await act(async () => {
			await result.current.persistToDisk(extras);
		});
		expect(savedTouchedMonitors).toEqual(['mon-A', 'mon-B']);
	});

	it('does not mark unchanged cached globals as touched during a monitor-only save', async () => {
		const oldLibrary: Library = { version: 1, defs: [] };
		const baseline: Baseline = {
			monitor: monitorWith('old-monitor'),
			library: oldLibrary,
			theme: 'old-theme',
			themeLock: true,
			tokens: { '--old': '1' }
		};
		loadLayoutRaw = JSON.stringify({
			version: 2,
			monitors: { 'mon-A': monitorWith('disk-monitor') },
			library: {
				version: 1,
				defs: [{ id: 'new', name: 'New', size: { w: 100, h: 100 }, child: monitorWith().root }]
			},
			theme: 'new-theme',
			themeLock: false,
			tokens: { '--new': '2' }
		});
		const { result } = renderHook(() =>
			usePersistence(
				editorState({
					monitor: monitorWith('local-monitor'),
					library: oldLibrary,
					selectedTheme: 'old-theme',
					themeLock: true,
					tokenOverrides: { '--old': '1' },
					savedBaseline: baseline
				}),
				'mon-A'
			)
		);

		await act(async () => {
			await result.current.persistToDisk([]);
		});

		expect(savedTouchedGlobals).toEqual([]);
	});

	it('marks only intentionally edited global fields as touched', async () => {
		const oldLibrary: Library = { version: 1, defs: [] };
		const newLibrary: Library = {
			version: 1,
			defs: [{ id: 'new', name: 'New', size: { w: 100, h: 100 }, child: monitorWith().root }]
		};
		const baseline: Baseline = {
			monitor: monitorWith(),
			library: oldLibrary,
			theme: 'old-theme',
			themeLock: true,
			tokens: {}
		};
		const { result } = renderHook(() =>
			usePersistence(
				editorState({
					library: newLibrary,
					selectedTheme: 'new-theme',
					themeLock: true,
					savedBaseline: baseline
				}),
				'mon-A'
			)
		);

		await act(async () => {
			await result.current.persistToDisk([]);
		});

		expect(savedTouchedGlobals).toEqual(['library', 'theme']);
	});

	it('omits intentionally cleared library and locked theme instead of falling back to disk', async () => {
		const oldLibrary: Library = { version: 1, defs: [] };
		const baseline: Baseline = {
			monitor: monitorWith(),
			library: oldLibrary,
			theme: 'old-theme',
			themeLock: true,
			globalTheme: 'old-theme',
			tokens: {}
		};
		loadLayoutRaw = JSON.stringify({
			version: 2,
			monitors: { 'mon-A': monitorWith() },
			library: oldLibrary,
			theme: 'old-theme'
		});
		const { result } = renderHook(() =>
			usePersistence(
				editorState({ library: undefined, selectedTheme: '', savedBaseline: baseline }),
				'mon-A'
			)
		);

		await act(async () => {
			await result.current.persistToDisk([]);
		});

		expect(savedTouchedGlobals).toEqual(['library', 'theme']);
		expect(written()).not.toHaveProperty('library');
		expect(written()).not.toHaveProperty('theme');
	});
});

describe('writeBaseline — revert path', () => {
	function baseline(over: Partial<Baseline> = {}): Baseline {
		return {
			monitor: monitorWith('base'),
			library: undefined,
			theme: '',
			themeLock: true,
			tokens: {},
			...over
		};
	}

	it('writes the baseline values for THIS monitor while preserving the file’s other monitors', async () => {
		loadLayoutRaw = JSON.stringify({
			version: 2,
			monitors: { 'mon-B': monitorWith('keepme') }
		});
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		let ok = false;
		await act(async () => {
			ok = await result.current.writeBaseline(baseline(), 'mon-A');
		});
		expect(ok).toBe(true);
		const monitors = written().monitors as Record<string, MonitorLayout>;
		expect(monitors['mon-A'].root.children.map((c) => c.id)).toEqual(['base']);
		expect(monitors['mon-B'].root.children.map((c) => c.id)).toEqual(['keepme']);
	});

	it('UNLOCKED baseline pins its theme on the monitor record + writes themeLock:false', async () => {
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		await act(async () => {
			await result.current.writeBaseline(
				baseline({ themeLock: false, theme: 'btheme', tokens: { '--x': '1' } }),
				'mon-A'
			);
		});
		const out = written();
		expect(out.themeLock).toBe(false);
		expect(out.tokens).toEqual({ '--x': '1' });
		const monitors = out.monitors as Record<string, MonitorLayout>;
		expect((monitors['mon-A'] as MonitorLayout).theme).toBe('btheme');
	});

	it('LOCKED baseline promotes its theme to the global theme + strips it off the record', async () => {
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		await act(async () => {
			await result.current.writeBaseline(
				baseline({ themeLock: true, theme: 'builtin:nord', library: { version: 1, defs: [] } }),
				'mon-A'
			);
		});
		const out = written();
		expect(out.theme).toBe('builtin:nord');
		expect(out).not.toHaveProperty('themeLock');
		const monitors = out.monitors as Record<string, MonitorLayout>;
		expect(monitors['mon-A']).not.toHaveProperty('theme');
		expect(out.library).toEqual({ version: 1, defs: [] });
	});

	it('LOCKED baseline with no theme inherits the file’s existing global theme', async () => {
		// The file already has a string global theme; a locked baseline whose own theme is '' must keep
		// the file's as the global (b.theme || fileTheme).
		loadLayoutRaw = JSON.stringify({
			version: 2,
			monitors: { 'mon-A': monitorWith() },
			theme: 'builtin:dracula'
		});
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		await act(async () => {
			await result.current.writeBaseline(baseline({ themeLock: true, theme: '' }), 'mon-A');
		});
		expect(written().theme).toBe('builtin:dracula');
	});

	it('restores the saved global inherit-theme when cancelling a previewed lock change', async () => {
		loadLayoutRaw = JSON.stringify({
			version: 2,
			monitors: { 'mon-A': monitorWith() },
			theme: 'preview-global'
		});
		const { result } = renderHook(() =>
			usePersistence(editorState({ selectedTheme: 'preview-global', themeLock: true }), 'mon-A')
		);

		await act(async () => {
			await result.current.writeBaseline(
				baseline({
					themeLock: false,
					theme: 'monitor-theme',
					globalTheme: 'saved-inherit-theme'
				}),
				'mon-A'
			);
		});

		expect(savedTouchedGlobals).toEqual(['theme', 'themeLock']);
		expect(written().theme).toBe('saved-inherit-theme');
	});

	it('returns false when save_layout rejects', async () => {
		saveRejects = true;
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		let ok = true;
		await act(async () => {
			ok = await result.current.writeBaseline(baseline(), 'mon-A');
		});
		expect(ok).toBe(false);
		warn.mockRestore();
	});

	it('after a successful backup, a revert over an unparseable widgets.json succeeds', async () => {
		loadLayoutRaw = '{ not json';
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const { result } = renderHook(() =>
			usePersistence(editorState(), 'mon-A', { layoutBackedUp: () => true })
		);
		let ok = false;
		await act(async () => {
			ok = await result.current.writeBaseline(baseline(), 'mon-A');
		});
		expect(ok).toBe(true);
		expect(Object.keys(written().monitors as object)).toEqual(['mon-A']);
		expect(invoke).toHaveBeenLastCalledWith(
			COMMANDS.saveLayout,
			expect.objectContaining({ recoverCorrupt: true })
		);
		warn.mockRestore();
	});

	it('refuses to revert over an unparseable widgets.json while no backup has been made', async () => {
		loadLayoutRaw = '{ not json';
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		let ok = true;
		await act(async () => {
			ok = await result.current.writeBaseline(baseline(), 'mon-A');
		});
		expect(ok).toBe(false);
		expect(savedContents).toBeNull();
		warn.mockRestore();
	});

	it('refuses to overwrite widgets.json when the baseline reload throws', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		invoke.mockImplementation(async (cmd: string, args?: { contents?: string }) => {
			if (cmd === COMMANDS.loadLayout) throw new Error('read failed');
			savedContents = args?.contents ?? null;
			return undefined;
		});
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		let ok = true;
		await act(async () => {
			ok = await result.current.writeBaseline(baseline(), 'mon-A');
		});
		expect(ok).toBe(false);
		expect(savedContents).toBeNull();
		expect(warn).toHaveBeenCalledOnce();
	});
});

describe('debounced preview write', () => {
	it('flushing a preview after a monitor switch never writes the new monitor', async () => {
		vi.useFakeTimers();
		const { result, rerender } = renderHook(({ key }) => usePersistence(editorState(), key), {
			initialProps: { key: 'mon-A' }
		});
		act(() => result.current.schedulePreviewWrite());
		rerender({ key: 'mon-B' });
		await act(async () => {
			expect(await result.current.flushPreviewWrite()).toBe(false);
		});
		expect(savedContents).toBeNull();
		expect(result.current.previewPending()).toBe(false);
	});
	it('schedulePreviewWrite fires a persistToDisk ~150ms later', async () => {
		vi.useFakeTimers();
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		act(() => result.current.schedulePreviewWrite());
		expect(savedContents).toBeNull(); // nothing written yet
		await act(async () => {
			await vi.advanceTimersByTimeAsync(160);
		});
		expect(savedContents).not.toBeNull();
		const monitors = written().monitors as Record<string, MonitorLayout>;
		expect(Object.keys(monitors)).toEqual(['mon-A']);
	});

	it('reports the outcome of each preview write to onPreviewWriteResult (true, then false on a reject)', async () => {
		vi.useFakeTimers();
		const onPreviewWriteResult = vi.fn();
		const { result } = renderHook(() =>
			usePersistence(editorState(), 'mon-A', { onPreviewWriteResult })
		);
		act(() => result.current.schedulePreviewWrite());
		await act(async () => {
			await vi.advanceTimersByTimeAsync(160);
		});
		expect(onPreviewWriteResult).toHaveBeenLastCalledWith(true);
		saveRejects = true;
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		act(() => result.current.schedulePreviewWrite());
		await act(async () => {
			await vi.advanceTimersByTimeAsync(160);
		});
		expect(onPreviewWriteResult).toHaveBeenLastCalledWith(false);
		expect(onPreviewWriteResult).toHaveBeenCalledTimes(2);
		expect(warn).toHaveBeenCalledOnce();
	});

	it('clearPreviewWrite cancels a pending write', async () => {
		vi.useFakeTimers();
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		act(() => result.current.schedulePreviewWrite());
		act(() => result.current.clearPreviewWrite());
		await act(async () => {
			await vi.advanceTimersByTimeAsync(300);
		});
		expect(savedContents).toBeNull();
	});

	it('a second schedule debounces the first (only one write fires)', async () => {
		vi.useFakeTimers();
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		act(() => result.current.schedulePreviewWrite());
		await act(async () => {
			await vi.advanceTimersByTimeAsync(100); // not yet
		});
		act(() => result.current.schedulePreviewWrite()); // resets the timer
		await act(async () => {
			await vi.advanceTimersByTimeAsync(100); // 100ms after the RESET → still pending
		});
		const saveCalls = () => invoke.mock.calls.filter((c) => c[0] === COMMANDS.saveLayout).length;
		expect(saveCalls()).toBe(0);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(100); // now past 150 from the reset
		});
		expect(saveCalls()).toBe(1);
	});

	it('FLUSHES (not drops) the pending preview write on unmount — the last edit before a close lands', async () => {
		vi.useFakeTimers();
		const { result, unmount } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		act(() => result.current.schedulePreviewWrite());
		expect(savedContents).toBeNull();
		unmount();
		await act(async () => {
			await vi.advanceTimersByTimeAsync(0); // the write runs immediately, not after the debounce
		});
		expect(Object.keys(written().monitors as object)).toEqual(['mon-A']);
	});

	it('flushPreviewWrite writes a pending preview now and resolves true; a no-op when none is pending', async () => {
		vi.useFakeTimers();
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		let ok: boolean | undefined;
		await act(async () => {
			ok = await result.current.flushPreviewWrite(); // nothing pending
		});
		expect(ok).toBe(true);
		expect(savedContents).toBeNull();
		act(() => result.current.schedulePreviewWrite());
		expect(result.current.previewPending()).toBe(true);
		await act(async () => {
			ok = await result.current.flushPreviewWrite();
		});
		expect(ok).toBe(true);
		expect(savedContents).not.toBeNull();
		expect(result.current.previewPending()).toBe(false);
		// The debounce timer was cleared by the flush: no second write fires later.
		const saveCalls = () => invoke.mock.calls.filter((c) => c[0] === COMMANDS.saveLayout).length;
		await act(async () => {
			await vi.advanceTimersByTimeAsync(300);
		});
		expect(saveCalls()).toBe(1);
	});

	it('a preview scheduled for one monitor never writes after the studio switched to another', async () => {
		// The bug: switchMonitor replaces the editor tree with an EMPTY root while the new monitor
		// reloads; a preview timer armed on the old monitor that fires in that window wrote the empty
		// tree under the NEW key. The timer captures its key at schedule time and the run skips on a
		// mismatch.
		vi.useFakeTimers();
		const { result, rerender } = renderHook(
			({ key }: { key: string }) => usePersistence(editorState(), key),
			{ initialProps: { key: 'mon-A' } }
		);
		act(() => result.current.schedulePreviewWrite());
		rerender({ key: 'mon-B' }); // the switch lands before the debounce fires
		await act(async () => {
			await vi.advanceTimersByTimeAsync(300);
		});
		expect(savedContents).toBeNull();
	});
});

describe('persistToDisk is single-flight with a trailing rerun (the last state wins)', () => {
	// Gate load_layout so the first run is held mid-flight while more requests arrive.
	function gatedLoad() {
		let release: () => void = () => undefined;
		const gate = new Promise<void>((r) => {
			release = r;
		});
		invoke.mockImplementation(async (cmd: string, args?: { contents?: string }) => {
			if (cmd === COMMANDS.loadLayout) {
				await gate;
				return loadLayoutRaw;
			}
			if (cmd === COMMANDS.saveLayout) {
				savedContents = args?.contents ?? null;
				return undefined;
			}
			throw new Error(`unexpected command ${cmd}`);
		});
		return () => release();
	}
	const saveCalls = () => invoke.mock.calls.filter((c) => c[0] === COMMANDS.saveLayout).length;

	it('previews arriving mid-run collapse into ONE trailing rerun that writes the newest state', async () => {
		vi.useFakeTimers();
		const release = gatedLoad();
		const { result, rerender } = renderHook(
			({ state }: { state: EditorState }) => usePersistence(state, 'mon-A'),
			{ initialProps: { state: editorState({ monitor: monitorWith('first') }) } }
		);
		const p1 = result.current.persistToDisk([]); // in flight (held at load_layout)
		// Two more commits land while it runs — the editor now holds 'third'.
		rerender({ state: editorState({ monitor: monitorWith('second') }) });
		act(() => result.current.schedulePreviewWrite());
		await act(async () => {
			await vi.advanceTimersByTimeAsync(150);
		});
		rerender({ state: editorState({ monitor: monitorWith('third') }) });
		act(() => result.current.schedulePreviewWrite());
		await act(async () => {
			await vi.advanceTimersByTimeAsync(150);
		});
		expect(result.current.previewPending()).toBe(true); // in flight counts as pending
		release();
		let ok = false;
		await act(async () => {
			ok = (await p1) && (await result.current.flushPreviewWrite());
		});
		expect(ok).toBe(true);
		// Exactly two writes: the in-flight run (stale 'first') + ONE trailing rerun with the latest.
		expect(saveCalls()).toBe(2);
		const monitors = written().monitors as Record<string, MonitorLayout>;
		expect(monitors['mon-A'].root.children[0].id).toBe('third');
		expect(result.current.previewPending()).toBe(false);
	});

	it('a trailing rerun that starts after a monitor switch is skipped (resolves false, writes nothing)', async () => {
		const release = gatedLoad();
		const { result, rerender } = renderHook(
			({ key }: { key: string }) => usePersistence(editorState(), key),
			{ initialProps: { key: 'mon-A' } }
		);
		const p1 = result.current.persistToDisk([]); // in flight, for mon-A
		const p2 = result.current.persistToDisk([]); // queued behind it, also for mon-A
		rerender({ key: 'mon-B' }); // the studio switches before the trailing rerun starts
		release();
		let results: boolean[] = [];
		await act(async () => {
			results = await Promise.all([p1, p2]);
		});
		expect(results).toEqual([true, false]);
		expect(saveCalls()).toBe(1); // only the in-flight mon-A write; nothing under mon-B
		expect(Object.keys(written().monitors as object)).toEqual(['mon-A']);
	});

	it('a trailing rerun merges the extras of the LAST request (a Save queued behind a preview)', async () => {
		const release = gatedLoad();
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		const p1 = result.current.persistToDisk([]);
		const extra: Extra = {
			key: 'mon-B',
			area: { x: 0, y: 0, w: 1920, h: 1080 },
			leaf: leaf(createWidget('text', 'moved'))
		};
		const p2 = result.current.persistToDisk([extra]);
		release();
		await act(async () => {
			await Promise.all([p1, p2]);
		});
		const monitors = written().monitors as Record<string, MonitorLayout>;
		expect(monitors['mon-B'].floating[0].id).toBe('moved');
	});
});

describe('ordered persistence', () => {
	it('a preview queued after Save cannot replace its cross-monitor move', async () => {
		vi.useFakeTimers();
		let release!: (value: string | null) => void;
		invoke.mockImplementationOnce(
			() =>
				new Promise<string | null>((resolve) => {
					release = resolve;
				})
		);
		const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
		const active = result.current.persistToDisk([]);
		const extra: Extra = {
			key: 'mon-B',
			area: { x: 0, y: 0, w: 1920, h: 1080 },
			leaf: leaf(createWidget('text', 'moved'))
		};
		const save = result.current.persistToDisk([extra]);
		act(() => result.current.schedulePreviewWrite());
		await act(async () => {
			await vi.advanceTimersByTimeAsync(150);
		});
		let saved = false;
		void save.then((ok) => {
			saved = ok;
		});
		await act(async () => {
			release(null);
			await Promise.all([active, save, result.current.flushPreviewWrite()]);
		});
		expect(saved).toBe(true);
		const writes = invoke.mock.calls
			.filter((call) => call[0] === COMMANDS.saveLayout)
			.map((call) => JSON.parse(call[1].contents) as { monitors: Record<string, MonitorLayout> });
		expect(writes.some((write) => write.monitors['mon-B']?.floating[0]?.id === 'moved')).toBe(true);
	});
	it('keeps a revert after active and queued previews, including global changes', async () => {
		let release!: (value: string | null) => void;
		invoke.mockImplementationOnce(
			() =>
				new Promise<string | null>((r) => {
					release = r;
				})
		);
		const b: Baseline = {
			monitor: monitorWith('saved'),
			theme: 'saved-theme',
			library: undefined,
			themeLock: true,
			tokens: {}
		};
		const { result, rerender } = renderHook(({ state }) => usePersistence(state, 'mon-A'), {
			initialProps: {
				state: editorState({
					monitor: monitorWith('draft'),
					selectedTheme: 'draft-theme',
					savedBaseline: b
				})
			}
		});
		const first = result.current.persistToDisk([]);
		const queued = result.current.persistToDisk([]);
		const revert = result.current.writeBaseline(b, 'mon-A');
		rerender({
			state: editorState({ monitor: b.monitor, selectedTheme: b.theme, savedBaseline: b })
		});
		await act(async () => {
			release(null);
			await Promise.all([first, queued, revert]);
		});
		expect((written().monitors as Record<string, MonitorLayout>)['mon-A']).toEqual(b.monitor);
		expect(written().theme).toBe('saved-theme');
		expect(savedTouchedGlobals).toContain('theme');
	});
	it.each([false, true])(
		'flush waits for an active preview and reports failure=%s',
		async (fails) => {
			vi.useFakeTimers();
			const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
			let release!: (value: string | null) => void;
			invoke.mockImplementationOnce(
				() =>
					new Promise<string | null>((r) => {
						release = r;
					})
			);
			saveRejects = fails;
			const { result } = renderHook(() => usePersistence(editorState(), 'mon-A'));
			result.current.schedulePreviewWrite();
			await act(async () => {
				await vi.advanceTimersByTimeAsync(150);
			});
			let settled = false;
			const flush = result.current.flushPreviewWrite().then((ok) => {
				settled = true;
				return ok;
			});
			await act(async () => undefined);
			expect(settled).toBe(false);
			let ok: boolean | undefined;
			await act(async () => {
				release(null);
				ok = await flush;
			});
			expect(ok).toBe(!fails);
			expect(result.current.previewPending()).toBe(false);
			expect(await result.current.flushPreviewWrite()).toBe(!fails);
			expect(warn).toHaveBeenCalledTimes(fails ? 1 : 0);
		}
	);
});
