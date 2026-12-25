// Behavior tests for the "place" subset of editorOps: the helpers and tree-edit ops that put
// widgets/containers INTO the flow tree (or floating layer) and re-home existing nodes. Each op is
// pure and returns a Patch (Partial<EditorState>); we apply it via spread and assert the resulting
// tree shape / ids / basis / floating layer — never internals. Covers: lookup, currentContainer,
// wrapLeafWith, placeNew, duplicate, reparentNode, replaceNodeOp, addWidget, addContainer,
// addBeside.
import { describe, expect, it } from 'vitest';
import {
	addBeside,
	addContainer,
	addWidget,
	copyNodes,
	duplicate,
	pasteNodes,
	currentContainer,
	placeNew,
	lookup,
	reparentNode,
	replaceNodeOp,
	wrapLeafWith
} from './editorOps';
import { createWidget } from '../../core/widget';
import {
	container,
	emptyMonitorLayout,
	group,
	isContainer,
	isLeaf,
	leaf,
	NEW_CONTAINER_GAP,
	type Container,
	type Leaf,
	type LayoutNode
} from '../../core/layoutTree';
import type { EditorState } from './types';
import { editorReducer, initialEditorState } from '../../core/editorReducer';

// --- fixtures -------------------------------------------------------------------------------

function minimalState(): EditorState {
	return {
		mode: { kind: 'layout' },
		monitor: emptyMonitorLayout(),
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
		historyReady: false,
		savedBaseline: null,
		pendingExtras: [],
		saveSeq: 0,
		studio: false
	};
}

const gauge = (id: string) => createWidget('gauge', id);

// A small tree:  root(col) > container1(row) > col1(col) > [ leaf w1, leaf w2 ]
function stateWithLayout(): {
	state: EditorState;
	rootId: string;
	containerId: string;
	col1Id: string;
} {
	const state = minimalState();
	const col1 = container('col1', 'col', [leaf(gauge('w1')), leaf(gauge('w2'))], {
		gap: 6,
		basis: { fr: 1 }
	});
	const containerNode = container('container1', 'row', [col1], { gap: 6, align: 'stretch' });
	const root = container('root', 'col', [containerNode], { align: 'stretch', pad: 16 });
	state.monitor.root = root;
	state.selectedId = 'w1';
	return { state, rootId: root.id, containerId: containerNode.id, col1Id: col1.id };
}

// =============================================================================================
// lookup
// =============================================================================================

describe('lookup', () => {
	it('finds a node deep in the flow tree by id', () => {
		const { state } = stateWithLayout();
		const node = lookup('w2', state.monitor);
		expect(node).not.toBeNull();
		expect(node?.id).toBe('w2');
		expect(node && isLeaf(node)).toBe(true);
	});

	it('finds a container (including the root)', () => {
		const { state } = stateWithLayout();
		const col1 = lookup('col1', state.monitor);
		expect(col1?.id).toBe('col1');
		expect(col1 && isContainer(col1)).toBe(true);
		expect(lookup('root', state.monitor)?.id).toBe('root');
	});

	it('finds a leaf in the floating layer when it is not in the tree', () => {
		const state = minimalState();
		state.monitor.floating = [leaf(gauge('float-1'))];
		const node = lookup('float-1', state.monitor);
		expect(node).not.toBeNull();
		expect(node?.id).toBe('float-1');
		expect(node && isLeaf(node)).toBe(true);
	});

	it('returns null for an unknown id', () => {
		const { state } = stateWithLayout();
		expect(lookup('nope', state.monitor)).toBeNull();
	});
});

// =============================================================================================
// currentContainer
// =============================================================================================

