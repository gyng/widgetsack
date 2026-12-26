import { act, renderHook } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useEditorModel } from './useEditorModel';
import { useLayoutSession } from './useLayoutSession';
import { readStudioMonitor } from './studioMonitorPref';
import { container } from '../../core/layoutTree';
const invoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invoke(...args) }));
vi.mock('../../overlay', () => ({
	logClient: vi.fn(),
	onStudioCloseRequested: vi.fn(async () => () => undefined),
	mainWindowExists: vi.fn(async () => true),
	reconcileOverlays: vi.fn(),
	recreateMain: vi.fn()
}));
const adoptTheme = vi.fn(async (): Promise<void> => undefined);
const applyTheme = vi.fn(async () => undefined);
const onMonitorSwitch = vi.fn();
const document = (key: string, id: string) =>
	JSON.stringify({
		version: 2,
		monitors: { [key]: { root: container(id, 'row', []), floating: [] } }
	});
function useSession(key: string) {
	const model = useEditorModel(true, []);
	const theme = useRef('');
	const session = useLayoutSession({
		state: model.state,
		dispatch: model.dispatch,
		myMonitor: model.state.monitorKey ?? key,
		stateThemeRef: theme,
		adoptTheme,
		applyTheme,
		onMonitorSwitch
	});
	return {
		...session,
		state: model.state,
		commitOp: model.commitOp,
		dispatch: model.dispatch,
		undo: () => model.dispatch({ type: 'undo' })
	};
}
afterEach(() => {
	vi.resetAllMocks();
});

it('recovers a failed initial read without a restart and clears the paused-saving status', async () => {
	invoke.mockRejectedValue(new Error('temporary lock'));
	const { result } = renderHook(() => useSession('a'));
	await act(async () => {
		expect(await result.current.reloadLayout()).toBe(false);
	});
	expect(result.current.layoutReadFailed).toBe(true);
	expect(result.current.state.savedBaseline).toBeNull();
	invoke.mockResolvedValue(document('a', 'recovered'));
	await act(async () => {
		expect(await result.current.retryLayout()).toBe(true);
	});
	expect(result.current.layoutReadFailed).toBe(false);
	expect(result.current.state.savedBaseline?.monitor.root.id).toBe('recovered');
});

it('recovery probes preserve both loaded edits and drafts created before the initial read', async () => {
	invoke.mockResolvedValue(document('a', 'saved'));
	const { result } = renderHook(() => useSession('a'));
	act(() =>
		result.current.commitOp(() => ({
			monitor: { root: container('draft', 'row', []), floating: [] }
		}))
	);
	await act(async () => {
		expect(await result.current.retryLayout()).toBe(false);
	});
	expect(result.current.state.monitor.root.id).toBe('draft');
	invoke.mockResolvedValue('{');
	await act(async () => {
		expect(await result.current.retryLayout()).toBe(false);
	});
	invoke.mockRejectedValue(new Error('locked'));
	await act(async () => {
		expect(await result.current.retryLayout()).toBe(false);
	});
	invoke.mockResolvedValue(document('a', 'saved'));
	await act(async () => {
		await result.current.reloadLayout();
	});
	act(() =>
		result.current.commitOp(() => ({
			monitor: { root: container('edited', 'row', []), floating: [] }
		}))
	);
	await act(async () => {
		expect(await result.current.retryLayout()).toBe(true);
	});
	expect(result.current.state.monitor.root.id).toBe('edited');
	await act(async () => {
		await result.current.flushPreviewWrite();
	});
});

it('tells a monitor the file has nothing for from one that was saved empty', async () => {
	const { result } = renderHook(() => useSession('a'));
	const read = async (raw: string | null) => {
		invoke.mockResolvedValue(raw);
		await act(async () => {
			await result.current.reloadLayout();
		});
		return result.current.unsavedMonitor;
	};
	expect(await read(null)).toBe('a');
	expect(await read(document('a', 'empty'))).toBeNull();
	expect(await read(document('b', 'other'))).toBe('a');
});

