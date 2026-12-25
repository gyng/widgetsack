// A group of the desktop, opened to edit its parts.
import { describe, expect, it } from 'vitest';
import {
	definitionBaseline,
	desktopMonitor,
	monitorChanged,
	openBaseline,
	openPanel,
	styledMonitor
} from './editorMode';
import { editorReducer, initialEditorState, type Action } from './editorReducer';
import type { EditorState } from './editorState';
import { removeNode, stepNode, updateContainer } from './layoutEdit';
import {
	container,
	group,
	isGroup,
	isLeaf,
	leaf,
	NEW_CONTAINER_GAP,
	type Leaf,
	type LayoutNode,
	type MonitorLayout
} from './layoutTree';
import { createWidget } from './widget';

const text = (id: string) => leaf(createWidget('text', id));
const panel = (id: string, child: LayoutNode) =>
	leaf(group(id, { w: 200, h: 80 }, child, { name: id }));
const rect = { x: 10, y: 20, w: 200, h: 80 };
const start = (): EditorState => {
	const monitor: MonitorLayout = {
		root: container('root', 'col', [
			text('T'),
			panel('docked', container('d', 'row', [text('D')]))
		]),
		floating: [panel('two', container('c', 'col', [text('A'), text('B')])), panel('one', text('O'))]
	};
	return run(initialEditorState(true, monitor), { type: 'resetHistory' }, { type: 'setBaseline' });
};
const run = (state: EditorState, ...actions: Action[]) => actions.reduce(editorReducer, state);
const open = (state: EditorState, id: string, part?: string) =>
	run(state, { type: 'openPanel', id, rect, part });
const edit = (change: (m: MonitorLayout) => MonitorLayout): Action => ({
	type: 'op',
	run: (s) => ({ monitor: change(s.monitor) }),
	commit: true
});
const swap = edit((m) => ({ ...m, root: stepNode(m.root, 'A', 0, 1) }));
const done: Action = { type: 'endDefEdit' };
const childOf = (node: LayoutNode | undefined) => {
	const { unit } = node as Leaf;
	return isGroup(unit) ? unit.child : null;
};
const partsOf = (node: LayoutNode | null) =>
	node && (isLeaf(node) ? node.id : node.children.map((c) => c.id).join(''));

