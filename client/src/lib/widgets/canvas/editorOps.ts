import { normalizeGridTrackCount, validGridTrackCount } from '../../core/gridDimensions';
import { desktopMonitor, editedLibrary, editingDefinitionId } from '../../core/editorMode';
import { definitionReaches, definitionsIn } from '../../core/groupReferences';
// The editor model's pure op helpers — ported VERBATIM from Canvas.svelte (via useEditorModel).
// Each takes the current EditorState and returns a Patch (the new monitor/library/selection);
// none of them touch React, history, or disk — the reducer's commit chokepoint does that. Grouped
// by concern: flow-tree edits, floating + dock, defs + library, tokens + background, widget
// patches + bulk/selection. `floatNode` needs the live solved map at call time; the editor
// supplies it explicitly with each operation.
import { type Rect, type WidgetInstance } from '../../core/layout';
import { configureWidget, createWidget, getMeta, type ReadSensor } from '../../core/widget';
import {
	container,
	group,
	isContainer,
	isGroup,
	isLeaf,
	withUnit,
	leaf,
	NEW_CONTAINER_GAP,
	type AlignH,
	type AlignV,
	type BackgroundSpec,
	type Container,
	type Group,
	type Leaf,
	type LayoutNode,
	type Length,
	type Library,
	type MonitorLayout,
	type Pad,
	type WidgetDef
} from '../../core/layoutTree';
import {
	findNode,
	findParent,
	groupContents,
	insertChild,
	moveNode,
	removeNode,
	replaceNode,
	ungroupNode,
	updateContainer,
	updateNode,
	type Drop
} from '../../core/layoutEdit';
import { isZone, keepInMode } from '../../core/layoutMode';
import { insertInto, unpaired, wrapBeside } from '../../core/pairs';
import { nodeName } from '../../core/nodeName';
import { intrinsicSize } from '../../core/solve';
import { freshIds, getTemplate, instantiateTemplate } from '../../core/templates';
import { firstFreeSpot, usualSpacing, type Size } from '../../core/placement';
import {
	alignRects,
	boundsOf,
	distributeRects,
	type AlignEdge,
	type DistributeAxis,
	type Placed
} from '../../core/align';
import type { EditorState } from './types';

export const rand = (): string => Math.random().toString(36).slice(2, 8);
export const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
export const cfgNum = (c: Record<string, unknown> | undefined, k: string): number =>
	typeof c?.[k] === 'number' ? (c[k] as number) : 0;

// A patch the reducer applies. `commit` (the `op` action flag) = this was a `saveLayout()`
// chokepoint (record undo + bump saveSeq). Selection-only edits leave it false.
export type Patch = Partial<EditorState>;

// --- selection lookup (shared with the editor's derived state) ------------------------------

export function lookup(id: string, m: MonitorLayout): LayoutNode | null {
	return findNode(m.root, id) ?? m.floating.find((l) => l.id === id) ?? null;
}

// The container a palette add lands in: the selected container (incl. root), else the sticky add
// target (the container the last add went into — see EditorState.addTarget), if it still exists.
// Used by addWidget/addContainer/insert.
export function currentContainer(s: EditorState): Container | null {
	if (s.selectedId) {
		const node = lookup(s.selectedId, s.monitor);
		if (node && isContainer(node)) return node;
	}
	if (s.addTarget) {
		const node = findNode(s.monitor.root, s.addTarget);
		if (node && isContainer(node)) return node;
	}
	return null;
}

// --- floating placement (first free spot) ----------------------------------------------------
// A palette click with no container target drops a FLOATING widget; it lands on the first free spot
// of the stage (core/placement) rather than the default (24,24) corner every time. The stage bounds
// and measured rects are supplied by the editor that dispatches the operation.
export type EditorGeometry = { bounds: Rect; solved: ReadonlyMap<string, Rect> };
// Every rect already on the monitor: the live solved map (measured flow + floating — what the user
// sees), plus any floating leaf the map hasn't measured yet (its stored rect / group box).
function occupiedRects(s: EditorState, solved: ReadonlyMap<string, Rect>): Rect[] {
	// The solved map also carries every CONTAINER's box (the root spans the whole stage) — only
	// widget / group boxes count as occupied, or nothing would ever be free.
	const out: Rect[] = [];
	const zones = new Set(s.monitor.floating.filter(isZone).map(({ id }) => id));
	for (const [id, r] of solved) {
		const node = findNode(s.monitor.root, id);
		if ((node && isContainer(node)) || zones.has(id)) continue;
		out.push(r);
	}
	for (const lf of s.monitor.floating) {
		if (solved.has(lf.id) || zones.has(lf.id)) continue;
		if (isGroup(lf.unit)) {
			const g = lf.unit;
			out.push({
				x: cfgNum(g.config, 'x'),
				y: cfgNum(g.config, 'y'),
				w: typeof g.config?.w === 'number' ? g.config.w : g.size.w,
				h: typeof g.config?.h === 'number' ? g.config.h : g.size.h
			});
		} else out.push({ ...(lf.unit as WidgetInstance).rect });
	}
	return out;
}

// The ids of the current selection (the marquee set, else the single primary). Shared by the bulk
// multi-select edits so they act on exactly what's highlighted, in ONE commit (one undo step).
function selectionIds(s: EditorState): string[] {
	return s.selectedIds.length ? s.selectedIds : s.selectedId ? [s.selectedId] : [];
}

// =============================================================================================
// Flow-tree edits: add/split/remove/reorder containers + widgets inside the tree.
// =============================================================================================

export function wrapLeafWith(
	root: Container,
	targetId: string,
	removeId: string,
	node: LayoutNode
): Container {
	const pruned = findNode(root, removeId) ? removeNode(root, removeId) : root;
	return updateNode(pruned, targetId, (n) =>
		container(`cell-${rand()}`, 'col', [n, node], { align: 'stretch', overlap: true })
	);
}

/** Put `made` where a drop landed. It may already be in the tree: then it moves. */
export function placeAt(root: Container, drop: Drop, made: LayoutNode): Container {
	const parent = findParent(root, made.id);
	const stays = !drop.merge && !drop.beside && parent?.id === drop.parentId;
	const node = stays ? made : unpaired(root, made);
	if (drop.merge) return wrapLeafWith(root, drop.merge, node.id, node);
	const without = findNode(root, node.id) ? removeNode(root, node.id) : root;
	if (drop.beside) return wrapBeside(without, drop.beside, node, rand());
	return stays
		? insertChild(without, drop.parentId, node, drop.index)
		: insertInto(without, drop.parentId, node, drop.index);
}