describe('currentContainer', () => {
	it('returns the selected node when it is a container', () => {
		const { state } = stateWithLayout();
		state.selectedId = 'col1';
		const cont = currentContainer(state);
		expect(cont).not.toBeNull();
		expect(cont?.id).toBe('col1');
		expect(cont?.kind).toBe('col');
	});

	it('returns null when the selected node is a leaf (widget), not a container', () => {
		const { state } = stateWithLayout();
		state.selectedId = 'w1';
		expect(currentContainer(state)).toBeNull();
	});

	it('returns null when nothing is selected', () => {
		const { state } = stateWithLayout();
		state.selectedId = null;
		expect(currentContainer(state)).toBeNull();
	});

	it('returns null when the selected id no longer exists', () => {
		const { state } = stateWithLayout();
		state.selectedId = 'ghost';
		expect(currentContainer(state)).toBeNull();
	});

	it('falls back to the sticky add target when the selection is a leaf or nothing', () => {
		const { state, col1Id } = stateWithLayout();
		state.addTarget = col1Id;
		state.selectedId = 'w1';
		expect(currentContainer(state)?.id).toBe(col1Id);
		state.selectedId = null;
		expect(currentContainer(state)?.id).toBe(col1Id);
	});

	it('ignores a sticky add target that points at a leaf (not a container)', () => {
		const { state } = stateWithLayout();
		state.selectedId = null;
		state.addTarget = 'w1';
		expect(currentContainer(state)).toBeNull();
	});
});

// =============================================================================================
// wrapLeafWith
// =============================================================================================

describe('wrapLeafWith', () => {
	// The production merge-drop wraps a DISTINCT incoming node into the target's slot: it FIRST prunes
	// `removeId` from wherever it sits, then wraps `targetId` + the incoming node in a fresh cell.
	it('prunes the donor node (removeId) from its old slot', () => {
		const { state, col1Id } = stateWithLayout();
		const incoming = leaf(gauge('incoming'));
		// targetId absent → the updateNode pass is a no-op; only the prune of removeId (w2) is observable.
		const root = wrapLeafWith(state.monitor.root, 'absent-target', 'w2', incoming);

		expect(countOccurrences(root, 'w2')).toBe(0);
		expect((findNode2(root, col1Id) as Container).children.map((c) => c.id)).toEqual(['w1']);
	});

	it('wraps a PRESENT target + the incoming node into a fresh cell, without recursing', () => {
		// Merge-drop shape. Regression: this used to recurse unboundedly (rebuild re-descended into the
		// fresh wrapper, which still held the same-id target) — see the fix in core/layoutEdit.ts.
		const { state, col1Id } = stateWithLayout();
		const incoming = leaf(gauge('incoming'));
		const root = wrapLeafWith(state.monitor.root, 'w1', 'absent-donor', incoming);

		const col1 = findNode2(root, col1Id) as Container;
		expect(col1.children).toHaveLength(2);
		expect(col1.children[1].id).toBe('w2'); // sibling untouched
		const wrapper = col1.children[0] as Container;
		expect(isContainer(wrapper)).toBe(true);
		expect(wrapper.id).toMatch(/^cell-/);
		expect(wrapper.children.map((c) => c.id)).toEqual(['w1', 'incoming']);
		expect(countOccurrences(root, 'w1')).toBe(1); // not re-wrapped (recursion fixed)
	});

	it('leaves the tree shape intact (no new wrapper cell) when the target id is absent', () => {
		const { state } = stateWithLayout();
		const incoming = leaf(gauge('incoming'));
		const root = wrapLeafWith(state.monitor.root, 'absent-target', 'absent-donor', incoming);

		// No prune (donor absent) + no wrap (target absent) ⇒ same shape, no cell-* container appears.
		expect(allContainerIds(root)).toEqual(['root', 'container1', 'col1']);
		expect(countOccurrences(root, 'w1')).toBe(1);
		expect(countOccurrences(root, 'w2')).toBe(1);
	});
});

// =============================================================================================
// reparentNode
// =============================================================================================

