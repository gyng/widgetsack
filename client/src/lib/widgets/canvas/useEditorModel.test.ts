import type { LayoutOp } from '../ops';
import { editingDefinitionId } from '../../core/editorMode';
// React adapter and operation-routing tests. Pure state transitions live in core/editorReducer.test.ts.
import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { COALESCE_MS, useEditorModel } from './useEditorModel';
import {
	container,
	isContainer,
	isGroup,
	isLeaf,
	leaf,
	type Library,
	type MonitorLayout,
	type WidgetInstance,
	group
} from '../../core/layoutTree';
import { createWidget } from '../../core/widget';

const ROOT = 'root'; // emptyRoot()'s container id

// Render the model with the root container selected, so addWidget docks into the flow tree (with
// nothing selected, addWidget would drop the widget on the FLOATING layer instead). Returns the hook.
function renderModel() {
	const r = renderHook(() => useEditorModel(true, []));
	act(() => r.result.current.handleOp({ op: 'select', id: ROOT }));
	return r;
}

// Render the model and add `count` flow widgets via handleOp (each its own commit / undo step). Returns
// the hook result + the placed widget ids in insertion order. Re-selects the root before each add so
// every widget lands as a direct root child (addWidget targets the currently-selected container).
// `resetHistory` first: the initial state has historyReady=false, so commits don't record undo until
// the layout is "loaded" (the Canvas dispatches resetHistory after load) — mirror that here.
function modelWith(count: number) {
	const { result } = renderModel();
	act(() => result.current.dispatch({ type: 'resetHistory' }));
	const ids: string[] = [];
	for (let i = 0; i < count; i++) {
		act(() => result.current.handleOp({ op: 'select', id: ROOT }));
		act(() => result.current.handleOp({ op: 'addWidget', widgetType: 'text' }));
		ids.push(result.current.state.selectedId!);
	}
	return { result, ids };
}

// A tiny monitor with one docked text widget under the root (handy for `load` / baseline fixtures).
function oneWidgetMonitor(id = 'w-fix'): MonitorLayout {
	const root = container('root', 'col', [leaf(createWidget('text', id))], { align: 'stretch' });
	return { root, floating: [] };
}

describe('sticky add target (addTarget)', () => {
	// The Outline "+ Row" → Gauge, Bar, Text palette flow: every add lands in the row even though
	// each new widget (a leaf) becomes the selection after its add.
	function modelWithRow() {
		const { result } = renderModel();
		act(() => result.current.handleOp({ op: 'addContainer', kind: 'row' }));
		const rowId = result.current.state.selectedId!;
		return { result, rowId };
	}
	const rowChildren = (result: ReturnType<typeof renderModel>['result'], rowId: string) =>
		(
			result.current.state.monitor.root.children.find((c) => c.id === rowId) as {
				children: unknown[];
			}
		).children.length;

	it('adds keep landing in the container the first add went into, with the new widget selected', () => {
		const { result, rowId } = modelWithRow();
		for (const t of ['gauge', 'bar', 'text']) {
			act(() => result.current.handleOp({ op: 'addWidget', widgetType: t }));
			expect(result.current.state.selectedId).toMatch(new RegExp(`^${t}-`));
			expect(result.current.state.addTarget).toBe(rowId);
		}
		expect(rowChildren(result, rowId)).toBe(3);
		expect(result.current.state.monitor.floating).toHaveLength(0);
	});

	it('selecting something INSIDE the target keeps it; outside (or nothing) clears it', () => {
		const { result, rowId } = modelWithRow();
		act(() => result.current.handleOp({ op: 'addWidget', widgetType: 'gauge' }));
		const gaugeId = result.current.state.selectedId!;
		// A sibling inside the row → still targeting the row.
		act(() => result.current.dispatch({ type: 'selectClick', id: gaugeId }));
		expect(result.current.state.addTarget).toBe(rowId);
		// The root itself is OUTSIDE the row (an ancestor, not a descendant) → cleared.
		act(() => result.current.dispatch({ type: 'select', id: ROOT }));
		expect(result.current.state.addTarget).toBeNull();
		// Re-arm, then deselect everything (a click on empty stage) → cleared.
		act(() => result.current.dispatch({ type: 'select', id: rowId }));
		act(() => result.current.handleOp({ op: 'addWidget', widgetType: 'bar' }));
		expect(result.current.state.addTarget).toBe(rowId);
		act(() => result.current.dispatch({ type: 'setSelectedIds', ids: [], primary: null }));
		expect(result.current.state.addTarget).toBeNull();
		// Re-arm, then a selection-clearing `patch` (monitor switch / cancel) → cleared too.
		act(() => result.current.dispatch({ type: 'select', id: rowId }));
		act(() => result.current.handleOp({ op: 'addWidget', widgetType: 'bar' }));
		act(() =>
			result.current.dispatch({ type: 'patch', patch: { selectedId: null, selectedIds: [] } })
		);
		expect(result.current.state.addTarget).toBeNull();
		// A patch that doesn't touch the selection leaves the target alone.
		act(() => result.current.dispatch({ type: 'select', id: rowId }));
		act(() => result.current.handleOp({ op: 'addWidget', widgetType: 'bar' }));
		act(() => result.current.dispatch({ type: 'patch', patch: { historyReady: true } }));
		expect(result.current.state.addTarget).toBe(rowId);
	});

	it('is dropped when the target container leaves the tree (remove / undo)', () => {
		const { result, rowId } = modelWithRow();
		act(() => result.current.dispatch({ type: 'resetHistory' }));
		act(() => result.current.handleOp({ op: 'addWidget', widgetType: 'gauge' }));
		expect(result.current.state.addTarget).toBe(rowId);
		act(() => result.current.handleOp({ op: 'remove', id: rowId }));
		expect(result.current.state.addTarget).toBeNull();
		// Undo brings the row back but not the stale target (a fresh add re-arms it).
		act(() => result.current.dispatch({ type: 'undo' }));
		expect(result.current.state.addTarget).toBeNull();
	});

	it('a floating add (no target) flags the new widget as justAdded and arms no target', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		act(() => result.current.handleOp({ op: 'addWidget', widgetType: 'gauge' }));
		expect(result.current.state.addTarget).toBeUndefined();
		expect(result.current.state.justAdded).toEqual({
			id: result.current.state.selectedId,
			pan: true
		});
		expect(result.current.state.monitor.floating).toHaveLength(1);
	});
});