/** `patch`, with what it adds, moves or resizes kept to the mode of the monitor. */
export function inMode(s: EditorState, patch: Patch, { bounds, solved }: EditorGeometry): Patch {
	if (!patch.monitor || s.mode.kind !== 'layout') return patch;
	const library = patch.library ?? s.library;
	const measured = { area: bounds, boxes: solved, library };
	return { ...patch, monitor: keepInMode(s.monitor, patch.monitor, measured) };
}

/** The first free place for a new box, spaced like the widgets already there; or the one closest to `near`. */
function freeSpot(s: EditorState, size: Size, geometry?: EditorGeometry, near?: Rect) {
	const taken = occupiedRects(s, geometry?.solved ?? new Map());
	const bounds = geometry?.bounds ?? { x: 0, y: 0, w: 1920, h: 1080 };
	return firstFreeSpot(taken, size, bounds, { ...usualSpacing(taken, bounds), grid: 1, near });
}

/** What Copy keeps: free widgets with where they were, and parts of the layout. */
export type Copied = { free: { node: Leaf; rect: Rect }[]; flow: LayoutNode[] };

export function copyNodes(s: EditorState, ids: string[]): Copied | null {
	const { root, floating } = s.monitor;
	const free = floatingBoxes(s, ids).map(({ id, rect }) => ({
		node: clone(floating.find((l) => l.id === id)!),
		rect
	}));
	const picked = ids.flatMap((id) => (id === root.id ? [] : (findNode(root, id) ?? [])));
	// What is inside something that is copied too comes along with it.
	const flow = picked.filter(
		(node) => !picked.some((o) => o !== node && isContainer(o) && findNode(o, node.id))
	);
	return free.length || flow.length ? { free, flow: clone(flow) } : null;
}

/** Put copies on this monitor. Free widgets stay together, in the free place closest to where they came
 * from. Parts of the layout go after the selected part, or each after the one it is a copy of. */
export function pasteNodes(
	s: EditorState,
	copied: Copied,
	geometry?: EditorGeometry,
	each = false
): Patch {
	const editing = editingDefinitionId(s.mode);
	const allowed = (node: LayoutNode) =>
		!editing ||
		!definitionsIn(node).some(
			(def) => def === editing || definitionReaches(s.library, def, editing)
		);
	const free = copied.free.filter(({ node }) => allowed(node));
	const box = boundsOf(free.map(({ rect }) => rect));
	const at = box && freeSpot(s, box, geometry, box);
	const made: string[] = [];
	const floating = [...s.monitor.floating];
	if (at)
		for (const { node, rect } of free) {
			const copy = floatingLeafFrom(
				freshIds(node) as Leaf,
				Math.round(rect.x - box.x + at.x),
				Math.round(rect.y - box.y + at.y)
			);
			floating.push(copy);
			made.push(copy.id);
		}
	let { root } = s.monitor;
	const selected = each ? null : findNode(root, s.selectedId ?? '');
	let after = selected && selected.id !== root.id ? selected.id : null;
	for (const node of copied.flow.filter(allowed)) {
		const copy = freshIds(node);
		const next = after ?? node.id;
		const parent = findParent(root, next);
		if (parent) {
			const index = parent.children.findIndex((child) => child.id === next) + 1;
			root = insertChild(root, parent.id, copy, index);
			const { pair } = parent;
			if (pair && next in pair)
				root = updateContainer(root, parent.id, { pair: { ...pair, [copy.id]: pair[next] } });
		} else root = insertChild(root, root.id, copy);
		if (!each) after = copy.id;
		made.push(copy.id);
	}
	if (!made.length) return {};
	return {
		monitor: { ...s.monitor, root, floating },
		selectedId: made[0],
		selectedIds: made,
		justAdded: { id: made[0], pan: !!at }
	};
}

/** A copy keeps every setting and the link to its saved widget. Only the ids are new. */
export function duplicate(s: EditorState, ids: string[], geometry?: EditorGeometry): Patch {
	const copied = copyNodes(s, ids);
	return copied ? pasteNodes(s, copied, geometry, true) : {};
}

/** Move a node to another place in the tree. A share that a pair gave it stays behind. */
function moveTo(root: Container, id: string, parentId: string, index = Infinity): Container {
	const moved = moveNode(root, id, parentId, index);
	return moved === root ? root : placeAt(root, { parentId, index }, findNode(root, id)!);
}

export function reparentNode(
	s: EditorState,
	id: string,
	containerId: string,
	index?: number
): Patch {
	if (id === containerId) return {};
	const node = findNode(s.monitor.root, id);
	if (node && isContainer(node) && findNode(node, containerId)) return {};
	const fl = s.monitor.floating.find((l) => l.id === id);
	if (fl) {
		return {
			monitor: {
				...s.monitor,
				floating: s.monitor.floating.filter((l) => l.id !== id),
				root: insertInto(s.monitor.root, containerId, fl, index)
			},
			selectedId: id
		};
	}
	return {
		monitor: { ...s.monitor, root: moveTo(s.monitor.root, id, containerId, index) },
		selectedId: id
	};
}

// Replace node `id` wholesale with `node` (the Inspector Data tab). Floating leaves swap in the
// floating array; flow nodes swap in the tree. The Inspector coerces the node's id to `id`.
export function replaceNodeOp(s: EditorState, id: string, node: LayoutNode): Patch {
	if (s.monitor.floating.some((l) => l.id === id)) {
		return {
			monitor: {
				...s.monitor,
				floating: s.monitor.floating.map((l) => (l.id === id ? (node as Leaf) : l))
			},
			selectedId: id
		};
	}
	return {
		monitor: { ...s.monitor, root: replaceNode(s.monitor.root, id, node) },
		selectedId: id
	};
}