describe('reparentNode', () => {
	it('moves a flow leaf into another container', () => {
		const { state, col1Id } = stateWithLayout();
		// Add a second empty container to move into.
		const withTarget = {
			...state,
			monitor: {
				...state.monitor,
				root: container('root', 'col', [
					state.monitor.root.children[0],
					container('bay', 'col', [], { align: 'stretch' })
				])
			}
		};
		const patch = reparentNode(withTarget, 'w2', 'bay');
		const next = { ...withTarget, ...patch };

		expect((lookup(col1Id, next.monitor) as Container).children.map((c) => c.id)).toEqual(['w1']);
		expect((lookup('bay', next.monitor) as Container).children.map((c) => c.id)).toEqual(['w2']);
		expect(patch.selectedId).toBe('w2');
	});

	it('docks a floating leaf into a flow container (removes it from floating)', () => {
		const { state, col1Id } = stateWithLayout();
		state.monitor.floating = [leaf(gauge('fl'))];
		const patch = reparentNode(state, 'fl', col1Id);
		const next = { ...state, ...patch };

		expect(next.monitor.floating).toHaveLength(0);
		expect((lookup(col1Id, next.monitor) as Container).children.map((c) => c.id)).toEqual([
			'w1',
			'w2',
			'fl'
		]);
		expect(patch.selectedId).toBe('fl');
	});

	it('is a no-op when reparenting a node into itself', () => {
		const { state } = stateWithLayout();
		expect(reparentNode(state, 'col1', 'col1')).toEqual({});
	});

	it('is a no-op when the target container is inside the moved subtree (would form a cycle)', () => {
		const { state } = stateWithLayout();
		// container1 contains col1 — moving container1 INTO col1 would be a cycle.
		expect(reparentNode(state, 'container1', 'col1')).toEqual({});
	});
});

// =============================================================================================
// replaceNodeOp
// =============================================================================================

describe('replaceNodeOp', () => {
	it('swaps a flow node wholesale and keeps selection on that id', () => {
		const { state } = stateWithLayout();
		const replacement = leaf(gauge('w1')); // same id, fresh unit (Inspector coerces the id)
		const patch = replaceNodeOp(state, 'w1', replacement);
		const next = { ...state, ...patch };

		const node = lookup('w1', next.monitor) as Leaf;
		expect(node).not.toBeNull();
		expect(node).toBe(replacement);
		expect(patch.selectedId).toBe('w1');
	});

	it('can replace a leaf with a container of the same id', () => {
		const { state } = stateWithLayout();
		const replacement = container('w2', 'row', [], { align: 'stretch' });
		const next = { ...state, ...replaceNodeOp(state, 'w2', replacement) };
		const node = lookup('w2', next.monitor);
		expect(node).not.toBeNull();
		expect(node && isContainer(node)).toBe(true);
		expect((node as Container).kind).toBe('row');
	});

	it('swaps a floating leaf in the floating array, not the tree', () => {
		const state = minimalState();
		state.monitor.floating = [leaf(gauge('fl'))];
		const replacement = leaf(gauge('fl'));
		const patch = replaceNodeOp(state, 'fl', replacement);
		const next = { ...state, ...patch };

		expect(next.monitor.floating).toHaveLength(1);
		expect(next.monitor.floating[0]).toBe(replacement);
		expect(patch.selectedId).toBe('fl');
	});

	it('leaves other floating leaves untouched when swapping one', () => {
		const state = minimalState();
		const bystander = leaf(gauge('other'));
		state.monitor.floating = [leaf(gauge('fl')), bystander];
		const replacement = leaf(gauge('fl'));
		const next = { ...state, ...replaceNodeOp(state, 'fl', replacement) };

		expect(next.monitor.floating[0]).toBe(replacement);
		expect(next.monitor.floating[1]).toBe(bystander); // passed through by reference
	});
});

// =============================================================================================
// addWidget
// =============================================================================================