describe('alignSelected / distributeSelected (handleOp)', () => {
	it('aligns + distributes the floating selection as ONE commit each (one undo step)', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		act(() => result.current.dispatch({ type: 'resetHistory' }));
		const ids: string[] = [];
		for (const x of [0, 110, 400]) {
			act(() =>
				result.current.handleOp({ op: 'placeNew', item: { type: 'gauge' }, to: { x, y: 448 } })
			);
			ids.push(result.current.state.selectedId!);
		}
		// Nudge the last one down so an align has something to move.
		act(() =>
			result.current.handleOp({
				op: 'patchWidget',
				id: ids[2],
				patch: { rect: { x: 400, y: 900, w: 110, h: 110 } }
			})
		);
		const rects = () =>
			ids.map(
				(id) =>
					(result.current.state.monitor.floating.find((l) => l.id === id)!.unit as WidgetInstance)
						.rect
			);
		const undoBefore = result.current.state.undoStack.length;
		act(() => result.current.handleOp({ op: 'alignSelected', ids, edge: 'top' }));
		expect(rects().map((r) => r.y)).toEqual([448, 448, 448]); // (500 - 55, grid-snapped)
		expect(result.current.state.undoStack.length).toBe(undoBefore + 1);
		act(() => result.current.handleOp({ op: 'distributeSelected', ids, axis: 'horizontal' }));
		const xs = rects().map((r) => r.x);
		expect(xs[1] - xs[0]).toBe(xs[2] - xs[1]);
		expect(result.current.state.undoStack.length).toBe(undoBefore + 2);
		act(() => result.current.dispatch({ type: 'undo' }));
		expect(rects().map((r) => r.y)).toEqual([448, 448, 448]); // (500 - 55, grid-snapped) // the distribute is undone, the align kept
	});
});

describe('op-apply path (commit chokepoint)', () => {
	it('a real commit edit pushes one undo entry and clears redo (after history is ready)', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		// historyReady is false until the first resetHistory (the post-load re-anchor) — commits before
		// then don't record undo.
		act(() => result.current.dispatch({ type: 'resetHistory' }));
		act(() => result.current.handleOp({ op: 'addWidget', widgetType: 'text' }));
		expect(result.current.state.undoStack.length).toBe(1);
		expect(result.current.state.redoStack).toEqual([]);
	});

	it('commits made before resetHistory do NOT record undo (historyReady gate)', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		act(() => result.current.handleOp({ op: 'addWidget', widgetType: 'text' }));
		expect(result.current.state.undoStack).toEqual([]);
	});
});

describe('history sub-reducer (undo / redo)', () => {
	it('undo reverts the monitor to the previous snapshot', () => {
		const { result, ids } = modelWith(2);
		expect(result.current.state.monitor.root.children).toHaveLength(2);
		const beforeUndo = result.current.state.monitor;

		act(() => result.current.dispatch({ type: 'undo' }));
		const s = result.current.state;
		expect(s.monitor.root.children).toHaveLength(1);
		expect(s.monitor.root.children[0].id).toBe(ids[0]);
		expect(s.redoStack).toHaveLength(1); // the undone state is on the redo branch
		expect(s.redoStack[0].monitor).toBe(beforeUndo);
	});

	it('redo re-applies an undone edit', () => {
		const { result } = modelWith(2);
		act(() => result.current.dispatch({ type: 'undo' }));
		expect(result.current.state.monitor.root.children).toHaveLength(1);
		act(() => result.current.dispatch({ type: 'redo' }));
		expect(result.current.state.monitor.root.children).toHaveLength(2);
		expect(result.current.state.redoStack).toEqual([]);
	});

	it('redo on an empty stack is a no-op', () => {
		const { result } = modelWith(1);
		const before = result.current.state;
		act(() => result.current.dispatch({ type: 'redo' }));
		expect(result.current.state).toBe(before);
	});

	it('a fresh edit after an undo clears the redo branch', () => {
		const { result } = modelWith(2);
		act(() => result.current.dispatch({ type: 'undo' }));
		expect(result.current.state.redoStack).toHaveLength(1);
		act(() => result.current.handleOp({ op: 'addWidget', widgetType: 'text' }));
		expect(result.current.state.redoStack).toEqual([]); // recordHistory cleared it
	});

	it('multiple edits then undo walks back one step at a time', () => {
		const { result } = modelWith(3);
		expect(result.current.state.monitor.root.children).toHaveLength(3);
		act(() => result.current.dispatch({ type: 'undo' }));
		expect(result.current.state.monitor.root.children).toHaveLength(2);
		act(() => result.current.dispatch({ type: 'undo' }));
		expect(result.current.state.monitor.root.children).toHaveLength(1);
	});
});