export function addWidget(s: EditorState, type: string, geometry?: EditorGeometry): Patch {
	const target = currentContainer(s);
	const id = `${type}-${rand()}`;
	const inst = createWidget(type, id);
	if (target) {
		// Into the container — and make it sticky, so the next palette click lands there too even
		// though the new widget (not the container) is now selected.
		return {
			monitor: { ...s.monitor, root: insertChild(s.monitor.root, target.id, leaf(inst)) },
			selectedId: id,
			addTarget: target.id,
			justAdded: { id, pan: true }
		};
	}
	const at = freeSpot(s, inst.rect, geometry);
	const w = leaf({ ...inst, rect: { ...inst.rect, x: at.x, y: at.y } });
	return {
		monitor: { ...s.monitor, floating: [...s.monitor.floating, w] },
		selectedId: id,
		justAdded: { id, pan: true }
	};
}

/** Something the catalog offers: a widget type, a saved widget or a template. */
export type CatalogItem =
	| { type: string }
	| { def: string }
	| { template: string; options?: Record<string, string> };
/** Where a new thing goes: a slot in the layout, or a point on the floating layer. */
export type NewAt = Drop | { x: number; y: number };

// Put something from the catalog exactly where it was dropped. It only flashes: panning the stage would
// pull the canvas out from under the pointer.
export function placeNew(s: EditorState, item: CatalogItem, to: NewAt): Patch {
	const made =
		'type' in item
			? leaf(createWidget(item.type, `${item.type}-${rand()}`))
			: 'def' in item
				? definitionLeaf(s, item.def)
				: templateLeaf(item.template, item.options);
	if (!made) return {};
	const { id } = made;
	const monitor =
		'parentId' in to
			? {
					...s.monitor,
					root: placeAt(s.monitor.root, to, made)
				}
			: {
					...s.monitor,
					floating: [...s.monitor.floating, floatingLeafFrom(made, to.x, to.y)]
				};
	return { monitor, selectedId: id, justAdded: { id, pan: false } };
}

// Build a fresh container of `kind`: an empty row/col, or a 2×2 grid of col cells. Shared by the
// "Add inside" (addContainer) and "Add beside" (addBeside) paths so both produce identical bands.
// New containers carry the default gap so freshly dropped widgets never start fused edge-to-edge
// (every built-in template overrides 0 — nothing actually wants it); the Inspector zeroes it in one
// step for the dense-cluster cases.
function newContainerOfKind(kind: Container['kind'], id: string): Container {
	if (kind === 'grid') {
		const cols = 2;
		const rows = 2;
		const cells = Array.from({ length: cols * rows }, () =>
			container(`cell-${rand()}`, 'col', [], { align: 'stretch', gap: NEW_CONTAINER_GAP })
		);
		return container(id, 'grid', cells, {
			cols,
			rows,
			gap: NEW_CONTAINER_GAP,
			basis: { fr: 1 },
			align: 'stretch'
		});
	}
	return container(id, kind, [], { gap: NEW_CONTAINER_GAP, basis: { fr: 1 }, align: 'stretch' });
}

// Insert a new child container of `kind` into `containerId` (or the selected container / root). Used
// by the Outline's +Row/+Col/+Grid (selected) and the container context menu's Add (right-clicked).
export function addContainer(
	s: EditorState,
	kind: Container['kind'],
	containerId?: string,
	index?: number
): Patch {
	const target = containerId ?? currentContainer(s)?.id ?? s.monitor.root.id;
	// Only a real container can hold children; bail if the id isn't one (e.g. a stale menu target).
	const targetNode = findNode(s.monitor.root, target);
	if (!targetNode || !isContainer(targetNode)) return {};
	const id = `${kind}-${rand()}`;
	let root = s.monitor.root;
	// Cell-targeted (grid): pad the earlier empty cells with spacer containers so the new band lands in
	// the CLICKED cell rather than the first free one. (`index` only ever exceeds the child count for an
	// empty trailing cell — see collectGridPlaceholders.)
	if (index !== undefined && index > targetNode.children.length) {
		for (let i = targetNode.children.length; i < index; i++) {
			root = insertChild(
				root,
				target,
				container(`cell-${rand()}`, 'col', [], { align: 'stretch', gap: NEW_CONTAINER_GAP })
			);
		}
	}
	root = insertChild(root, target, newContainerOfKind(kind, id), index);
	root = updateContainer(root, target, { align: 'stretch' });
	return { monitor: { ...s.monitor, root }, selectedId: id };
}

// Insert a new sibling container of `kind` directly AFTER node `id`, in id's parent — the context
// menu's "Add beside". Mirrors addContainer but targets the parent + an index, so the band lands
// next to the right-clicked one rather than inside it. No-op at the root (it has no siblings) or
// when the id isn't in the tree.
export function addBeside(s: EditorState, id: string, kind: Container['kind']): Patch {
	const parent = findParent(s.monitor.root, id);
	if (!parent) return {};
	const newId = `${kind}-${rand()}`;
	const idx = parent.children.findIndex((ch) => ch.id === id);
	let root = insertChild(s.monitor.root, parent.id, newContainerOfKind(kind, newId), idx + 1);
	root = updateContainer(root, parent.id, { align: 'stretch' });
	return { monitor: { ...s.monitor, root }, selectedId: newId };
}

// Split cells carry basis fr:1 so they SHARE the box evenly — an empty cell with basis 'auto'
// has ~0 intrinsic extent and (no fr) gets no leftover, collapsing to 0 height/width.
const splitCell = (kind: Container['kind']): Container =>
	container(`cell-${rand()}`, kind, [], {
		align: 'stretch',
		gap: NEW_CONTAINER_GAP,
		basis: { fr: 1 }
	});

// The new band CONTAINER a split produces (no existing content to keep): for 'rows' a col of two
// rows, for 'cols' a row of two cols, for 'grid' a fresh 2×2 grid.
function splitBandContainer(dir: 'rows' | 'cols' | 'grid'): Container {
	if (dir === 'grid') return newContainerOfKind('grid', `grid-${rand()}`);
	const parentKind: Container['kind'] = dir === 'rows' ? 'col' : 'row';
	const bandKind: Container['kind'] = dir === 'rows' ? 'row' : 'col';
	return container(`cell-${rand()}`, parentKind, [splitCell(bandKind), splitCell(bandKind)], {
		align: 'stretch',
		gap: NEW_CONTAINER_GAP,
		basis: { fr: 1 }
	});
}