describe('addWidget', () => {
	it('inserts the widget into the selected container when one is selected', () => {
		const { state, col1Id } = stateWithLayout();
		state.selectedId = col1Id;
		const patch = addWidget(state, 'gauge');
		const next = { ...state, ...patch };

		const col1 = lookup(col1Id, next.monitor) as Container;
		expect(col1.children).toHaveLength(3);
		expect(col1.children[2].id).toBe(patch.selectedId);
		expect(patch.selectedId).toMatch(/^gauge-/);
		// nothing went to the floating layer
		expect(next.monitor.floating).toHaveLength(0);
	});

	it('falls back to the floating layer when no container is selected', () => {
		const s = minimalState();
		s.selectedId = null;
		const patch = addWidget(s, 'gauge');
		const next = { ...s, ...patch };

		expect(next.monitor.floating).toHaveLength(1);
		expect(next.monitor.floating[0].id).toBe(patch.selectedId);
		// the flow tree is untouched
		expect(next.monitor.root.children).toHaveLength(0);
	});

	it('floats the widget when a LEAF is selected (a leaf is not a container)', () => {
		const { state } = stateWithLayout();
		state.selectedId = 'w1';
		const next = { ...state, ...addWidget(state, 'gauge') };
		expect(next.monitor.floating).toHaveLength(1);
	});

	it('makes the container a sticky add target, and a later add with a LEAF selected still lands there', () => {
		const { state, col1Id } = stateWithLayout();
		state.selectedId = col1Id;
		const first = addWidget(state, 'gauge');
		expect(first.addTarget).toBe(col1Id);
		expect(first.justAdded).toEqual({ id: first.selectedId, pan: true });
		// The new widget is what's selected now (a leaf) — the sticky target still wins.
		const s2 = { ...state, ...first };
		const second = addWidget(s2, 'bar');
		expect(second.addTarget).toBe(col1Id);
		const col1 = lookup(col1Id, { ...s2, ...second }.monitor) as Container;
		expect(col1.children.map((c) => c.id)).toEqual([
			'w1',
			'w2',
			first.selectedId,
			second.selectedId
		]);
	});

	it('a selected container beats the sticky target', () => {
		const { state, col1Id, containerId } = stateWithLayout();
		state.selectedId = containerId;
		state.addTarget = col1Id;
		const patch = addWidget(state, 'gauge');
		expect(patch.addTarget).toBe(containerId);
		const row = lookup(containerId, { ...state, ...patch }.monitor) as Container;
		expect(row.children[row.children.length - 1].id).toBe(patch.selectedId);
	});

	it('ignores a sticky target that is no longer a container in the tree (floats instead)', () => {
		const { state } = stateWithLayout();
		state.selectedId = null;
		state.addTarget = 'gone';
		const patch = addWidget(state, 'gauge');
		expect({ ...state, ...patch }.monitor.floating).toHaveLength(1);
		expect(patch.addTarget).toBeUndefined(); // (the reducer drops the stale id itself)
	});

	it('keeps separate editor geometry contexts isolated', () => {
		const s = minimalState();
		const occupied = {
			bounds: { x: 0, y: 0, w: 1920, h: 1080 },
			solved: new Map([['flow', { x: 24, y: 24, w: 400, h: 100 }]])
		};
		const empty = { ...occupied, solved: new Map() };
		const position = (geometry: typeof occupied) =>
			(addWidget(s, 'gauge', geometry).monitor!.floating[0].unit as { rect: { x: number } }).rect.x;
		expect(position(occupied)).toBe(448);
		expect(position(empty)).toBe(24);
		expect(position(occupied)).toBe(448);
	});

	describe('floating placement (first free spot)', () => {
		it('a floating add lands on the first free spot of the stage, not the default corner', () => {
			const s = minimalState();
			const a = { ...s, ...addWidget(s, 'gauge') }; // gauge 110×110 → (24,24)
			const ra = (a.monitor.floating[0].unit as { rect: { x: number; y: number } }).rect;
			expect([ra.x, ra.y]).toEqual([24, 24]);
			const b = { ...a, ...addWidget(a, 'gauge') }; // beside it: 24 + 110 + 24
			const rb = (b.monitor.floating[1].unit as { rect: { x: number; y: number } }).rect;
			expect([rb.x, rb.y]).toEqual([158, 24]);
			expect(b.justAdded).toEqual({ id: b.monitor.floating[1].id, pan: true });
		});

		it('avoids the measured (solved) rects — a docked flow widget counts as occupied too', () => {
			const solved = new Map([['flow-w', { x: 24, y: 24, w: 400, h: 100 }]]);

			const s = minimalState();
			const next = {
				...s,
				...addWidget(s, 'gauge', { solved, bounds: { x: 0, y: 0, w: 1920, h: 1080 } })
			};
			const r = (next.monitor.floating[0].unit as { rect: { x: number; y: number } }).rect;
			expect([r.x, r.y]).toEqual([448, 24]); // 24 + 400 + the default gap
		});

		it('ignores CONTAINER boxes in the solved map (the root spans the whole stage)', () => {
			const { state } = stateWithLayout();
			state.selectedId = null;
			const solved = new Map([
				['root', { x: 0, y: 0, w: 1920, h: 1080 }],
				['container1', { x: 16, y: 16, w: 1888, h: 1048 }],
				['w1', { x: 24, y: 24, w: 300, h: 100 }]
			]);

			const next = {
				...state,
				...addWidget(state, 'gauge', { solved, bounds: { x: 0, y: 0, w: 1920, h: 1080 } })
			};
			const r = (next.monitor.floating[0].unit as { rect: { x: number; y: number } }).rect;
			expect([r.x, r.y]).toEqual([348, 24]); // beside w1, not a cascade
		});

		it('a floating leaf the solved map already measured is not counted twice (measured box wins)', () => {
			const s = minimalState();
			const inst = gauge('measured');
			s.monitor.floating = [leaf({ ...inst, rect: { x: 900, y: 900, w: 110, h: 110 } })];
			// The measured box says it is really at the origin — the stored rect is stale mid-drag.
			const solved = new Map([['measured', { x: 24, y: 24, w: 110, h: 110 }]]);

			const next = {
				...s,
				...addWidget(s, 'gauge', { solved, bounds: { x: 0, y: 0, w: 1920, h: 1080 } })
			};
			const r = (next.monitor.floating[1].unit as { rect: { x: number; y: number } }).rect;
			expect([r.x, r.y]).toEqual([158, 24]); // beside the measured box, not the stale one
		});

		it('an unmeasured floating GROUP occupies its config box (falling back to its size)', () => {
			const s = minimalState();
			const sized = group('g-sized', { w: 300, h: 60 }, leaf(gauge('gw')), {
				config: { x: 24, y: 24, w: 500, h: 80 }
			});
			const bare = group('g-bare', { w: 200, h: 40 }, leaf(gauge('gw2')), {
				config: { x: 24, y: 112 }
			});
			s.monitor.floating = [leaf(sized), leaf(bare)];
			const next = { ...s, ...addWidget(s, 'gauge') };
			const r = (next.monitor.floating[2].unit as { rect: { x: number; y: number } }).rect;
			// Row 1 is taken by the 500-wide config box → beside it; the bare group sits below.
			expect([r.x, r.y]).toEqual([532, 24]); // the 8 px gap those two keep
		});
	});
});