describe('undo snapshots cover every commit-able field', () => {
	it('undo after a cross-monitor move restores the widget AND drops the queued extra', () => {
		const { result, ids } = modelWith(1);
		const extra = {
			key: 'other',
			area: { x: 0, y: 0, w: 1920, h: 1080 },
			leaf: leaf(createWidget('text', 'moved'))
		};
		act(() =>
			result.current.commitOp((s) => ({
				monitor: { ...s.monitor, root: { ...s.monitor.root, children: [] } },
				pendingExtras: [...s.pendingExtras, extra]
			}))
		);
		expect(result.current.state.pendingExtras).toEqual([extra]);
		// Before the fix pendingExtras sat outside the snapshot: undo put the widget back on THIS
		// monitor while the extra stayed queued, so Save then duplicated it onto the other monitor.
		act(() => result.current.dispatch({ type: 'undo' }));
		expect(result.current.state.monitor.root.children).toHaveLength(1);
		expect(result.current.state.monitor.root.children[0].id).toBe(ids[0]);
		expect(result.current.state.pendingExtras).toEqual([]);
		act(() => result.current.dispatch({ type: 'redo' }));
		expect(result.current.state.monitor.root.children).toHaveLength(0);
		expect(result.current.state.pendingExtras).toEqual([extra]);
	});

	it('a theme switch is its own undo step (Ctrl+Z undoes the most recent change of any kind)', () => {
		const { result } = modelWith(1);
		act(() => result.current.dispatch({ type: 'setTheme', name: 'builtin:nord' }));
		act(() => result.current.commitOp(() => ({}))); // the setTheme path commits a no-op patch
		expect(result.current.state.undoStack).toHaveLength(2);
		act(() => result.current.dispatch({ type: 'undo' }));
		expect(result.current.state.selectedTheme).toBe('');
		expect(result.current.state.monitor.root.children).toHaveLength(1); // the widget survives
		act(() => result.current.dispatch({ type: 'redo' }));
		expect(result.current.state.selectedTheme).toBe('builtin:nord');
	});

	it('token overrides and the theme lock undo/redo too', () => {
		const { result } = modelWith(0);
		act(() => result.current.handleOp({ op: 'setToken', key: '--np-accent', value: '#f00' }));
		act(() => result.current.dispatch({ type: 'patch', patch: { themeLock: false } }));
		act(() => result.current.commitOp(() => ({})));
		expect(result.current.state.undoStack).toHaveLength(2);
		act(() => result.current.dispatch({ type: 'undo' }));
		expect(result.current.state.themeLock).toBe(true);
		expect(result.current.state.tokenOverrides).toEqual({ '--np-accent': '#f00' });
		act(() => result.current.dispatch({ type: 'undo' }));
		expect(result.current.state.tokenOverrides).toEqual({});
		act(() => result.current.dispatch({ type: 'redo' }));
		expect(result.current.state.tokenOverrides).toEqual({ '--np-accent': '#f00' });
		expect(result.current.state.redoStack).toHaveLength(1);
	});
});

describe('undo coalescing (per-keystroke / key-repeat bursts)', () => {
	type Model = { current: ReturnType<typeof useEditorModel> };
	// Drive the commit chokepoint with an explicit clock so the COALESCE_MS window is deterministic.
	const typeChar = (
		result: Model,
		id: string,
		label: string,
		at: number,
		key = `patchWidget:${id}:label`
	) =>
		act(() =>
			result.current.dispatch({
				type: 'op',
				commit: true,
				coalesceKey: key,
				at,
				run: (s) => ({
					monitor: {
						...s.monitor,
						root: {
							...s.monitor.root,
							children: s.monitor.root.children.map((n) =>
								isLeaf(n) && n.id === id
									? {
											...n,
											unit: {
												...n.unit,
												config: { ...(n.unit as WidgetInstance).config, label }
											}
										}
									: n
							)
						}
					}
				})
			})
		);
	const labelOf = (result: Model, id: string) => {
		const n = result.current.state.monitor.root.children.find((c) => c.id === id);
		return ((n as { unit: WidgetInstance }).unit.config as { label?: string }).label;
	};

	it('same-key commits within the window fold into ONE undo step; one Ctrl+Z reverts the word', () => {
		const { result, ids } = modelWith(1);
		const before = result.current.state.undoStack.length;
		const label0 = labelOf(result, ids[0]); // the text widget's default label
		typeChar(result, ids[0], 'h', 1000);
		typeChar(result, ids[0], 'hi', 1100);
		typeChar(result, ids[0], 'hi!', 1500);
		expect(result.current.state.undoStack).toHaveLength(before + 1);
		expect(labelOf(result, ids[0])).toBe('hi!');
		act(() => result.current.dispatch({ type: 'undo' }));
		expect(labelOf(result, ids[0])).toBe(label0); // back to before the burst began
		act(() => result.current.dispatch({ type: 'redo' }));
		expect(labelOf(result, ids[0])).toBe('hi!');
	});

	it('a pause longer than COALESCE_MS, a different key, or no key starts a new undo step', () => {
		const { result, ids } = modelWith(1);
		const before = result.current.state.undoStack.length;
		typeChar(result, ids[0], 'a', 1000);
		typeChar(result, ids[0], 'ab', 1000 + COALESCE_MS); // exactly the window → NOT within it
		expect(result.current.state.undoStack).toHaveLength(before + 2);
		typeChar(result, ids[0], 'abc', 1000 + COALESCE_MS + 10, `patchWidget:${ids[0]}:other`);
		expect(result.current.state.undoStack).toHaveLength(before + 3);
		// An un-keyed commit never coalesces (and resets the key), even back-to-back.
		act(() => result.current.commitOp((s) => ({ monitor: { ...s.monitor, floating: [] } })));
		typeChar(result, ids[0], 'abcd', 1000 + COALESCE_MS + 20);
		expect(result.current.state.undoStack).toHaveLength(before + 5);
	});

	it('an undo ends the burst: the next same-key edit is a fresh step, and the redo branch clears', () => {
		const { result, ids } = modelWith(1);
		const label0 = labelOf(result, ids[0]);
		typeChar(result, ids[0], 'x', 1000);
		act(() => result.current.dispatch({ type: 'undo' }));
		expect(result.current.state.redoStack).toHaveLength(1);
		typeChar(result, ids[0], 'y', 1050); // would have coalesced without the undo reset
		expect(result.current.state.redoStack).toEqual([]);
		act(() => result.current.dispatch({ type: 'undo' }));
		expect(labelOf(result, ids[0])).toBe(label0);
	});

	it('undoes a dragged background setting in one step, but not a new kind', () => {
		const { result } = modelWith(1);
		const depth = () => result.current.state.undoStack.length;
		const set = (opacity: number, burst?: string) =>
			act(() =>
				result.current.handleOp({
					op: 'setBackground',
					spec: { kind: 'color', src: '#000', opacity },
					burst
				})
			);
		const start = depth();
		set(1);
		set(0.9, 'opacity');
		set(0.8, 'opacity');
		expect(depth()).toBe(start + 2);
	});

	it('handleOp patchWidget forwards the op coalesce key (Inspector text fields)', () => {
		const { result, ids } = modelWith(1);
		const before = result.current.state.undoStack.length;
		const key = `patchWidget:${ids[0]}:label`;
		act(() =>
			result.current.handleOp({
				op: 'patchWidget',
				id: ids[0],
				patch: { config: { label: 'a' } },
				coalesce: key
			})
		);
		act(() =>
			result.current.handleOp({
				op: 'patchWidget',
				id: ids[0],
				patch: { config: { label: 'ab' } },
				coalesce: key
			})
		);
		expect(result.current.state.undoStack).toHaveLength(before + 1);
		expect(result.current.state.lastCommit?.key).toBe(key);
	});
});