describe('layout session', () => {
	it('does not apply a completed Save baseline to a reloaded session on the same monitor', async () => {
		invoke.mockResolvedValue(document('a', 'old'));
		const { result } = renderHook(() => useSession('a'));
		await act(async () => {
			await result.current.reloadLayout();
		});
		let release!: () => void;
		invoke.mockImplementation((command: string) =>
			command === 'save_layout'
				? new Promise<void>((resolve) => {
						release = resolve;
					})
				: Promise.resolve(document('a', 'reloaded'))
		);
		let saving!: Promise<boolean>;
		await act(async () => {
			saving = result.current.commitSave();
		});
		await act(async () => {
			await result.current.reloadLayout();
		});
		await act(async () => {
			release();
			await saving;
		});
		expect(result.current.state.savedBaseline?.monitor.root.id).toBe('reloaded');
		expect(result.current.dirty).toBe(false);
	});

	it.each(['save', 'close'] as const)(
		'anchors %s to the written snapshot when editing continues during the write',
		async (action) => {
			invoke.mockResolvedValue(document('a', 'loaded'));
			const { result } = renderHook(() => useSession('a'));
			await act(async () => {
				await result.current.reloadLayout();
			});
			act(() =>
				result.current.commitOp(() => ({
					monitor: { root: container('saved', 'row', []), floating: [] }
				}))
			);
			let release!: () => void;
			invoke.mockImplementation((command: string) =>
				command === 'load_layout'
					? Promise.resolve(document('a', 'loaded'))
					: new Promise<void>((resolve) => {
							release = resolve;
						})
			);
			let saving!: Promise<boolean>;
			await act(async () => {
				saving = action === 'save' ? result.current.commitSave() : result.current.prepareClose();
			});
			act(() =>
				result.current.commitOp(() => ({
					monitor: { root: container('newer', 'row', []), floating: [] }
				}))
			);
			await act(async () => {
				release();
				expect(await saving).toBe(action === 'save');
			});
			expect(result.current.state.savedBaseline?.monitor.root.id).toBe('saved');
			expect(result.current.state.monitor.root.id).toBe('newer');
			expect(result.current.dirty).toBe(true);
			invoke.mockResolvedValue(null);
			await act(async () => {
				await result.current.flushPreviewWrite();
			});
		}
	);
	it('preserves edits and Undo made while a loaded theme is still resolving', async () => {
		invoke.mockResolvedValue(document('a', 'old'));
		const { result } = renderHook(() => useSession('a'));
		await act(async () => {
			await result.current.reloadLayout();
		});
		invoke.mockResolvedValue(
			JSON.stringify({
				version: 2,
				theme: 'slow-theme',
				monitors: { a: { root: container('loaded', 'row', []), floating: [] } }
			})
		);
		let release!: () => void;
		adoptTheme.mockImplementationOnce(
			() =>
				new Promise<void>((resolve) => {
					release = resolve;
				})
		);
		let loading!: Promise<boolean>;
		await act(async () => {
			loading = result.current.reloadLayout();
		});
		act(() =>
			result.current.commitOp(() => ({
				monitor: { root: container('edited', 'row', []), floating: [] }
			}))
		);
		await act(async () => {
			release();
			await loading;
		});
		await act(async () => {
			await result.current.flushPreviewWrite();
		});
		expect(result.current.state.monitor.root.id).toBe('edited');
		expect(result.current.state.savedBaseline?.monitor.root.id).toBe('loaded');
		expect(result.current.dirty).toBe(true);
		expect(result.current.state.undoStack).toHaveLength(1);
	});

	it('loads a document and anchors a clean baseline', async () => {
		invoke.mockResolvedValue(document('a', 'loaded'));
		const { result } = renderHook(() => useSession('a'));
		await act(async () => {
			await result.current.reloadLayout();
		});
		expect(result.current.state.monitor.root.id).toBe('loaded');
		expect(result.current.state.savedBaseline?.monitor).toBe(result.current.state.monitor);
		expect(result.current.dirty).toBe(false);
	});
	it('does not apply an older monitor load after a newer session has loaded', async () => {
		let resolve!: (raw: string) => void;
		invoke.mockImplementationOnce(
			() =>
				new Promise((r) => {
					resolve = r;
				})
		);
		invoke.mockResolvedValue(document('b', 'new'));
		const { result, rerender } = renderHook(({ key }) => useSession(key), {
			initialProps: { key: 'a' }
		});
		let old!: Promise<boolean>;
		act(() => {
			old = result.current.reloadLayout();
		});
		rerender({ key: 'b' });
		await act(async () => {
			await result.current.reloadLayout();
		});
		await act(async () => {
			resolve(document('a', 'stale'));
			await old;
		});
		expect(result.current.state.monitor.root.id).toBe('new');
		expect(result.current.state.savedBaseline?.monitor.root.id).toBe('new');
	});
});