describe('placeNew', () => {
	it('floats where it is dropped, and flashes without moving the view', () => {
		const { state } = stateWithLayout();
		const patch = placeNew(state, { type: 'gauge' }, { x: 144, y: 248 });
		const next = { ...state, ...patch };
		expect(next.monitor.floating.at(-1)).toMatchObject({
			id: patch.selectedId,
			unit: { type: 'gauge', rect: { x: 144, y: 248 } }
		});
		expect(next.monitor.root).toBe(state.monitor.root);
		expect(patch.justAdded).toEqual({ id: patch.selectedId, pan: false });
	});

	it('takes a slot between two others, or shares the cell of one', () => {
		const { state, col1Id } = stateWithLayout();
		const slot = placeNew(state, { type: 'text' }, { parentId: col1Id, index: 1 });
		const col = lookup(col1Id, slot.monitor!) as Container;
		expect(col.children.map((c) => c.id).indexOf(slot.selectedId!)).toBe(1);
		const host = col.children[0].id;
		const shared = placeNew(state, { type: 'text' }, { parentId: col1Id, index: 0, merge: host });
		const cell = (lookup(col1Id, shared.monitor!) as Container).children[0] as Container;
		expect(cell.children.map((c) => c.id)).toEqual([host, shared.selectedId]);
	});

	it('places templates and saved widgets, and nothing for one that is gone', () => {
		const { state } = stateWithLayout();
		const at = { x: 8, y: 16 };
		const template = placeNew(state, { template: 'system' }, at);
		expect(template.monitor!.floating.at(-1)!.unit).toMatchObject({ config: at });
		expect(placeNew(state, { template: 'nope' }, at)).toEqual({});
		expect(placeNew(state, { def: 'nope' }, at)).toEqual({});
	});
});