describe('history reset + baseline', () => {
	it('resetHistory clears both stacks and re-anchors lastSnap', () => {
		const { result } = modelWith(2);
		expect(result.current.state.undoStack.length).toBeGreaterThan(0);
		act(() => result.current.dispatch({ type: 'resetHistory' }));
		const s = result.current.state;
		expect(s.undoStack).toEqual([]);
		expect(s.redoStack).toEqual([]);
		expect(s.historyReady).toBe(true);
		expect(s.lastSnap?.monitor).toBe(s.monitor);
	});

	it('setBaseline captures the current monitor/library/theme/tokens as the saved baseline', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		act(() => result.current.dispatch({ type: 'setTheme', name: 'builtin:dark' }));
		act(() => result.current.handleOp({ op: 'setToken', key: '--accent', value: '#f00' }));
		act(() => result.current.dispatch({ type: 'setBaseline' }));
		const b = result.current.state.savedBaseline!;
		expect(b).not.toBeNull();
		expect(b.monitor).toBe(result.current.state.monitor);
		expect(b.theme).toBe('builtin:dark');
		expect(b.globalTheme).toBe('builtin:dark');
		expect(b.tokens).toEqual({ '--accent': '#f00' });
	});
});

describe('def-edit sub-reducer', () => {
	it('cloneDef copies the source css + params by value onto the copy', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		// Seed a def carrying css + params (the optional fields cloneDef must carry over).
		act(() => result.current.dispatch({ type: 'newWidget' }));
		const srcId = editingDefinitionId(result.current.state.mode)!;
		act(() => result.current.dispatch({ type: 'endDefEdit' }));
		act(() => result.current.handleOp({ op: 'setDefCss', defId: srcId, css: '.a{}' }));
		act(() =>
			result.current.handleOp({ op: 'addDefParam', defId: srcId, key: 'core', target: 'unit.s' })
		);

		act(() => result.current.dispatch({ type: 'cloneDef', defId: srcId }));
		const s = result.current.state;
		const copy = s.library!.defs.find((d) => d.id !== srcId)!;
		expect(copy.css).toBe('.a{}');
		expect(copy.params).toEqual([{ key: 'core', target: 'unit.s' }]);
		// params are cloned per-entry, not shared with the source def.
		const src = s.library!.defs.find((d) => d.id === srcId)!;
		expect(copy.params![0]).not.toBe(src.params![0]);
	});

	it('enterDefEdit scopes the monitor to the def and stashes the real layout', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		act(() => result.current.dispatch({ type: 'newWidget' }));
		const defId = editingDefinitionId(result.current.state.mode)!;
		// Fold the open def first; now re-enter via the handleOp editDef path.
		act(() => result.current.dispatch({ type: 'endDefEdit' }));
		const realMonitor = result.current.state.monitor;
		act(() => result.current.handleOp({ op: 'editDef', defId }));
		const s = result.current.state;
		expect(editingDefinitionId(s.mode)).toBe(defId);
		expect(s.mode.kind === 'layout' ? null : s.mode.desktop).toBe(realMonitor);
		expect(s.monitor.root.id).toContain(defId); // scopedMonitorFromDef rooted the def's child
	});

	it('endDefEdit writes the scoped tree back onto the def, restores the monitor, and commits', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		const realMonitor = result.current.state.monitor;
		act(() => result.current.dispatch({ type: 'newWidget' }));
		const defId = editingDefinitionId(result.current.state.mode)!;
		const seqBefore = result.current.state.saveSeq;
		// Edit the scoped tree (add a widget into the def's root) before folding it back.
		act(() => result.current.handleOp({ op: 'addWidget', widgetType: 'text' }));
		const editedScopedRoot = result.current.state.monitor.root;

		act(() => result.current.dispatch({ type: 'endDefEdit' }));
		const s = result.current.state;
		expect(editingDefinitionId(s.mode)).toBeNull();
		expect(s.mode.kind === 'layout' ? null : s.mode.desktop).toBeNull();
		expect(s.monitor).toBe(realMonitor); // back on the real layout
		const def = s.library!.defs.find((d) => d.id === defId)!;
		expect(def.child).toBe(editedScopedRoot); // the scoped edit was synced into the def
		expect(s.saveSeq).toBeGreaterThan(seqBefore); // endDefEdit runs a commit (saveLayout)
	});
});