it('clears removed global settings when reloading a smaller document', async () => {
	invoke.mockResolvedValue(
		JSON.stringify({
			...JSON.parse(document('a', 'loaded')),
			theme: 'dark',
			themeLock: false,
			tokens: { accent: 'red' },
			library: { version: 1, defs: [] }
		})
	);
	const { result } = renderHook(() => useSession('a'));
	await act(async () => {
		await result.current.reloadLayout();
	});
	expect(result.current.state.selectedTheme).toBe('dark');
	expect(result.current.state.library).toBeDefined();
	invoke.mockResolvedValue(document('a', 'replaced'));
	await act(async () => {
		await result.current.reloadLayout();
	});
	expect(result.current.state).toMatchObject({
		selectedTheme: '',
		globalTheme: '',
		themeLock: true,
		tokenOverrides: {}
	});
	expect(result.current.state.library).toBeUndefined();
	expect(result.current.dirty).toBe(false);
});

it('keeps unsaved edits and the saved baseline when reloading fails', async () => {
	invoke.mockResolvedValue(document('a', 'saved'));
	const { result } = renderHook(() => useSession('a'));
	await act(async () => {
		await result.current.reloadLayout();
	});
	act(() =>
		result.current.commitOp(() => ({
			monitor: { root: container('edited', 'row', []), floating: [] }
		}))
	);
	const baseline = result.current.state.savedBaseline;
	const history = result.current.state.undoStack;
	invoke.mockRejectedValue(new Error('file temporarily locked'));
	await act(async () => {
		await result.current.reloadLayout();
	});
	expect(result.current.state.savedBaseline).toBe(baseline);
	expect(result.current.state.undoStack).toBe(history);
	expect(result.current.state.historyReady).toBe(true);
	expect(result.current.state.monitor.root.id).toBe('edited');
	expect(result.current.dirty).toBe(true);
	invoke.mockResolvedValue(document('a', 'saved'));
	await act(async () => {
		await result.current.flushPreviewWrite();
	});
});