describe('copy and paste', () => {
	const rects = (state: EditorState) =>
		state.monitor.floating.map(({ unit }) => (unit as { rect: { x: number; y: number } }).rect);
	const twoFree = () => {
		const { state, col1Id } = stateWithLayout();
		const one = { ...state, ...placeNew(state, { type: 'gauge' }, { x: 40, y: 40 }) };
		const two = { ...one, ...placeNew(one, { type: 'gauge' }, { x: 200, y: 40 }) };
		return { state: two, col1Id, ids: two.monitor.floating.map(({ id }) => id) };
	};

	it('keeps copied widgets together, in the closest free place each time', () => {
		const { state, ids } = twoFree();
		const copied = copyNodes(state, ids)!;
		const once = { ...state, ...pasteNodes(state, copied) };
		expect(rects(once).slice(2)).toMatchObject([
			{ x: 40, y: 200 },
			{ x: 200, y: 200 }
		]);
		expect(once.selectedIds).toEqual(once.monitor.floating.slice(2).map(({ id }) => id));
		const twice = { ...once, ...pasteNodes(once, copied) };
		expect(rects(twice).slice(4)).toMatchObject([
			{ x: 40, y: 360 },
			{ x: 200, y: 360 }
		]);
	});

	it('can put them over a zone, which only application windows fill', () => {
		const { state, ids } = twoFree();
		const rect = { x: 0, y: 0, w: 1920, h: 1080 };
		const zone = leaf({ ...createWidget('zone', 'z'), rect });
		const floating = [...state.monitor.floating, zone];
		const zoned = { ...state, monitor: { ...state.monitor, floating } };
		expect(
			rects({ ...zoned, ...pasteNodes(zoned, copyNodes(zoned, ids)!) }).slice(3)
		).toMatchObject([
			{ x: 40, y: 200 },
			{ x: 200, y: 200 }
		]);
	});

	it('puts parts of the layout after the selected one, or in the main column', () => {
		const { state, col1Id } = stateWithLayout();
		const column = lookup(col1Id, state.monitor) as Container;
		const [first] = column.children;
		// What is inside something copied is not copied twice.
		expect(copyNodes(state, [col1Id, first.id])!.flow.map(({ id }) => id)).toEqual([col1Id]);
		const copied = copyNodes(state, [first.id])!;
		const inside = pasteNodes({ ...state, selectedId: first.id }, copied);
		expect((lookup(col1Id, inside.monitor!) as Container).children[1].id).toBe(inside.selectedId);
		const elsewhere = pasteNodes({ ...minimalState(), selectedId: null }, copied);
		expect(elsewhere.monitor!.root.children).toHaveLength(1);
	});

	it('copies nothing from the main column itself, and never a widget into itself', () => {
		const { state } = stateWithLayout();
		expect(copyNodes(state, [state.monitor.root.id, 'nope'])).toBeNull();
		const desktop = state.monitor;
		const linked = leaf(group('g', { w: 9, h: 9 }, leaf(gauge('in')), { def: 'mine' }));
		const mode = { kind: 'definition' as const, defId: 'mine', desktop, baseline: desktop };
		expect(pasteNodes({ ...state, mode }, { free: [], flow: [linked] })).toEqual({});
		const other = leaf(group('g', { w: 9, h: 9 }, leaf(gauge('in')), { def: 'other' }));
		expect(pasteNodes({ ...state, mode }, { free: [], flow: [other] }).selectedIds).toHaveLength(1);
	});
});