describe('load / theme / monitor sub-reducer', () => {
	it('extrasFlushed clears the queued extras from the state AND every history snapshot', () => {
		// Before any load (no lastSnap yet) it is a plain clear.
		const fresh = renderHook(() => useEditorModel(true, []));
		act(() => fresh.result.current.dispatch({ type: 'extrasFlushed' }));
		expect(fresh.result.current.state.lastSnap).toBeNull();
		expect(fresh.result.current.state.pendingExtras).toEqual([]);

		const { result } = modelWith(1);
		const extra = {
			key: 'other',
			area: { x: 0, y: 0, w: 1920, h: 1080 },
			leaf: leaf(createWidget('text', 'moved'))
		};
		// A cross-monitor move: the leaf leaves this monitor and is queued for the other one.
		act(() =>
			result.current.commitOp((s) => ({
				monitor: { ...s.monitor, root: { ...s.monitor.root, children: [] } },
				pendingExtras: [...s.pendingExtras, extra]
			}))
		);
		expect(result.current.state.pendingExtras).toEqual([extra]);
		expect(result.current.state.lastSnap?.pendingExtras).toEqual([extra]);
		// Save wrote the extra to the other monitor's record → flush it everywhere.
		act(() => result.current.dispatch({ type: 'extrasFlushed' }));
		expect(result.current.state.pendingExtras).toEqual([]);
		expect(result.current.state.lastSnap?.pendingExtras).toEqual([]);
		// Undoing the move brings the widget back here but must NOT re-queue the (already written)
		// extra — otherwise the next Save appends it to the other monitor a second time.
		act(() => result.current.dispatch({ type: 'undo' }));
		expect(result.current.state.monitor.root.children).toHaveLength(1);
		expect(result.current.state.pendingExtras).toEqual([]);
		act(() => result.current.dispatch({ type: 'redo' }));
		expect(result.current.state.pendingExtras).toEqual([]);
	});

	it('revertToBaseline restores the saved baseline and clears pendingExtras', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		const baselineMon = oneWidgetMonitor('base');
		const baselineLib: Library = { version: 1, defs: [] };
		// Establish a baseline via load + setBaseline, then drift the editor, then revert.
		act(() =>
			result.current.dispatch({
				type: 'load',
				patch: {
					monitor: baselineMon,
					library: baselineLib,
					selectedTheme: 'builtin:dark',
					tokenOverrides: { '--accent': '#abc' }
				}
			})
		);
		act(() => result.current.dispatch({ type: 'setBaseline' }));
		// Drift: change theme + add a widget + queue an extra.
		act(() => result.current.dispatch({ type: 'setTheme', name: 'changed' }));
		act(() => result.current.handleOp({ op: 'addWidget', widgetType: 'text' }));
		act(() =>
			result.current.dispatch({
				type: 'patch',
				patch: {
					pendingExtras: [
						{
							key: 'k',
							area: { x: 0, y: 0, w: 1920, h: 1080 },
							leaf: leaf(createWidget('text', 'extra'))
						}
					]
				}
			})
		);

		act(() => result.current.dispatch({ type: 'revertToBaseline' }));
		const s = result.current.state;
		expect(s.monitor).toBe(baselineMon);
		expect(s.library).toBe(baselineLib);
		expect(s.selectedTheme).toBe('builtin:dark');
		expect(s.tokenOverrides).toEqual({ '--accent': '#abc' });
		expect(s.pendingExtras).toEqual([]);
	});

	it('revertToBaseline is a no-op when no baseline was ever captured', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		act(() => result.current.handleOp({ op: 'addWidget', widgetType: 'text' }));
		const before = result.current.state;
		act(() => result.current.dispatch({ type: 'revertToBaseline' }));
		expect(result.current.state).toBe(before);
	});
});