// Split an EMPTY grid placeholder (cell `index` of `grid`): materialise the band container AT that
// cell — padding any earlier empty cells like addContainer — instead of splitting the whole grid
// (which would wrongly wrap the grid a level deeper). Used when the split op carries a cellIndex.
function splitGridCell(
	s: EditorState,
	grid: Container,
	index: number,
	dir: 'rows' | 'cols' | 'grid'
): Patch {
	const band = splitBandContainer(dir);
	let root = s.monitor.root;
	if (index > grid.children.length) {
		for (let i = grid.children.length; i < index; i++) {
			root = insertChild(root, grid.id, splitCell('col'));
		}
	}
	root = insertChild(root, grid.id, band, index);
	root = updateContainer(root, grid.id, { align: 'stretch' });
	return { monitor: { ...s.monitor, root }, selectedId: band.id };
}

export function splitNode(
	s: EditorState,
	id: string,
	dir: 'rows' | 'cols' | 'grid',
	cellIndex?: number
): Patch {
	const node = findNode(s.monitor.root, id);
	if (!node || !isContainer(node)) return {};
	// An empty grid cell (placeholder) carries a cellIndex: split THAT cell, not the whole grid.
	if (cellIndex !== undefined && node.kind === 'grid') {
		return splitGridCell(s, node, cellIndex, dir);
	}
	const cell = splitCell;
	// `keep` wraps the EXISTING content, so it preserves the node's own kind (re-kinding it would
	// re-flow what's already there). The new empty cells take the BAND orientation (see below).
	const keep = node.children.length
		? container(`cell-${rand()}`, node.kind, node.children, {
				align: node.align ?? 'stretch',
				basis: { fr: 1 },
				cols: node.cols,
				rows: node.rows,
				gap: node.gap,
				pad: node.pad,
				justify: node.justify,
				pair: node.pair
			})
		: null;
	let patch: Partial<Container>;
	// The parts went into `keep`, and with them what a pair remembers of their sizes.
	if (dir === 'grid') {
		const cells = Array.from({ length: 4 }, () => cell('col'));
		if (keep) cells[0] = keep;
		patch = { kind: 'grid', cols: 2, rows: 2, children: cells };
	} else {
		// "into rows" → a COL parent (stacks vertically) holding ROW bands; "into cols" → a ROW parent
		// holding COL strips. So each band's own kind IS the thing the user asked to create.
		const parentKind: Container['kind'] = dir === 'rows' ? 'col' : 'row';
		const bandKind: Container['kind'] = dir === 'rows' ? 'row' : 'col';
		patch = {
			kind: parentKind,
			cols: undefined,
			rows: undefined,
			children: keep ? [keep, cell(bandKind)] : [cell(bandKind), cell(bandKind)]
		};
	}
	const patched: Container = {
		...node,
		...patch,
		align: 'stretch',
		basis: node.basis ?? { fr: 1 },
		pair: undefined
	};
	const monitor = { ...s.monitor, root: updateNode(s.monitor.root, id, () => patched) };
	const kids = patched.children;
	return { monitor, selectedId: (keep ? kids[kids.length - 1] : kids[0]).id };
}

export function removeById(s: EditorState, id: string): Patch {
	const monitor = s.monitor.floating.some((l) => l.id === id)
		? { ...s.monitor, floating: s.monitor.floating.filter((l) => l.id !== id) }
		: { ...s.monitor, root: removeNode(s.monitor.root, id) };
	const patch: Patch = { monitor };
	// Match Svelte's net selection result: removing the PRIMARY collapsed the whole marquee (the
	// `$: syncSelectionPrimary(selectedId)` reactive set selectedIds=[] when selectedId went null);
	// removing a non-primary member just filters it out.
	if (s.selectedId === id) {
		patch.selectedId = null;
		patch.selectedIds = [];
	} else if (s.selectedIds.includes(id)) {
		patch.selectedIds = s.selectedIds.filter((x) => x !== id);
	}
	return patch;
}

export function reorder(s: EditorState, id: string, delta: number): Patch {
	const parent = findParent(s.monitor.root, id);
	if (!parent) return {};
	const idx = parent.children.findIndex((c) => c.id === id);
	const ni = idx + delta;
	if (ni < 0 || ni >= parent.children.length) return {};
	return { monitor: { ...s.monitor, root: moveNode(s.monitor.root, id, parent.id, ni) } };
}

export function outdent(s: EditorState, id: string): Patch {
	const parent = findParent(s.monitor.root, id);
	if (!parent || parent.id === s.monitor.root.id) return {};
	// A non-root parent is necessarily a descendant of root and therefore has a grandparent.
	const grand = findParent(s.monitor.root, parent.id)!;
	const pidx = grand.children.findIndex((c) => c.id === parent.id);
	return { monitor: { ...s.monitor, root: moveTo(s.monitor.root, id, grand.id, pidx + 1) } };
}

export function indent(s: EditorState, id: string): Patch {
	const parent = findParent(s.monitor.root, id);
	if (!parent) return {};
	const idx = parent.children.findIndex((c) => c.id === id);
	const prev = parent.children[idx - 1];
	if (!prev || !isContainer(prev)) return {};
	return { monitor: { ...s.monitor, root: moveTo(s.monitor.root, id, prev.id) } };
}

export function patchContainerOp(s: EditorState, id: string, patch: Partial<Container>): Patch {
	const safePatch = { ...patch };
	if (safePatch.cols !== undefined && !validGridTrackCount(safePatch.cols)) delete safePatch.cols;
	if (safePatch.rows !== undefined && !validGridTrackCount(safePatch.rows)) delete safePatch.rows;
	let root = updateContainer(s.monitor.root, id, safePatch);
	// Resizing a GRID (its cols/rows) must DROP the cells that no longer fit — otherwise reducing the
	// grid does nothing, because solve.ts's gridRows() just grows the row count back to hold the
	// orphaned children. Trim from the end (grids fill row-major) down to the new cols×rows.
	if (safePatch.cols !== undefined || safePatch.rows !== undefined) {
		const node = findNode(root, id);
		if (node && isContainer(node) && node.kind === 'grid') {
			const cap = normalizeGridTrackCount(node.cols) * normalizeGridTrackCount(node.rows);
			if (node.children.length > cap) {
				root = updateNode(
					root,
					id,
					(n) => ({ ...n, children: (n as Container).children.slice(0, cap) }) as LayoutNode
				);
			}
		}
	}
	return { monitor: { ...s.monitor, root } };
}