describe('duplicate', () => {
	it('puts a copy in the next slot, and a free copy beside it, with the usual gap', () => {
		const { state, col1Id } = stateWithLayout();
		const [first] = (lookup(col1Id, state.monitor) as Container).children;
		const placed = { ...state, ...placeNew(state, { type: 'gauge' }, { x: 40, y: 40 }) };
		const free = placed.selectedId!;
		const patch = duplicate(placed, [first.id, free]);
		expect((lookup(col1Id, patch.monitor!) as Container).children[1].id).toBe(
			patch.selectedIds![1]
		);
		const copy = patch.monitor!.floating.at(-1)!;
		expect(copy).toMatchObject({ unit: { type: 'gauge', rect: { x: 40, y: 174 } } });
		expect(patch.selectedIds![0]).toBe(copy.id);
		expect(new Set([first.id, free, ...patch.selectedIds!]).size).toBe(4);
	});

	it('copies a floating group, and ignores the main container and unknown ids', () => {
		const { state } = stateWithLayout();
		const s = { ...state, ...placeNew(state, { template: 'system' }, { x: 8, y: 16 }) };
		const patch = duplicate(s, [s.selectedId!]);
		expect(patch.monitor!.floating.at(-1)!.unit).toMatchObject({ config: { x: 8, y: 180 } });
		expect(duplicate(s, [s.monitor.root.id, 'nope'])).toEqual({});
	});
});

// =============================================================================================
// addContainer
// =============================================================================================

describe('addContainer', () => {
	it('appends a new col with the default gap + fr basis into the explicit target', () => {
		const { state, rootId } = stateWithLayout();
		const patch = addContainer(state, 'col', rootId);
		const next = { ...state, ...patch };

		const root = next.monitor.root;
		expect(root.children).toHaveLength(2);
		const added = root.children[1] as Container;
		expect(added.id).toBe(patch.selectedId);
		expect(added.kind).toBe('col');
		expect(added.gap).toBe(NEW_CONTAINER_GAP);
		expect(added.basis).toEqual({ fr: 1 });
		// the target gets align:'stretch'
		expect(root.align).toBe('stretch');
	});

	it('builds a 2x2 grid of col cells when kind is grid', () => {
		const { state, rootId } = stateWithLayout();
		const next = { ...state, ...addContainer(state, 'grid', rootId) };
		const grid = next.monitor.root.children[1] as Container;
		expect(grid.kind).toBe('grid');
		expect(grid.cols).toBe(2);
		expect(grid.rows).toBe(2);
		expect(grid.children).toHaveLength(4);
		expect(grid.children.every((c) => isContainer(c) && (c as Container).kind === 'col')).toBe(
			true
		);
	});

	it('targets the selected container when no containerId is given', () => {
		const { state, col1Id } = stateWithLayout();
		state.selectedId = col1Id;
		const next = { ...state, ...addContainer(state, 'row') };
		const col1 = lookup(col1Id, next.monitor) as Container;
		// w1, w2, + the new row
		expect(col1.children).toHaveLength(3);
		expect((col1.children[2] as Container).kind).toBe('row');
	});

	it('is a no-op when the target id is not a container', () => {
		const { state } = stateWithLayout();
		expect(addContainer(state, 'col', 'w1')).toEqual({});
	});

	it('pads earlier empty grid cells so the band lands in the clicked cell (index past child count)', () => {
		const { state } = stateWithLayout();
		// An empty grid with zero children; ask to insert the new col at index 2.
		const withGrid = {
			...state,
			monitor: {
				...state.monitor,
				root: container('root', 'col', [container('g', 'grid', [], { cols: 2, rows: 2 })], {
					align: 'stretch'
				})
			}
		};
		const next = { ...withGrid, ...addContainer(withGrid, 'col', 'g', 2) };
		const grid = lookup('g', next.monitor) as Container;
		// 2 spacer cells padded in (indices 0,1) + the new col at index 2 = 3 children.
		expect(grid.children).toHaveLength(3);
		expect(grid.children[2].id).toBe((next as EditorState).selectedId);
	});
});