describe('handleOp switch (Inspector / Outline / menu funnel)', () => {
	it('select routes to a non-saving selection', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		const seq0 = result.current.state.saveSeq;
		act(() => result.current.handleOp({ op: 'select', id: 'sel' }));
		expect(result.current.state.selectedId).toBe('sel');
		expect(result.current.state.saveSeq).toBe(seq0); // selection isn't persisted
	});

	it('addContainer / split / collapse / remove drive the flow tree and commit', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		// addContainer into the root.
		act(() => result.current.handleOp({ op: 'addContainer', kind: 'row' }));
		const rowId = result.current.state.selectedId!;
		expect(result.current.state.monitor.root.children.map((c) => c.id)).toContain(rowId);

		// split the new row into rows.
		act(() => result.current.handleOp({ op: 'split', id: rowId, dir: 'rows' }));
		const splitNode = result.current.state.monitor.root.children.find((c) => c.id === rowId)!;
		expect(isContainer(splitNode) && splitNode.children.length).toBeGreaterThan(0);

		// collapse it back.
		act(() => result.current.handleOp({ op: 'collapse', id: rowId }));
		expect(result.current.state.selectedId).toBe(rowId);

		// remove it.
		act(() => result.current.handleOp({ op: 'remove', id: rowId }));
		expect(result.current.state.monitor.root.children.map((c) => c.id)).not.toContain(rowId);
	});

	it('moveUp / moveDown / indent / outdent reorder and reparent siblings', () => {
		// Two sibling containers under the root (containerId pins them to root level, since addContainer
		// otherwise targets the just-selected container — which would nest them).
		const { result } = renderHook(() => useEditorModel(true, []));
		act(() => result.current.handleOp({ op: 'addContainer', kind: 'col', containerId: ROOT }));
		const aId = result.current.state.selectedId!;
		act(() => result.current.handleOp({ op: 'addContainer', kind: 'col', containerId: ROOT }));
		const bId = result.current.state.selectedId!;
		const order0 = result.current.state.monitor.root.children.map((c) => c.id);
		expect(order0).toEqual([aId, bId]);

		act(() => result.current.handleOp({ op: 'moveUp', id: bId }));
		expect(result.current.state.monitor.root.children.map((c) => c.id)).toEqual([bId, aId]);
		act(() => result.current.handleOp({ op: 'moveDown', id: bId }));
		expect(result.current.state.monitor.root.children.map((c) => c.id)).toEqual([aId, bId]);

		// indent b into a (the previous sibling container), then outdent it back to the root.
		act(() => result.current.handleOp({ op: 'indent', id: bId }));
		const aNode = result.current.state.monitor.root.children[0];
		expect(isContainer(aNode) && aNode.children.map((c) => c.id)).toContain(bId);
		act(() => result.current.handleOp({ op: 'outdent', id: bId }));
		expect(result.current.state.monitor.root.children.map((c) => c.id)).toContain(bId);
	});

	it('placeNew / float / dock move a leaf between the flow and floating layers', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		// Drop a floating widget on the stage.
		act(() =>
			result.current.handleOp({ op: 'placeNew', item: { type: 'text' }, to: { x: 100, y: 50 } })
		);
		const id = result.current.state.selectedId!;
		expect(result.current.state.monitor.floating.map((l) => l.id)).toContain(id);

		// Dock it into the flow root, then float it back out.
		act(() => result.current.handleOp({ op: 'dock', id }));
		expect(result.current.state.monitor.root.children.map((c) => c.id)).toContain(id);
		act(() => result.current.handleOp({ op: 'float', id }));
		expect(result.current.state.monitor.floating.map((l) => l.id)).toContain(id);
	});

	it('makeWidget wraps a leaf into a group + library def; ungroup inlines it back', () => {
		const { result } = renderModel();
		act(() => result.current.handleOp({ op: 'addWidget', widgetType: 'text' }));
		const id = result.current.state.selectedId!;
		act(() => result.current.handleOp({ op: 'makeWidget', id }));
		const s1 = result.current.state;
		expect(s1.library?.defs.length).toBe(1);
		const grpId = s1.selectedId!;
		const grpNode = s1.monitor.root.children.find((c) => c.id === grpId)!;
		expect(isLeaf(grpNode) && isGroup(grpNode.unit)).toBe(true);

		act(() => result.current.handleOp({ op: 'unlink', id: grpId }));
		const placed = result.current.state.monitor.root.children.find(({ id }) => id === grpId);
		expect(isLeaf(placed!) && placed.unit).not.toHaveProperty('def');
		act(() => result.current.handleOp({ op: 'ungroup', id: grpId }));
		// ungroup leaves the underlying widget in the tree (inlined) — the group leaf is gone.
		const after = result.current.state.monitor.root.children;
		expect(after.some((c) => isLeaf(c) && isGroup(c.unit))).toBe(false);
	});

	it('insertWidget instantiates a library def as a new group on a free place', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		// Seed a def via newWidget → endDefEdit so the library has one.
		act(() => result.current.dispatch({ type: 'newWidget' }));
		const defId = editingDefinitionId(result.current.state.mode)!;
		act(() => result.current.dispatch({ type: 'endDefEdit' }));
		act(() => result.current.handleOp({ op: 'insertWidget', defId }));
		const grpId = result.current.state.selectedId!;
		const node = result.current.state.monitor.floating.find((c) => c.id === grpId)!;
		expect(isLeaf(node) && isGroup(node.unit) && node.unit.def).toBe(defId);
	});

	it('renameDef / setDefSize / setDefCss / addDefParam mutate a library def; deleteDef removes it', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		act(() => result.current.dispatch({ type: 'newWidget' }));
		const defId = editingDefinitionId(result.current.state.mode)!;
		act(() => result.current.dispatch({ type: 'endDefEdit' }));

		act(() => result.current.handleOp({ op: 'renameDef', defId, name: 'renamed' }));
		act(() => result.current.handleOp({ op: 'setDefSize', defId, w: 321, h: 222 }));
		act(() => result.current.handleOp({ op: 'setDefCss', defId, css: '.x{}' }));
		act(() => result.current.handleOp({ op: 'addDefParam', defId, key: 'core', target: 'unit.s' }));
		const def = result.current.state.library!.defs.find((d) => d.id === defId)!;
		expect(def.name).toBe('renamed');
		expect(def.size).toEqual({ w: 321, h: 222 });
		expect(def.css).toBe('.x{}');
		expect(def.params).toEqual([{ key: 'core', target: 'unit.s' }]);

		act(() => result.current.handleOp({ op: 'deleteDef', defId }));
		expect(result.current.state.library!.defs.find((d) => d.id === defId)).toBeUndefined();
	});

	it('token ops: setToken / setTokens / clearTokens', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		act(() => result.current.handleOp({ op: 'setToken', key: '--a', value: '#1' }));
		act(() => result.current.handleOp({ op: 'setTokens', tokens: { '--b': '#2', '--c': '#3' } }));
		expect(result.current.state.tokenOverrides).toEqual({ '--a': '#1', '--b': '#2', '--c': '#3' });
		act(() => result.current.handleOp({ op: 'clearTokens' }));
		expect(result.current.state.tokenOverrides).toEqual({});
	});

	it('keeps what is added in cells in grid mode, as one undo step each', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		act(() => result.current.dispatch({ type: 'resetHistory' }));
		const geometry = { bounds: { x: 0, y: 0, w: 980, h: 500 }, solved: new Map() };
		const run = (op: LayoutOp) => act(() => result.current.handleOp(op, geometry));
		const spans = () =>
			result.current.state.monitor.floating.map((l) => {
				const { x, y } = (l.unit as WidgetInstance).rect;
				return [x, y];
			});
		run({ op: 'setGrid', grid: { cols: 8, gap: 20 } });
		run({ op: 'addWidget', widgetType: 'gauge' } as LayoutOp);
		run({ op: 'addWidget', widgetType: 'gauge' } as LayoutOp);
		for (const [x, y] of spans()) expect([(x - 20) % 120, (y - 20) % 120]).toEqual([0, 0]);
		expect(new Set(spans().map(String)).size).toBe(2);
		run({ op: 'setMode', mode: 'free' });
		expect(result.current.state.monitor.mode).toBe('free');
		expect(result.current.state.undoStack).toHaveLength(4);
	});

	it('setBackground sets and clears the monitor background', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		act(() =>
			result.current.handleOp({ op: 'setBackground', spec: { kind: 'color', src: '#000' } })
		);
		expect(result.current.state.monitor.background).toEqual({ kind: 'color', src: '#000' });
		act(() => result.current.handleOp({ op: 'setBackground', spec: undefined }));
		expect(result.current.state.monitor.background).toBeUndefined();
	});

	it('per-widget token ops: setWidgetToken then clearWidgetTokens', () => {
		const { result } = renderModel();
		act(() => result.current.handleOp({ op: 'addWidget', widgetType: 'text' }));
		const id = result.current.state.selectedId!;
		act(() => result.current.handleOp({ op: 'setWidgetToken', id, key: '--fg', value: '#fff' }));
		const node1 = result.current.state.monitor.root.children.find((c) => c.id === id)!;
		expect(isLeaf(node1) && node1.unit.tokens).toEqual({ '--fg': '#fff' });
		act(() => result.current.handleOp({ op: 'clearWidgetTokens', id }));
		const node2 = result.current.state.monitor.root.children.find((c) => c.id === id)!;
		expect(isLeaf(node2) && node2.unit.tokens).toBeUndefined();
	});

	it('patchWidget / resetWidget / setBasis / setLeafAlign / setLeafBox edit a flow leaf', () => {
		const { result } = renderModel();
		act(() => result.current.handleOp({ op: 'addWidget', widgetType: 'text' }));
		const id = result.current.state.selectedId!;

		act(() => result.current.handleOp({ op: 'patchWidget', id, patch: { config: { custom: 1 } } }));
		// Two edits sent before either is drawn both count.
		act(() => {
			result.current.handleOp({ op: 'setConfig', id, key: 'first', value: 1 });
			result.current.handleOp({ op: 'setConfig', id, key: 'second', value: 2 });
		});
		const edited = result.current.state.monitor.root.children.find((c) => c.id === id)!;
		expect(isLeaf(edited) && (edited.unit as WidgetInstance).config).toMatchObject({
			custom: 1,
			first: 1,
			second: 2
		});
		act(() => result.current.handleOp({ op: 'setBasis', id, basis: { fr: 2 } }));
		act(() => result.current.handleOp({ op: 'setLeafAlign', id, halign: 'center', valign: 'top' }));
		act(() => result.current.handleOp({ op: 'setLeafBox', id, field: 'pad', value: 7 }));
		const node = result.current.state.monitor.root.children.find((c) => c.id === id)!;
		expect(isLeaf(node) && (node.unit as WidgetInstance).config.custom).toBe(1);
		expect(isLeaf(node) && node.basis).toEqual({ fr: 2 });
		expect(isLeaf(node) && node.halign).toBe('center');
		expect(isLeaf(node) && node.valign).toBe('top');
		expect(isLeaf(node) && node.pad).toBe(7);

		// resetWidget restores config back to the type defaults (custom key gone).
		act(() => result.current.handleOp({ op: 'resetWidget', id }));
		const reset = result.current.state.monitor.root.children.find((c) => c.id === id)!;
		expect(isLeaf(reset) && (reset.unit as WidgetInstance).config.custom).toBeUndefined();
	});

	it('patchContainer / distributeEvenly edit a container; reparent moves a node into it', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		act(() => result.current.handleOp({ op: 'addContainer', kind: 'col' }));
		const colId = result.current.state.selectedId!;
		act(() => result.current.handleOp({ op: 'patchContainer', id: colId, patch: { gap: 12 } }));
		const colNode = result.current.state.monitor.root.children.find((c) => c.id === colId)!;
		expect(isContainer(colNode) && colNode.gap).toBe(12);

		// Add a widget then reparent it into the col, then distributeEvenly across the col.
		act(() => result.current.handleOp({ op: 'addWidget', widgetType: 'text' }));
		const wId = result.current.state.selectedId!;
		act(() => result.current.handleOp({ op: 'reparent', id: wId, containerId: colId }));
		const col2 = result.current.state.monitor.root.children.find((c) => c.id === colId)!;
		expect(isContainer(col2) && col2.children.map((c) => c.id)).toContain(wId);
		act(() => result.current.handleOp({ op: 'distributeEvenly', containerId: colId }));
		const col3 = result.current.state.monitor.root.children.find((c) => c.id === colId)!;
		expect(isContainer(col3) && col3.children.every((c) => isLeaf(c) && c.basis)).toBe(true);
	});

	it('placeNew / addBeside place containers/widgets next to a target', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		act(() => result.current.handleOp({ op: 'addContainer', kind: 'col' }));
		const colId = result.current.state.selectedId!;
		// Into the column.
		act(() =>
			result.current.handleOp({
				op: 'placeNew',
				item: { type: 'text' },
				to: { parentId: colId, index: 0 }
			})
		);
		const dropped = result.current.state.selectedId!;
		const col = result.current.state.monitor.root.children.find((c) => c.id === colId)!;
		expect(isContainer(col) && col.children.map((c) => c.id)).toContain(dropped);

		act(() => result.current.handleOp({ op: 'duplicate', ids: [dropped] }));
		expect(result.current.state.selectedId).not.toBe(dropped);

		// addBeside the col → a sibling under the root.
		act(() => result.current.handleOp({ op: 'addBeside', id: colId, kind: 'row' }));
		const besideId = result.current.state.selectedId!;
		expect(result.current.state.monitor.root.children.map((c) => c.id)).toContain(besideId);
	});

	it('patchGroup edits a group; replaceNode swaps a node wholesale', () => {
		const { result } = renderModel();
		act(() => result.current.handleOp({ op: 'addWidget', widgetType: 'text' }));
		const id = result.current.state.selectedId!;
		act(() => result.current.handleOp({ op: 'makeWidget', id }));
		const grpId = result.current.state.selectedId!;
		act(() => result.current.handleOp({ op: 'patchGroup', id: grpId, patch: { name: 'grpname' } }));
		const grp = result.current.state.monitor.root.children.find((c) => c.id === grpId)!;
		expect(isLeaf(grp) && isGroup(grp.unit) && grp.unit.name).toBe('grpname');

		// replaceNode swaps the group leaf for a fresh primitive leaf at the same id.
		const replacement = leaf(createWidget('text', grpId));
		act(() => result.current.handleOp({ op: 'replaceNode', id: grpId, node: replacement }));
		const swapped = result.current.state.monitor.root.children.find((c) => c.id === grpId)!;
		expect(isLeaf(swapped) && isGroup(swapped.unit)).toBe(false);
	});

	it('endDefEdit via handleOp folds the open def back', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		act(() => result.current.dispatch({ type: 'newWidget' }));
		expect(editingDefinitionId(result.current.state.mode)).not.toBeNull();
		act(() => result.current.handleOp({ op: 'endDefEdit' }));
		expect(editingDefinitionId(result.current.state.mode)).toBeNull();
	});
});