// Set (or clear, when undefined) a flow node's main-axis basis: 'auto'/px = fixed, {fr} = grow.
// Works on any node in the flow tree (a widget leaf or a container); floating leaves ignore basis.
export function setNodeBasis(s: EditorState, id: string, basis: Length | undefined): Patch {
	const root = updateNode(s.monitor.root, id, (n) => {
		const next = { ...n } as LayoutNode & { basis?: Length };
		if (basis === undefined) delete next.basis;
		else next.basis = basis;
		return next;
	});
	return { monitor: { ...s.monitor, root } };
}

// Set per-node main-axis basis in ONE pass (one commit). Used by the splitter drag (two children's
// fr at once) and Distribute-evenly. Unknown ids are skipped by updateNode.
export function setNodeBases(s: EditorState, entries: { id: string; basis: Length }[]): Patch {
	let root = s.monitor.root;
	for (const { id, basis } of entries) {
		root = updateNode(root, id, (n) => ({ ...n, basis }) as LayoutNode);
	}
	return { monitor: { ...s.monitor, root } };
}

// Reset a container to an EVEN distribution. For a row/col: every child basis → {fr:1}. For a GRID:
// clear the per-track colFr/rowFr weights so the flexible columns/rows go back to a uniform split
// (the easy "reset" for dragged grid tracks — also reachable by double-clicking a grid splitter).
export function distributeEvenly(s: EditorState, containerId: string): Patch {
	const node = findNode(s.monitor.root, containerId);
	if (!node || !isContainer(node) || node.children.length === 0) return {};
	if (node.kind === 'grid') {
		const root = updateContainer(s.monitor.root, containerId, {
			colFr: undefined,
			rowFr: undefined
		});
		return { monitor: { ...s.monitor, root } };
	}
	return setNodeBases(
		s,
		node.children.map((c) => ({ id: c.id, basis: { fr: 1 } as Length }))
	);
}

// Set fr weights on specific FLEXIBLE tracks of a grid (the grid-splitter drag/commit + keyboard +
// double-click reset). Reads/creates the colFr/rowFr array (defaulting absent tracks to weight 1),
// writes the given indices, and stores it back. A no-op when `gridId` isn't a grid.
export function setGridTracks(
	s: EditorState,
	gridId: string,
	which: 'col' | 'row',
	entries: { index: number; fr: number }[]
): Patch {
	const node = findNode(s.monitor.root, gridId);
	if (!node || !isContainer(node) || node.kind !== 'grid') return {};
	const key = which === 'col' ? 'colFr' : 'rowFr';
	const cur = node[key];
	const maxIdx = entries.reduce((m, e) => Math.max(m, e.index), -1);
	const hint =
		which === 'col' ? normalizeGridTrackCount(node.cols) : normalizeGridTrackCount(node.rows);
	const count = Math.max(hint, cur?.length ?? 0, maxIdx + 1);
	const next = Array.from({ length: count }, (_, i) => {
		const w = cur?.[i];
		return typeof w === 'number' && w > 0 ? w : 1;
	});
	for (const e of entries) {
		if (e.index >= 0 && e.index < count) next[e.index] = Number(e.fr.toFixed(3));
	}
	return {
		monitor: { ...s.monitor, root: updateContainer(s.monitor.root, gridId, { [key]: next }) }
	};
}

// Set a leaf's placement (halign/valign) within the box the layout gives it. 'fill' (the default)
// clears the field so the leaf spans the box; the others pin it to a screen edge/center. A no-op
// on non-leaf nodes (containers align their children via align/justify instead).
export function setLeafAlign(s: EditorState, id: string, halign: AlignH, valign: AlignV): Patch {
	const root = updateNode(s.monitor.root, id, (n) => {
		if (!isLeaf(n)) return n;
		const next = { ...n } as Leaf & { halign?: AlignH; valign?: AlignV };
		if (halign === 'fill') delete next.halign;
		else next.halign = halign;
		if (valign === 'fill') delete next.valign;
		else next.valign = valign;
		return next;
	});
	return { monitor: { ...s.monitor, root } };
}

// Set a flow leaf's per-side margin (outer space) or padding (inner inset); `value` undefined clears
// the field. Mirrors setLeafAlign — flow only, since floating leaves are absolutely positioned and
// don't participate in the flow where margin/pad apply.
export function setLeafBox(
	s: EditorState,
	id: string,
	field: 'margin' | 'pad',
	value: Pad | undefined
): Patch {
	const root = updateNode(s.monitor.root, id, (n) => {
		if (!isLeaf(n)) return n;
		const next = { ...n } as Leaf & { margin?: Pad; pad?: Pad };
		if (value === undefined) delete next[field];
		else next[field] = value;
		return next;
	});
	return { monitor: { ...s.monitor, root } };
}

// =============================================================================================
// Floating + dock: move leaves between the floating layer and the flow tree.
// =============================================================================================

export function floatingLeafFrom(node: Leaf, x: number, y: number, r?: Rect): Leaf {
	if (!isGroup(node.unit)) {
		const u = node.unit;
		return leaf({ ...u, rect: { x, y, w: r?.w ?? u.rect.w, h: r?.h ?? u.rect.h } });
	}
	const g = node.unit;
	return leaf({ ...g, config: { ...g.config, x, y } });
}

export function dock(s: EditorState, id: string): Patch {
	const lf = s.monitor.floating.find((l) => l.id === id);
	if (!lf) return {};
	return {
		monitor: {
			...s.monitor,
			floating: s.monitor.floating.filter((l) => l.id !== id),
			root: insertChild(s.monitor.root, s.monitor.root.id, lf)
		},
		selectedId: id
	};
}

// --- align / distribute the selected FLOATING widgets (multi-select) ------------------------------
// A floating primitive's box is its unit rect; a floating group's is its config x/y/w/h (falling
// back to the group size). Ids that aren't floating leaves are ignored. One commit (one undo step).
function floatingBoxes(s: EditorState, ids: string[]): Placed[] {
	const want = new Set(ids);
	const out: Placed[] = [];
	for (const lf of s.monitor.floating) {
		if (!want.has(lf.id)) continue;
		if (isGroup(lf.unit)) {
			const g = lf.unit;
			out.push({
				id: lf.id,
				rect: {
					x: cfgNum(g.config, 'x'),
					y: cfgNum(g.config, 'y'),
					w: typeof g.config?.w === 'number' ? g.config.w : g.size.w,
					h: typeof g.config?.h === 'number' ? g.config.h : g.size.h
				}
			});
		} else out.push({ id: lf.id, rect: (lf.unit as WidgetInstance).rect });
	}
	return out;
}