describe('switching monitors', () => {
	const file = JSON.stringify({
		version: 2,
		themeLock: false,
		theme: 'everywhere',
		monitors: {
			a: { root: container('a-root', 'row', []), floating: [] },
			b: { root: container('b-root', 'row', []), floating: [], theme: 'its own' }
		}
	});
	const loaded = async () => {
		invoke.mockImplementation(async (command: string) =>
			command === 'load_layout' ? file : undefined
		);
		const view = renderHook(() => useSession('a'));
		expect(view.result.current.switchMonitor('b')).toBe(false); // nothing to switch yet
		await act(async () => void (await view.result.current.reloadLayout()));
		return view.result;
	};
	const edit = (session: { current: ReturnType<typeof useSession> }, id: string) =>
		act(() =>
			session.current.commitOp((s) => ({
				monitor: { ...s.monitor, root: container(id, 'row', []) }
			}))
		);

	it('keeps the edits to every monitor, and saves them together', async () => {
		const session = await loaded();
		act(() => void session.current.switchMonitor('b'));
		expect(onMonitorSwitch).toHaveBeenCalled();
		expect(readStudioMonitor()).toBe('b');
		expect(session.current.state).toMatchObject({ monitorKey: 'b', selectedTheme: 'its own' });
		expect(session.current.dirty).toBe(false);
		edit(session, 'b-new');
		act(() => void session.current.switchMonitor('a'));
		expect(session.current.state.selectedTheme).toBe('everywhere');
		expect(session.current.dirty).toBe(true);
		edit(session, 'a-new');
		await act(async () => void (await session.current.commitSave()));
		expect(session.current.dirty).toBe(false);
		const save = invoke.mock.calls.filter(([command]) => command === 'save_layout').at(-1)![1];
		const { monitors } = JSON.parse(save.contents);
		expect([monitors.a.root.id, monitors.b.root.id]).toEqual(['a-new', 'b-new']);
		expect(monitors.b.theme).toBe('its own');
		expect(session.current.switchMonitor('a')).toBe(true); // already there
	});

	it('goes with undo to the monitor that it changes', async () => {
		const session = await loaded();
		edit(session, 'a-new');
		act(() => void session.current.switchMonitor('b'));
		edit(session, 'b-new');
		act(() => session.current.undo());
		expect(session.current.state.monitor.root.id).toBe('b-root');
		act(() => session.current.undo());
		expect(session.current.state).toMatchObject({ monitorKey: 'a' });
		expect(session.current.state.monitor.root.id).toBe('a-root');
		expect(session.current.dirty).toBe(false);
	});

	it('loads the monitor that is open by the time the file is read', async () => {
		const session = await loaded();
		let read!: (raw: string) => void;
		invoke.mockImplementationOnce(() => new Promise((resolve) => (read = resolve)));
		const done = session.current.reloadLayout();
		act(() => void session.current.switchMonitor('b'));
		await act(async () => {
			read(file.replace('b-root', 'b-outside'));
			await done;
		});
		expect(session.current.state).toMatchObject({ monitorKey: 'b' });
		expect(session.current.state.monitor.root.id).toBe('b-outside');
	});

	it('keeps mine only where something is mine', async () => {
		const session = await loaded();
		edit(session, 'a-new');
		act(() => session.current.onForeignLayoutChangeRef.current());
		invoke.mockResolvedValue(file.replace('b-root', 'b-outside').replace('a-root', 'a-outside'));
		await act(async () => session.current.keepMine());
		expect(session.current.state.monitor.root.id).toBe('a-new');
		expect(session.current.state.others!.b.root.id).toBe('b-outside');
		expect(session.current.state.savedBaseline!.others!.b.root.id).toBe('b-outside');
		act(() => session.current.undo());
		expect(session.current.state.others!.b.root.id).toBe('b-outside');
		// A file that cannot be read changes nothing.
		for (const raw of [Promise.reject(new Error('locked')), Promise.resolve('{')]) {
			invoke.mockReturnValueOnce(raw);
			await act(async () => session.current.keepMine());
			expect(session.current.state.others!.b.root.id).toBe('b-outside');
		}
	});

	it('opens a monitor that has nothing yet, without a change to save', async () => {
		const session = await loaded();
		act(() => void session.current.switchMonitor('new'));
		expect(session.current.unsavedMonitor).toBe('new');
		expect(session.current.dirty).toBe(false);
		act(() => void session.current.switchMonitor('a'));
		expect(session.current.dirty).toBe(false);
		expect(session.current.unsavedMonitor).toBeNull();
	});
});

it('saves edits by itself, and says when that did not work', async () => {
	let full = false;
	invoke.mockImplementation(async (command: string) => {
		if (command === 'load_layout') return document('a', 'saved');
		if (command === 'save_layout' && full) throw new Error('disk full');
	});
	const { result } = renderHook(() => useSession('a'));
	await act(async () => void (await result.current.reloadLayout()));
	const edit = async (id: string) => {
		act(() =>
			result.current.commitOp(() => ({
				monitor: { root: container(id, 'row', []), floating: [] }
			}))
		);
		await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 200))));
	};
	await edit('first');
	const saves = invoke.mock.calls.filter(([command]) => command === 'save_layout');
	expect(saves).toHaveLength(1);
	expect([result.current.dirty, result.current.unwritten]).toEqual([true, false]);
	full = true;
	await edit('second');
	expect(result.current.unwritten).toBe(true);
	full = false;
	await edit('third');
	expect(result.current.unwritten).toBe(false);
});