describe('hook identity', () => {
	it('seeds the monitor with the demo floating leaves and a fresh empty root', () => {
		const seed = [leaf(createWidget('text', 'seed-1'))];
		const { result } = renderHook(() => useEditorModel(false, seed));
		expect(result.current.state.studio).toBe(false);
		expect(result.current.state.monitor.floating.map((l) => l.id)).toEqual(['seed-1']);
		expect(result.current.state.monitor.root.children).toEqual([]);
	});

	it('exposes a stable handleOp / commitOp / mutateNoSave across re-renders', () => {
		const { result, rerender } = renderHook(() => useEditorModel(true, []));
		const first = {
			handleOp: result.current.handleOp,
			commitOp: result.current.commitOp,
			mutateNoSave: result.current.mutateNoSave
		};
		rerender();
		expect(result.current.handleOp).toBe(first.handleOp);
		expect(result.current.commitOp).toBe(first.commitOp);
		expect(result.current.mutateNoSave).toBe(first.mutateNoSave);
	});
});

describe('saved definition snapshots', () => {
	it('keeps the desktop and the saved definition when reverting edits after a scoped Save', () => {
		const { result } = renderModel();
		const desktop = result.current.state.monitor;
		act(() => result.current.dispatch({ type: 'newWidget' }));
		const saved = { root: container('saved-definition', 'row', []), floating: [] };
		act(() => result.current.commitOp(() => ({ monitor: saved })));
		act(() => result.current.dispatch({ type: 'setBaseline' }));
		act(() => result.current.commitOp(() => ({ monitor: oneWidgetMonitor('later') })));
		act(() => result.current.dispatch({ type: 'revertToBaseline' }));
		expect(result.current.state.monitor).toBe(desktop);
		expect(result.current.state.library?.defs[0].child).toBe(saved.root);
		expect(result.current.state.mode.kind).toBe('layout');
	});
	it('does not reopen a definition when its Save completes after leaving the designer', () => {
		const { result } = renderModel();
		const desktop = result.current.state.monitor;
		act(() => result.current.dispatch({ type: 'newWidget' }));
		const snapshot = result.current.state;
		act(() => result.current.dispatch({ type: 'endDefEdit' }));
		act(() => result.current.dispatch({ type: 'setBaseline', snapshot }));
		expect(result.current.state.mode.kind).toBe('layout');
		expect(result.current.state.monitor).toBe(desktop);
		expect(result.current.state.savedBaseline?.monitor).toBe(desktop);
	});
});