function applyMovedBoxes(s: EditorState, moved: Placed[]): Patch {
	if (!moved.length) return {};
	const at = new Map(moved.map((m) => [m.id, m.rect]));
	return {
		monitor: {
			...s.monitor,
			floating: s.monitor.floating.map((l) => {
				const r = at.get(l.id);
				if (!r) return l;
				if (isGroup(l.unit)) {
					return leaf({ ...l.unit, config: { ...l.unit.config, x: r.x, y: r.y } });
				}
				const u = l.unit as WidgetInstance;
				return leaf({ ...u, rect: { ...u.rect, x: r.x, y: r.y } });
			})
		}
	};
}

export function alignFloating(s: EditorState, ids: string[], edge: AlignEdge): Patch {
	return applyMovedBoxes(s, alignRects(floatingBoxes(s, ids), edge));
}

export function distributeFloating(s: EditorState, ids: string[], axis: DistributeAxis): Patch {
	return applyMovedBoxes(s, distributeRects(floatingBoxes(s, ids), axis));
}

export function floatNode(
	s: EditorState,
	id: string,
	at?: { x: number; y: number },
	solved: ReadonlyMap<string, Rect> = new Map()
): Patch {
	const node = findNode(s.monitor.root, id);
	if (!node || !isLeaf(node)) return {};
	const r = solved.get(id);
	const lf = floatingLeafFrom(node, at?.x ?? r?.x ?? 0, at?.y ?? r?.y ?? 0, r);
	return {
		monitor: {
			...s.monitor,
			root: removeNode(s.monitor.root, id),
			floating: [...s.monitor.floating, lf]
		},
		selectedId: id
	};
}

// =============================================================================================
// Defs + library: make/insert/ungroup grouped widgets, def metadata, templates.
// =============================================================================================

export function makeWidget(s: EditorState, id: string): Patch {
	const node = lookup(id, s.monitor);
	if (!node) return {};
	if (isLeaf(node) && isGroup(node.unit)) {
		const original = node.unit;
		if (original.def && s.library?.defs.some((def) => def.id === original.def)) return {};
		const definition: WidgetDef = {
			id: `def-${rand()}`,
			name: original.name || 'Custom panel',
			size: { ...original.size },
			child: clone(original.child),
			...(original.css ? { css: original.css } : {})
		};
		const replacement: Leaf = {
			...node,
			unit: { ...original, def: definition.id, name: definition.name, css: undefined }
		};
		return {
			library: { version: s.library?.version ?? 1, defs: [...(s.library?.defs ?? []), definition] },
			monitor: {
				...s.monitor,
				root: updateNode(s.monitor.root, id, () => replacement),
				floating: s.monitor.floating.map((item) => (item.id === id ? replacement : item))
			},
			selectedId: id
		};
	}
	const sz = intrinsicSize(node, s.library);
	const size = {
		w: Math.max(40, Math.round(sz.w) || 120),
		h: Math.max(24, Math.round(sz.h) || 80)
	};
	const defId = `def-${rand()}`;
	const name = isContainer(node) ? `widget-${node.kind}` : (node.unit as WidgetInstance).type;
	const def: WidgetDef = { id: defId, name, size, child: clone(node) };
	const library: Library = {
		version: s.library?.version ?? 1,
		defs: [...(s.library?.defs ?? []), def]
	};

	const grpId = `grp-${rand()}`;
	const floatingLeaf = s.monitor.floating.find((l) => l.id === id);
	if (floatingLeaf && isLeaf(floatingLeaf) && !isGroup(floatingLeaf.unit)) {
		const r = (floatingLeaf.unit as WidgetInstance).rect;
		const g = group(grpId, size, clone(node), { def: defId, name, config: { x: r.x, y: r.y } });
		return {
			library,
			monitor: {
				...s.monitor,
				floating: s.monitor.floating.map((l) => (l.id === id ? leaf(g) : l))
			},
			selectedId: grpId
		};
	}
	const g = group(grpId, size, clone(node), { def: defId, name });
	return {
		library,
		monitor: { ...s.monitor, root: updateNode(s.monitor.root, id, () => leaf(g)) },
		selectedId: grpId
	};
}

/** Split a group into its parts, one level at a time. In the layout they take its place; a free group's
 * parts become free, each where it was on screen. All of them end up selected. */
export function ungroupSelected(
	s: EditorState,
	id: string,
	solved: ReadonlyMap<string, Rect> = new Map()
): Patch {
	const at = s.monitor.floating.findIndex((l) => l.id === id);
	if (at < 0)
		return {
			monitor: { ...s.monitor, root: ungroupNode(s.monitor.root, id, s.library) },
			selectedId: null
		};
	const g = s.monitor.floating[at].unit;
	if (!isGroup(g)) return {};
	let node = groupContents(g, s.library);
	if (!node) return {};
	// A column around one thing is no part of its own.
	while (isContainer(node) && node.children.length === 1 && !node.condition)
		node = node.children[0];
	const split = isContainer(node) && !node.condition ? node.children : [node];
	const origin = { x: cfgNum(g.config, 'x'), y: cfgNum(g.config, 'y') };
	const parts = split.map((part) => {
		const box = solved.get(`${id}/${part.id}`);
		const size = box ?? { ...intrinsicSize(part, s.library) };
		const rect = {
			x: Math.round(box?.x ?? origin.x),
			y: Math.round(box?.y ?? origin.y),
			w: Math.round(size.w),
			h: Math.round(size.h)
		};
		const own = freshIds(part);
		if (isContainer(own)) {
			// Only a widget or a group can be free. What placed it in the old group no longer applies.
			const { margin: _margin, basis: _basis, bounds: _bounds, ...child } = own;
			return leaf(
				group(`grp-${rand()}`, { w: rect.w, h: rect.h }, child, {
					name: nodeName(own),
					config: { x: rect.x, y: rect.y }
				})
			);
		}
		const free = floatingLeafFrom(own, rect.x, rect.y, box && rect);
		// Its own size is only recorded where the old group had stretched it.
		return box && isGroup(free.unit) && (free.unit.size.w !== rect.w || free.unit.size.h !== rect.h)
			? leaf({ ...free.unit, config: { ...free.unit.config, w: rect.w, h: rect.h } })
			: free;
	});
	return {
		monitor: {
			...s.monitor,
			floating: s.monitor.floating.flatMap((l, i) => (i === at ? parts : [l]))
		},
		selectedId: parts[0]?.id ?? null,
		selectedIds: parts.map((part) => part.id)
	};
}