// =============================================================================================
// addBeside
// =============================================================================================

describe('addBeside', () => {
	it('inserts a sibling of the given kind directly after the target in its parent', () => {
		const { state, containerId } = stateWithLayout();
		const patch = addBeside(state, 'col1', 'row');
		const next = { ...state, ...patch };

		const parent = lookup(containerId, next.monitor) as Container;
		expect(parent.children.map((c) => c.id)[0]).toBe('col1');
		const inserted = parent.children[1] as Container;
		expect(inserted.id).toBe(patch.selectedId);
		expect(inserted.kind).toBe('row');
		expect(inserted.gap).toBe(NEW_CONTAINER_GAP);
		// the parent is stretched so the new band fills the cross axis
		expect(parent.align).toBe('stretch');
	});

	it('is a no-op at the root (the root has no siblings)', () => {
		const { state } = stateWithLayout();
		expect(addBeside(state, 'root', 'row')).toEqual({});
	});

	it('is a no-op when the target id is not in the tree', () => {
		const { state } = stateWithLayout();
		expect(addBeside(state, 'does-not-exist', 'col')).toEqual({});
	});

	it('builds a 2x2 grid when kind is grid', () => {
		const { state } = stateWithLayout();
		const next = { ...state, ...addBeside(state, 'col1', 'grid') };
		const parent = lookup('container1', next.monitor) as Container;
		const grid = parent.children[1] as Container;
		expect(grid.kind).toBe('grid');
		expect(grid.cols).toBe(2);
		expect(grid.children).toHaveLength(4);
	});
});

// --- tiny tree helpers (test-local; assert on shape, not editorOps internals) ----------------

function findNode2(root: Container, id: string): LayoutNode | null {
	if (root.id === id) return root;
	for (const c of root.children) {
		if (isContainer(c)) {
			const hit = findNode2(c, id);
			if (hit) return hit;
		} else if (c.id === id) return c;
	}
	return null;
}

function allContainerIds(root: Container): string[] {
	const out = [root.id];
	for (const c of root.children) if (isContainer(c)) out.push(...allContainerIds(c));
	return out;
}

function countOccurrences(root: Container, id: string): number {
	let n = root.id === id ? 1 : 0;
	for (const c of root.children) {
		if (isContainer(c)) n += countOccurrences(c, id);
		else if (c.id === id) n += 1;
	}
	return n;
}

describe('palette adds while designing a definition', () => {
	it.each([
		['addWidget', (s: EditorState) => addWidget(s, 'text')],
		['placeNew', (s: EditorState) => placeNew(s, { type: 'text' }, { x: 40, y: 40 })]
	])('%s with nothing selected lands in the definition child', (_name, run) => {
		let s = initialEditorState(true, emptyMonitorLayout());
		s = editorReducer(s, { type: 'newWidget', id: 'def-p', name: 'widget' });
		s = editorReducer(s, { type: 'op', run, commit: true });
		const added = s.selectedId!;
		s = editorReducer(s, { type: 'endDefEdit' });
		const def = s.library!.defs.find((d) => d.id === 'def-p')!;
		expect(isContainer(def.child) && def.child.children.map((c) => c.id)).toEqual([added]);
		expect(s.monitor.floating).toEqual([]);
	});
});