it('opens a group at the size it is shown, in whole pixels, without saving', () => {
	const { result } = renderHook(() => useEditorModel(true, []));
	const text = leaf(createWidget('text', 't'));
	const box = leaf(group('g', { w: 100, h: 50 }, text));
	const monitor = { root: container('root', 'col', []), floating: [box] };
	act(() => result.current.dispatch({ type: 'load', patch: { monitor } }));
	const { saveSeq } = result.current.state;
	const solved = new Map([['g', { x: 10.4, y: 20.6, w: 120.5, h: 60.2 }]]);
	const bounds = { x: 0, y: 0, w: 1000, h: 800 };
	act(() => result.current.handleOp({ op: 'openPanel', id: 'g', part: 't' }, { solved, bounds }));
	expect(result.current.state).toMatchObject({
		mode: { kind: 'panel', rect: { x: 10, y: 21, w: 121, h: 60 } },
		selectedId: 't',
		saveSeq
	});
	act(() => result.current.dispatch({ type: 'endDefEdit' }));
	act(() => result.current.handleOp({ op: 'openPanel', id: 'g' }));
	expect(result.current.state.mode).toMatchObject({ rect: { x: 0, y: 0, w: 320, h: 200 } });
});

describe('copying and arranging', () => {
	it('duplicates, cuts and pastes, each as one step', () => {
		const { result, ids } = modelWith(2);
		const count = () => result.current.state.monitor.root.children.length;
		act(() => result.current.handleOp({ op: 'duplicate', ids: [ids[0]] }));
		expect(count()).toBe(3);
		const flow = [leaf(createWidget('gauge', 'copied'))];
		act(() => result.current.handleOp({ op: 'paste', copied: { free: [], flow } }));
		expect(count()).toBe(4);
		act(() => result.current.handleOp({ op: 'cut', ids }));
		expect(count()).toBe(2);
		expect(result.current.state.selectedId).toBeNull();
		act(() => result.current.dispatch({ type: 'undo' }));
		expect(count()).toBe(4);
	});

	it('keeps edits from anywhere to the mode of what is on screen', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		const loose = leaf({ ...createWidget('gauge', 'g'), rect: { x: 7, y: 7, w: 90, h: 90 } });
		const put = () =>
			result.current.commitOp((s) => ({
				monitor: { ...s.monitor, mode: 'grid', grid: { cols: 8, gap: 20 }, floating: [loose] }
			}));
		const rect = () => (result.current.state.monitor.floating[0].unit as WidgetInstance).rect;
		act(put);
		expect(rect()).toMatchObject({ x: 7, y: 7 });
		result.current.stageRef.current = {
			bounds: { x: 0, y: 0, w: 980, h: 500 },
			solved: new Map()
		} as never;
		act(put);
		expect(rect()).toEqual({ x: 20, y: 20, w: 100, h: 100 });
		act(() => result.current.commitOp(() => ({ selectedId: 'g' })));
		expect(result.current.state.selectedId).toBe('g');
	});

	it('opens a saved layout in its own mode, whatever this monitor is in', () => {
		const { result } = renderHook(() => useEditorModel(true, []));
		const saved = modelWith(2).result.current.state.monitor;
		const row = { ...saved, mode: undefined };
		act(() => result.current.openLayout(row));
		expect(result.current.state.monitor).toBe(row); // nothing is on screen yet
		result.current.stageRef.current = {
			bounds: { x: 0, y: 0, w: 980, h: 500 },
			solved: new Map()
		} as never;
		act(() =>
			result.current.handleOp({ op: 'setMode', mode: 'grid' }, result.current.stageRef.current!)
		);
		act(() => result.current.openLayout(row));
		expect(result.current.state.monitor).toMatchObject({ mode: 'free', root: row.root });
		expect(result.current.state.selectedId).toBeNull();
	});
});