// A linked copy of a saved widget. Never of the one being designed, directly or through another: a
// definition must not contain itself.
function definitionLeaf(s: EditorState, defId: string): Leaf | null {
	const def = s.library?.defs.find((d) => d.id === defId);
	if (!def) return null;
	const editing = editingDefinitionId(s.mode);
	if (editing && definitionReaches(s.library, defId, editing)) return null;
	return leaf(group(`grp-${rand()}`, def.size, clone(def.child), { def: defId, name: def.name }));
}

// Fresh-id remapping for template trees now lives in core (templates.freshIds); re-exported here so
// the model keeps one import surface for its op helpers.
export { freshIds };

// A template becomes a SELF-CONTAINED group: its flow tree (fresh ids) lives inline with no library
// `def`, so repeat inserts stay independent and the library isn't cluttered (resolveGroup renders the
// inline child when there's no def; "Save to My widgets" promotes it later).
function templateLeaf(templateId: string, options?: Record<string, string>): Leaf | null {
	const t = getTemplate(templateId);
	if (!t) return null;
	return leaf(
		group(`grp-${rand()}`, t.size, freshIds(instantiateTemplate(t, options)), { name: t.name })
	);
}

// A clicked saved widget or template goes where a clicked widget does: into the container chosen for it,
// else on the first free place.
function insertIntoCurrent(s: EditorState, made: Leaf | null, geometry?: EditorGeometry): Patch {
	if (!made) return {};
	const target = currentContainer(s);
	const added = { selectedId: made.id, justAdded: { id: made.id, pan: true } };
	if (target)
		return {
			monitor: { ...s.monitor, root: insertChild(s.monitor.root, target.id, made) },
			addTarget: target.id,
			...added
		};
	const at = freeSpot(s, (made.unit as Group).size, geometry);
	return {
		monitor: {
			...s.monitor,
			floating: [...s.monitor.floating, floatingLeafFrom(made, at.x, at.y)]
		},
		...added
	};
}

export const insertWidget = (s: EditorState, defId: string, geometry?: EditorGeometry): Patch =>
	insertIntoCurrent(s, definitionLeaf(s, defId), geometry);

export const insertTemplate = (
	s: EditorState,
	templateId: string,
	options?: Record<string, string>,
	geometry?: EditorGeometry
): Patch => insertIntoCurrent(s, templateLeaf(templateId, options), geometry);

// Whether deleting def `defId` would break a placement: an instance on this monitor (the REAL one,
// retained while designing, plus the scoped editing tree), on `otherMonitors` (the saved records of
// the layout's other monitors — not in editor state, the caller reads them), queued to move to
// another monitor, inside an inline group, or nested (transitively) in another library def.
export function defInUse(
	s: EditorState,
	defId: string,
	otherMonitors: readonly MonitorLayout[] = []
): boolean {
	let used = false;
	const visit = (n: LayoutNode): void => {
		if (isContainer(n)) n.children.forEach(visit);
		else if (isGroup(n.unit)) {
			if (n.unit.def === defId) used = true;
			else if (!n.unit.def) visit(n.unit.child);
		}
	};
	const scan = (mon: MonitorLayout): void => {
		visit(mon.root);
		mon.floating.forEach(visit);
	};
	scan(desktopMonitor(s));
	if (s.mode.kind !== 'layout') scan(s.monitor);
	otherMonitors.forEach(scan);
	s.pendingExtras.forEach((extra) => visit(extra.leaf));
	// The open definition's in-progress tree counts as its child (editedLibrary).
	const library = editedLibrary(s);
	return (
		used || !!library?.defs.some((d) => d.id !== defId && definitionReaches(library, d.id, defId))
	);
}

export function renameDef(s: EditorState, defId: string, name: string): Patch {
	if (!s.library) return {};
	return {
		library: {
			...s.library,
			defs: s.library.defs.map((d) => (d.id === defId ? { ...d, name } : d))
		}
	};
}

export function deleteDef(s: EditorState, defId: string): Patch {
	if (!s.library) return {};
	if (editingDefinitionId(s.mode) === defId) {
		console.warn(`def ${defId} is being edited; not deleted`);
		return {};
	}
	if (defInUse(s, defId)) {
		console.warn(`def ${defId} is in use; not deleted`);
		return {};
	}
	return { library: { ...s.library, defs: s.library.defs.filter((d) => d.id !== defId) } };
}

export function addDefParam(s: EditorState, defId: string, key: string, target?: string): Patch {
	if (!s.library || !key) return {};
	return {
		library: {
			...s.library,
			defs: s.library.defs.map((d) =>
				d.id === defId
					? { ...d, params: [...(d.params ?? []), { key, target: target || undefined }] }
					: d
			)
		}
	};
}

export function patchGroup(s: EditorState, id: string, patch: Partial<Group>): Patch {
	const merge = (g: Group): Group => ({ ...g, ...patch });
	if (s.monitor.floating.some((l) => l.id === id)) {
		return {
			monitor: {
				...s.monitor,
				floating: s.monitor.floating.map((l) =>
					l.id === id && isGroup(l.unit) ? { ...l, unit: merge(l.unit) } : l
				)
			}
		};
	}
	return {
		monitor: {
			...s.monitor,
			root: updateNode(s.monitor.root, id, (n) =>
				isLeaf(n) && isGroup(n.unit) ? { ...n, unit: merge(n.unit) } : n
			)
		}
	};
}

export function setDefSize(s: EditorState, defId: string, w: number, h: number): Patch {
	if (!s.library) return {};
	const size = { w: Math.max(8, w), h: Math.max(8, h) };
	return {
		library: {
			...s.library,
			defs: s.library.defs.map((d) => (d.id === defId ? { ...d, size } : d))
		}
	};
}