describe('layout changed on disk', () => {
	it('writes nothing over the external change until the user keeps their edits', async () => {
		invoke.mockImplementation(async (command: string) =>
			command === 'load_layout' ? document('a', 'saved') : undefined
		);
		const { result } = renderHook(() => useSession('a'));
		await act(async () => {
			await result.current.reloadLayout();
		});
		const edit = (id: string) =>
			act(() =>
				result.current.commitOp(() => ({
					monitor: { root: container(id, 'row', []), floating: [] }
				}))
			);
		const saves = () => invoke.mock.calls.filter(([command]) => command === 'save_layout').length;
		edit('first'); // its preview write is still debouncing when the external change lands
		act(() => result.current.setAsking('see'));
		act(() => result.current.onForeignLayoutChangeRef.current());
		expect(result.current.externalChange).toBe(true);
		expect(result.current.asking).toBeNull(); // the other window's change is asked about first
		edit('second');
		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 300));
		});
		expect(saves()).toBe(0);
		await act(async () => result.current.keepMine());
		await act(async () => {
			await result.current.flushPreviewWrite();
		});
		expect(saves()).toBe(1);
	});

	describe('with another monitor', () => {
		type Doc = { monitors: Record<string, { root: { id: string }; theme?: string }> } & object;
		const layout = (id: string) => ({ root: container(id, 'row', []), floating: [] });
		/** A file as the backend keeps it: only what a write is about is replaced, fields in their own order. */
		const disk = async (over: object = {}) => {
			const doc = {
				version: 2,
				monitors: { a: layout('a'), b: layout('b'), c: layout('c') },
				...over
			} as Doc;
			invoke.mockImplementation(
				async (
					command: string,
					args: { contents: string; touchedMonitors: string[]; touchedGlobals: string[] }
				) => {
					if (command === 'load_layout') return JSON.stringify(doc);
					if (command !== 'save_layout') return;
					const { monitors, ...rest } = JSON.parse(args.contents) as Doc;
					for (const field of args.touchedGlobals)
						Object.assign(doc, { [field]: (rest as Record<string, unknown>)[field] });
					for (const key of args.touchedMonitors)
						doc.monitors[key] = Object.fromEntries(
							Object.entries(monitors[key]).reverse()
						) as Doc['monitors'][string];
				}
			);
			const { result } = renderHook(() => useSession('a'));
			await act(async () => void (await result.current.reloadLayout()));
			const edit = async (id: string) => {
				act(() => result.current.commitOp((s) => ({ monitor: { ...s.monitor, ...layout(id) } })));
				if (!result.current.externalChange)
					await act(async () => void (await result.current.flushPreviewWrite()));
			};
			const outside = (key: string, id: string, theme?: string) => {
				doc.monitors[key] = { ...layout(id), ...(theme && { theme }) };
				act(() => result.current.onForeignLayoutChangeRef.current());
				expect(result.current.externalChange).toBe(true);
			};
			const open = (key: string) => act(() => void result.current.switchMonitor(key));
			const keep = () =>
				act(async () => {
					await result.current.keepMine();
					await result.current.flushPreviewWrite();
				});
			const save = () => act(async () => void (await result.current.commitSave()));
			const ids = () =>
				Object.fromEntries(Object.entries(doc.monitors).map(([key, it]) => [key, it.root.id]));
			return { doc, session: result, edit, outside, open, keep, save, ids };
		};

		it('takes over what it did not change when it is saved', async () => {
			const { session, edit, outside, open, save, ids } = await disk();
			await edit('a2');
			outside('b', 'theirs');
			await save();
			expect(ids()).toEqual({ a: 'a2', b: 'theirs', c: 'c' });
			expect(session.current).toMatchObject({ dirty: false, externalChange: false });
			open('b');
			expect(session.current.state.monitor.root.id).toBe('theirs');
			await save();
			expect(ids().b).toBe('theirs');
		});

		it('takes over the open one too, in every step to undo', async () => {
			const { session, edit, outside, open, keep, ids } = await disk();
			await edit('a2');
			open('b');
			outside('b', 'theirs');
			await keep();
			expect(session.current.state.monitor.root.id).toBe('theirs');
			expect(ids()).toEqual({ a: 'a2', b: 'theirs', c: 'c' });
			act(() => session.current.undo());
			expect(session.current.state.monitorKey).toBe('a');
			expect(session.current.state.others!.b.root.id).toBe('theirs');
			expect(session.current.dirty).toBe(false);
		});

		it('takes over its theme with it', async () => {
			const { session, edit, outside, open, keep } = await disk({
				themeLock: false,
				theme: 'shared'
			});
			await edit('a2');
			open('b');
			outside('b', 'theirs', 'amber');
			await keep();
			expect(session.current.state.selectedTheme).toBe('amber');
			expect(session.current.state.savedBaseline!.theme).toBe('amber');
			act(() => session.current.undo());
			expect(session.current.dirty).toBe(false);
		});

		it.each(['save', 'keep'] as const)(
			'takes over the desktop behind an open widget (%s)',
			async (how) => {
				const def = {
					id: 'mine',
					name: 'Mine',
					size: { w: 10, h: 10 },
					child: container('def', 'row', [])
				};
				const all = await disk({
					library: { version: 1, defs: [def] },
					themeLock: false,
					theme: 'x'
				});
				const { session, edit, outside, ids } = all;
				act(() => session.current.dispatch({ type: 'enterDefEdit', defId: 'mine' }));
				outside('a', 'theirs', 'amber');
				await all[how]();
				act(() => session.current.dispatch({ type: 'endDefEdit' }));
				expect(session.current.state.monitor.root.id).toBe('theirs');
				const { state } = session.current;
				expect(state.selectedTheme).toBe('amber');
				expect(state.savedBaseline).toMatchObject({ monitor: state.monitor, theme: 'amber' });
				expect(ids().a).toBe('theirs');
				await edit('on top');
				expect(ids().a).toBe('on top');
			}
		);

		it('keeps the monitor of a group that is open, which is being edited', async () => {
			const group = {
				id: 'group',
				unit: {
					id: 'group',
					kind: 'group' as const,
					rect: { x: 0, y: 0, w: 100, h: 100 },
					child: container('parts', 'row', [])
				}
			};
			const { session, outside, keep, ids } = await disk({
				monitors: { a: { ...layout('a'), floating: [group] }, b: layout('b') }
			});
			act(() =>
				session.current.dispatch({
					type: 'openPanel',
					id: 'group',
					rect: group.unit.rect
				})
			);
			expect(session.current.state.mode.kind).toBe('panel');
			outside('a', 'theirs');
			await keep();
			expect(ids().a).toBe('a');
			act(() => session.current.dispatch({ type: 'endDefEdit' }));
			expect(session.current.state.monitor.root.id).toBe('a');
		});

		it('takes over a monitor that is new in the file', async () => {
			const { session, edit, outside, open, save } = await disk();
			await edit('a2');
			outside('d', 'new');
			await save();
			open('d');
			expect(session.current.state.monitor.root.id).toBe('new');
			expect(session.current.dirty).toBe(false);
		});

		it('leaves what can be undone and redone alone', async () => {
			const { session, edit, outside, keep } = await disk();
			await edit('a2');
			await edit('a3');
			act(() => session.current.undo());
			outside('b', 'theirs');
			await keep();
			const { undoStack } = session.current.state;
			act(() => session.current.commitOp(() => ({})));
			expect(session.current.state.undoStack).toBe(undoStack);
			expect(session.current.state.redoStack).toHaveLength(1);
		});

		it('asks again about a change that comes while the last one is answered', async () => {
			const { session, edit, outside, keep, save } = await disk();
			for (const answer of [keep, save]) {
				await edit(answer.name);
				outside('b', 'theirs');
				const read = invoke.getMockImplementation()!;
				invoke.mockImplementationOnce(async (...args: unknown[]) => {
					session.current.onForeignLayoutChangeRef.current();
					return read(...args);
				});
				await answer();
				expect(session.current.externalChange).toBe(true);
				await keep();
				expect(session.current.externalChange).toBe(false);
			}
		});

		it('undoes a theme on the desktop too', async () => {
			const { doc, session } = await disk({ theme: 'x' });
			act(() => session.current.commitOp(() => ({ selectedTheme: 'y' })));
			await act(async () => void (await session.current.flushPreviewWrite()));
			expect(doc).toMatchObject({ theme: 'y' });
			act(() => session.current.undo());
			await act(async () => void (await session.current.flushPreviewWrite()));
			expect(doc).toMatchObject({ theme: 'x' });
		});

		it('leaves a theme that another window set, after one was tried and undone here', async () => {
			const { doc, session, edit, outside, keep } = await disk({ theme: 'x' });
			act(() => session.current.commitOp(() => ({ selectedTheme: 'y' })));
			await act(async () => void (await session.current.flushPreviewWrite()));
			act(() => session.current.undo());
			await edit('a2');
			expect(doc).toMatchObject({ theme: 'x' });
			Object.assign(doc, { theme: 'z' });
			outside('b', 'theirs');
			await keep();
			expect(doc).toMatchObject({ theme: 'z' });
		});

		it('does not take its own undone edit for the work of another window', async () => {
			const { session, edit, outside, open, keep, ids } = await disk();
			await edit('a2');
			outside('b', 'theirs');
			act(() => session.current.undo());
			open('c');
			await edit('c2');
			await keep();
			expect(session.current.state.others!.a.root.id).toBe('a');
			expect(ids()).toEqual({ a: 'a', b: 'theirs', c: 'c2' });
		});
	});

	it.each([
		{ answers: [true], saves: 1, closes: true },
		{ answers: [false, true], saves: 0, closes: true },
		{ answers: [false, false], saves: 0, closes: false }
	])(
		'asks before a close overwrites the external change (answers $answers)',
		async ({ answers, saves, closes }) => {
			invoke.mockImplementation(async (command: string) =>
				command === 'load_layout' ? document('a', 'saved') : undefined
			);
			const confirm = vi.spyOn(window, 'confirm');
			for (const answer of answers) confirm.mockReturnValueOnce(answer);
			const { result } = renderHook(() => useSession('a'));
			await act(async () => {
				await result.current.reloadLayout();
			});
			act(() =>
				result.current.commitOp(() => ({
					monitor: { root: container('mine', 'row', []), floating: [] }
				}))
			);
			act(() => result.current.onForeignLayoutChangeRef.current());
			let closed!: boolean;
			await act(async () => {
				closed = await result.current.prepareClose();
			});
			expect(confirm).toHaveBeenCalledTimes(answers.length);
			expect(closed).toBe(closes);
			expect(invoke.mock.calls.filter(([command]) => command === 'save_layout')).toHaveLength(
				saves
			);
			confirm.mockRestore();
		}
	);
});