describe('an open group', () => {
	it('shows only its parts, with the one that was pointed at selected', () => {
		const state = open(start(), 'two', 'B');
		expect(openPanel(state.mode)).toMatchObject({ id: 'two', name: 'two', rect });
		expect(partsOf(state.monitor.root)).toBe('AB');
		expect(state).toMatchObject({ selectedId: 'B', selectedIds: ['B'], undoStack: [] });
		expect(open(start(), 'two', 'gone').selectedId).toBeNull();
	});

	it('opens only a group, and not another while one is open', () => {
		const state = start();
		expect(open(state, 'T')).toBe(state);
		expect(open(state, 'root')).toBe(state);
		expect(open(state, 'gone')).toBe(state);
		const inside = open(state, 'two');
		expect(open(inside, 'one')).toBe(inside);
	});

	it('puts its edits back into that group, as one step to undo', () => {
		const before = run(
			start(),
			edit((m) => ({ ...m, floating: [...m.floating] }))
		);
		const edited = run(open(before, 'two'), swap, swap, swap);
		expect(edited.undoStack).toHaveLength(3);
		expect(partsOf(childOf(desktopMonitor(edited).floating[0]))).toBe('BA');
		const closed = run(edited, done);
		expect(closed).toMatchObject({ mode: { kind: 'layout' }, selectedId: 'two' });
		expect(closed.monitor.floating[1]).toBe(before.monitor.floating[1]);
		expect(closed.monitor.root).toBe(before.monitor.root);
		expect(closed.undoStack).toHaveLength(2);
		expect(run(closed, { type: 'undo' }).monitor).toBe(before.monitor);
	});

	it('changes nothing when nothing was edited, and keeps what can be redone', () => {
		const before = run(
			start(),
			edit((m) => ({ ...m })),
			{ type: 'undo' }
		);
		const closed = run(open(before, 'two'), done);
		expect(closed.monitor).toBe(before.monitor);
		expect(closed.redoStack).toHaveLength(1);
	});

	it('edits a docked group, and one with a single part', () => {
		const add = edit((m) => ({
			...m,
			root: { ...m.root, children: [...m.root.children, text('N')] }
		}));
		const docked = run(open(start(), 'docked'), add, done);
		expect(partsOf(childOf(docked.monitor.root.children[1]))).toBe('DN');
		expect(partsOf(childOf(run(open(start(), 'one'), add, done).monitor.floating[1]))).toBe('ON');
		const same = edit((m) => ({ ...m, root: { ...m.root } }));
		expect(partsOf(childOf(run(open(start(), 'one'), same, done).monitor.floating[1]))).toBe('O');
	});

	it('is unsaved once it or the desktop behind it is, until a save', () => {
		const state = start();
		const saved = state.savedBaseline!.monitor;
		expect(monitorChanged(state, saved)).toBe(false);
		const opened = open(state, 'two');
		expect(monitorChanged(opened, saved)).toBe(false);
		expect(openBaseline(opened.mode)).toBe(opened.monitor);
		expect(openBaseline(state.mode)).toBeNull();
		expect(definitionBaseline(opened.mode)).toBeNull();
		const edited = run(opened, swap);
		expect(monitorChanged(edited, saved)).toBe(true);
		const after = run(edited, { type: 'setBaseline' });
		expect(monitorChanged(after, after.savedBaseline!.monitor)).toBe(false);
		expect(partsOf(childOf(after.savedBaseline!.monitor.floating[0]))).toBe('BA');
		const closed = run(after, done);
		expect(closed.monitor).toBe(after.savedBaseline!.monitor);
		const moved = run(
			state,
			edit((m) => ({ ...m }))
		);
		expect(monitorChanged(open(moved, 'two'), saved)).toBe(true);
		const definition = { id: 'd', name: 'd', size: rect, child: text('x') };
		const looking = run(state, { type: 'previewTemplate', definition });
		expect(monitorChanged(looking, saved)).toBe(false);
	});

	it('counts as saved after the two steps of a real save, with or without a queued move', () => {
		const queue = edit((m) => ({ ...m }));
		const extra = { key: 'other', area: { x: 0, y: 0, w: 1920, h: 1080 }, leaf: text('X') };
		for (const before of [
			start(),
			run(start(), { type: 'op', run: () => ({ pendingExtras: [extra] }), commit: true }, queue)
		]) {
			const edited = run(open(before, 'two'), swap);
			const saved = run(
				edited,
				{ type: 'extrasFlushed' },
				{ type: 'setBaseline', snapshot: edited }
			);
			expect(monitorChanged(saved, saved.savedBaseline!.monitor)).toBe(false);
			const closed = run(saved, done);
			expect(closed.monitor).toBe(saved.savedBaseline!.monitor);
			const steps = [...closed.undoStack, ...closed.redoStack, closed];
			expect(steps.flatMap((s) => s.pendingExtras)).toEqual([]);
		}
	});

	it('counts as saved when it is closed while the save runs', () => {
		const edited = run(open(start(), 'two'), swap);
		const closed = run(edited, done, { type: 'setBaseline', snapshot: edited });
		expect(monitorChanged(closed, closed.savedBaseline!.monitor)).toBe(false);
		const later = run(
			edited,
			done,
			edit((m) => ({ ...m, floating: [] })),
			{
				type: 'setBaseline',
				snapshot: edited
			}
		);
		expect(monitorChanged(later, later.savedBaseline!.monitor)).toBe(true);
	});

	it('keeps what was set on the wrapper of a single part', () => {
		const pad = edit((m) => ({ ...m, root: updateContainer(m.root, m.root.id, { pad: 12 }) }));
		const closed = run(open(start(), 'one'), pad, done);
		expect(childOf(closed.monitor.floating[1])).toMatchObject({ kind: 'col', pad: 12 });
		// And one of its own, down to its last part.
		const drop = edit((m) => ({ ...m, root: removeNode(m.root, 'O') }));
		const add = edit((m) => ({
			...m,
			root: { ...m.root, children: [...m.root.children, text('N')] }
		}));
		const again = run(open(closed, 'one'), add, drop, done);
		expect(childOf(again.monitor.floating[1])).toMatchObject({ pad: 12, children: [{ id: 'N' }] });
	});

	it('is closed first when a linked widget inside it is edited', () => {
		const def = { id: 'def', name: 'def', size: rect, child: text('x') };
		const state = { ...start(), library: { defs: [def] } } as unknown as EditorState;
		const edited = run(open(state, 'two'), swap, { type: 'enterDefEdit', defId: 'def' });
		expect(edited.mode).toMatchObject({ kind: 'definition', defId: 'def' });
		expect(partsOf(childOf(desktopMonitor(edited).floating[0]))).toBe('BA');
	});

	it('still has its own colors and CSS', () => {
		const state = start();
		expect(styledMonitor(state.mode, state.monitor)).toBe(state.monitor);
		for (const id of ['two', 'docked']) {
			const { mode, monitor } = open(state, id);
			expect(styledMonitor(mode, monitor).floating.map((l) => l.id)).toEqual([id]);
		}
		const { mode, monitor } = open(state, 'two');
		const gone = { ...mode, id: 'gone' } as typeof mode;
		expect(styledMonitor(gone, monitor)).toBe(monitor);
	});

	it('never queues a move to another monitor again after a save', () => {
		const extra = { key: 'other', area: { x: 0, y: 0, w: 1920, h: 1080 }, leaf: text('X') };
		const queue: Action = {
			type: 'op',
			run: () => ({ pendingExtras: [extra] }),
			commit: true
		};
		const queued = run(start(), queue, queue);
		const flushed = run(open(queued, 'two'), { type: 'extrasFlushed' }, swap, done);
		const all = [...flushed.undoStack, ...flushed.redoStack, flushed];
		expect(all.flatMap((s) => s.pendingExtras)).toEqual([]);
		const early = { ...open(start(), 'two') };
		const { mode } = early;
		if (mode.kind !== 'panel') throw new Error('closed');
		const fresh = { ...early, mode: { ...mode, history: { ...mode.history, lastSnap: null } } };
		expect(run(fresh, { type: 'extrasFlushed' }).pendingExtras).toEqual([]);
	});
});

it('takes away the row a drop made, once one widget is left in it', () => {
	const pair = container('pair-1', 'row', [text('A'), text('B')], {
		align: 'stretch',
		gap: NEW_CONTAINER_GAP,
		pair: { A: null, B: null }
	});
	const monitor = { root: container('root', 'col', [pair]), floating: [] };
	const state = run(initialEditorState(true, monitor), { type: 'resetHistory' });
	const removed = run(
		state,
		edit((m) => ({ ...m, root: removeNode(m.root, 'B') }))
	);
	expect(partsOf(removed.monitor.root)).toBe('A');
	// Nothing that is gone stays selected.
	const selected = run(state, { type: 'setSelectedIds', ids: ['pair-1'], primary: 'pair-1' });
	const left = run(
		selected,
		edit((m) => ({ ...m, root: removeNode(m.root, 'B') }))
	);
	expect(left).toMatchObject({ selectedId: null, selectedIds: [] });
	expect(run(removed, { type: 'undo' }).monitor).toBe(monitor);
});