export function setDefCss(s: EditorState, defId: string, css: string): Patch {
	if (!s.library) return {};
	return {
		library: {
			...s.library,
			defs: s.library.defs.map((d) => (d.id === defId ? { ...d, css: css || undefined } : d))
		}
	};
}

// =============================================================================================
// Tokens + background: global/per-widget theme token overrides + the monitor background layer.
// =============================================================================================

export function setToken(s: EditorState, key: string, value: string): Patch {
	const next = { ...s.tokenOverrides };
	if (value) next[key] = value;
	else delete next[key];
	return { tokenOverrides: next };
}

// Apply a whole map of global token overrides at once (the wallpaper auto-theme). Merges over the
// existing overrides — a key with an empty value clears it. Empty map → {} (no undo entry).
export function setTokens(s: EditorState, tokens: Record<string, string>): Patch {
	const keys = Object.keys(tokens);
	if (keys.length === 0) return {};
	const next = { ...s.tokenOverrides };
	for (const k of keys) {
		if (tokens[k]) next[k] = tokens[k];
		else delete next[k];
	}
	return { tokenOverrides: next };
}

// Drop every global token override in one op (the panel's "Clear overrides" button). Returns an
// empty patch when there's nothing to clear so it doesn't push a no-op entry onto the undo history.
export function clearTokens(s: EditorState): Patch {
	return Object.keys(s.tokenOverrides).length ? { tokenOverrides: {} } : {};
}

// Set (or clear, when spec is undefined) the current monitor's full-screen background layer. Lives on
// the monitor so it persists in widgets.json and rides the same commit/undo path as any layout edit.
export function setBackground(s: EditorState, spec: BackgroundSpec | undefined): Patch {
	if (!spec && !s.monitor.background) return {}; // clearing an already-empty background: no-op
	const monitor = { ...s.monitor };
	if (spec) monitor.background = spec;
	else delete monitor.background;
	return { monitor };
}

// Per-widget token override (the Inspector's "Override theme for this widget"): merge `key`→`value`
// into the selected unit's own `tokens` (delete the key when value is empty; drop the whole object
// when it empties out). Works on a primitive widget OR a group, in the flow tree or the floating
// layer — routed through the existing patchUnit/patchGroup so it rides the same commit/undo path.
export function setWidgetToken(s: EditorState, id: string, key: string, value: string): Patch {
	const node = lookup(id, s.monitor);
	if (!node || !isLeaf(node)) return {};
	const cur = node.unit.tokens ?? {};
	const next: Record<string, string> = { ...cur };
	if (value) next[key] = value;
	else delete next[key];
	const tokens = Object.keys(next).length ? next : undefined;
	return isGroup(node.unit) ? patchGroup(s, id, { tokens }) : patchUnit(s, id, { tokens });
}

// Drop ALL of a widget's/group's per-widget token overrides at once (the Inspector "Clear" button).
export function clearWidgetTokens(s: EditorState, id: string): Patch {
	const node = lookup(id, s.monitor);
	if (!node || !isLeaf(node) || !node.unit.tokens) return {};
	return isGroup(node.unit)
		? patchGroup(s, id, { tokens: undefined })
		: patchUnit(s, id, { tokens: undefined });
}

// =============================================================================================
// Widget patches + bulk/selection edits.
// =============================================================================================

export function patchFloating(s: EditorState, id: string, patch: Partial<WidgetInstance>): Patch {
	return {
		monitor: {
			...s.monitor,
			floating: s.monitor.floating.map((l) =>
				l.id === id && !isGroup(l.unit)
					? { ...l, unit: { ...(l.unit as WidgetInstance), ...patch } }
					: l
			)
		}
	};
}

export function patchUnit(s: EditorState, id: string, patch: Partial<WidgetInstance>): Patch {
	if (s.monitor.floating.some((l) => l.id === id)) return patchFloating(s, id, patch);
	return {
		monitor: {
			...s.monitor,
			root: updateNode(s.monitor.root, id, (n) =>
				isLeaf(n) && !isGroup(n.unit)
					? { ...n, unit: { ...(n.unit as WidgetInstance), ...patch } }
					: n
			)
		}
	};
}

// Set one config key on EVERY given primitive widget (flow + floating), the selected ones unless said
// otherwise. One commit → one undo.
export function bulkPatchConfig(
	s: EditorState,
	key: string,
	value: unknown,
	ids: ReadonlySet<string> = new Set(selectionIds(s)),
	read?: ReadSensor
): Patch {
	if (!ids.size) return {};
	const apply = (u: WidgetInstance): WidgetInstance =>
		configureWidget(u, { ...u.config, [key]: value }, read);
	const floating = s.monitor.floating.map((l) =>
		ids.has(l.id) && !isGroup(l.unit) ? { ...l, unit: apply(l.unit as WidgetInstance) } : l
	);
	let root = s.monitor.root;
	for (const id of ids) {
		const within = findParent(root, id)?.kind;
		root = updateNode(root, id, (n) =>
			isLeaf(n) && !isGroup(n.unit) ? withUnit(n, apply(n.unit as WidgetInstance), within) : n
		);
	}
	return { monitor: { ...s.monitor, root, floating } };
}

// Set the main-axis basis on every selected FLOW leaf (floating leaves ignore basis). One commit.
export function bulkSetBasis(s: EditorState, basis: Length | undefined): Patch {
	const ids = selectionIds(s);
	if (!ids.length) return {};
	let root = s.monitor.root;
	for (const id of ids) {
		root = updateNode(root, id, (n) => {
			const next = { ...n } as LayoutNode & { basis?: Length };
			if (basis === undefined) delete next.basis;
			else next.basis = basis;
			return next;
		});
	}
	return { monitor: { ...s.monitor, root } };
}

export function resetWidget(s: EditorState, id: string): Patch {
	const node = lookup(id, s.monitor);
	if (!node || !isLeaf(node) || isGroup(node.unit)) return {};
	const meta = getMeta((node.unit as WidgetInstance).type);
	return patchUnit(s, id, {
		config: { ...meta?.defaultConfig },
		css: meta?.defaultCss,
		sensor: meta?.defaultSensor
	});
}