describe('answering a change by another window', () => {
	const conflicted = async () => {
		invoke.mockImplementation(async (command: string) =>
			command === 'load_layout' ? document('a', 'saved') : undefined
		);
		const { result } = renderHook(() => useSession('a'));
		await act(async () => void (await result.current.reloadLayout()));
		act(() =>
			result.current.commitOp(() => ({
				monitor: { root: container('mine', 'row', []), floating: [] }
			}))
		);
		await act(async () => void (await result.current.flushPreviewWrite()));
		act(() => result.current.onForeignLayoutChangeRef.current());
		return result;
	};

	it('does not take an undone edit for saved: the file still has it', async () => {
		const session = await conflicted();
		act(() => session.current.undo());
		expect([session.current.dirty, session.current.unwritten]).toEqual([false, true]);
		// Nor when the file changes once more: it asks, and does not reload.
		act(() => session.current.onForeignLayoutChangeRef.current());
		expect([session.current.externalChange, session.current.unwritten]).toEqual([true, true]);
		const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
		await act(async () => void (await session.current.prepareClose()));
		expect(confirm).toHaveBeenCalled();
		const last = invoke.mock.calls.filter(([command]) => command === 'save_layout').at(-1)![1];
		expect(JSON.parse(last.contents).monitors.a.root.id).toBe('saved');
	});

	it('keeps everything as it is when the file cannot be read', async () => {
		const session = await conflicted();
		invoke.mockRejectedValueOnce(new Error('locked'));
		await act(async () => session.current.reloadExternal());
		expect(session.current.externalChange).toBe(true);
		expect(session.current.state.monitor.root.id).toBe('mine');
		await act(async () => session.current.reloadExternal());
		expect(session.current.externalChange).toBe(false);
		expect(session.current.state.monitor.root.id).toBe('saved');
	});

	it('writes what was edited while the theme of the reloaded layout was read', async () => {
		const session = await conflicted();
		let read!: () => void;
		adoptTheme.mockImplementationOnce(() => new Promise((resolve) => (read = resolve)));
		const themed = { ...JSON.parse(document('a', 'saved')), theme: 'theirs' };
		invoke.mockImplementation(async (command: string) =>
			command === 'load_layout' ? JSON.stringify(themed) : undefined
		);
		let done!: Promise<void>;
		await act(async () => {
			done = session.current.reloadExternal();
			await new Promise((resolve) => setTimeout(resolve, 0));
		});
		expect(session.current.state.monitor.root.id).toBe('saved');
		act(() =>
			session.current.commitOp(() => ({
				monitor: { root: container('later', 'row', []), floating: [] }
			}))
		);
		await act(async () => {
			read();
			await done;
			await session.current.flushPreviewWrite();
		});
		const last = invoke.mock.calls.filter(([command]) => command === 'save_layout').at(-1)![1];
		expect(JSON.parse(last.contents).monitors.a.root.id).toBe('later');
	});
});
