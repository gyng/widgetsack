import type { EditorState } from './editorState';
import type { Rect } from './layout';
import { findNode, updateNode } from './layoutEdit';
import {
	container,
	isContainer,
	isGroup,
	isLeaf,
	type Container,
	type LayoutNode,
	type Leaf,
	type Library,
	type MonitorLayout,
	type WidgetDef
} from './layoutTree';
import { sameContent } from './monitors';
import { clampTreeSpacing } from './spacingGuard';

/** The canvas is the active editing surface. Non-layout modes retain the desktop separately. */
export type EditorMode =
	| { kind: 'layout' }
	| { kind: 'definition'; defId: string; desktop: MonitorLayout; baseline: MonitorLayout }
	| PanelMode
	| { kind: 'preview'; definition: WidgetDef; desktop: MonitorLayout };

/** One group of the desktop is open, to edit its parts. Edits go back into that group only. */
export type PanelMode = {
	kind: 'panel';
	id: string;
	name: string;
	/** Where it is on the desktop. */
	rect: Rect;
	desktop: MonitorLayout;
	baseline: MonitorLayout;
	/** The desktop's undo steps, back once the group is closed. */
	history: Pick<EditorState, 'undoStack' | 'redoStack' | 'lastSnap'>;
};

/** The id of the wrapper that a group with a single part gets while it is open. */
export const panelRootId = (id: string) => `${id}__root`;

/** The wrapper of a single part, as it was made. */
export const wrapPart = (id: string, part: LayoutNode): Container =>
	container(id, 'col', [part], { align: 'stretch' });
const isWrapper = (root: Container) =>
	root.children.length === 1 &&
	JSON.stringify(root) === JSON.stringify(wrapPart(root.id, root.children[0]));

/** For the stylesheet: an open group's own colors and CSS still apply to its parts. */
export function styledMonitor(mode: EditorMode, monitor: MonitorLayout): MonitorLayout {
	if (mode.kind !== 'panel') return monitor;
	const { id, desktop } = mode;
	const node = desktop.floating.find((l) => l.id === id) ?? findNode(desktop.root, id);
	if (!node || !isLeaf(node) || !isGroup(node.unit)) return monitor;
	const shell = { ...node, unit: { ...node.unit, child: container(`${id}__parts`, 'col', []) } };
	return { ...monitor, floating: [...monitor.floating, shell] };
}

export function openPanel(mode: EditorMode): PanelMode | null {
	return mode.kind === 'panel' ? mode : null;
}

/** The desktop with what is on the canvas put back into its open group. */
function closedPanel(mode: PanelMode, { root }: MonitorLayout): MonitorLayout {
	const { desktop, id, baseline } = mode;
	if (root === baseline.root) return desktop;
	const refill = (l: Leaf): Leaf => {
		if (l.id !== id || !isGroup(l.unit)) return l;
		// A single part goes back without the wrapper it was given, unless that was changed.
		const child = !isContainer(l.unit.child) && isWrapper(root) ? root.children[0] : root;
		return { ...l, unit: { ...l.unit, child } };
	};
	return {
		...desktop,
		floating: desktop.floating.map(refill),
		root: findNode(desktop.root, id)
			? updateNode(desktop.root, id, (n) => refill(n as Leaf))
			: desktop.root
	};
}

/** What is on the canvas, or the desktop behind it, is not what was saved. */
export function monitorChanged(
	{ mode, monitor }: { mode: EditorMode; monitor: MonitorLayout },
	saved: MonitorLayout
): boolean {
	if (mode.kind === 'layout') return !sameContent(monitor, saved);
	return (
		(mode.kind !== 'preview' && !sameContent(monitor, mode.baseline)) ||
		!sameContent(mode.desktop, saved)
	);
}

export function editingDefinitionId(mode: EditorMode): string | null {
	return mode.kind === 'layout' || mode.kind === 'panel'
		? null
		: mode.kind === 'definition'
			? mode.defId
			: mode.definition.id;
}
export function previewDefinition(mode: EditorMode): WidgetDef | null {
	return mode.kind === 'preview' ? mode.definition : null;
}
/** What was on the canvas when it was opened or last saved, unless it is the desktop itself. */
export function openBaseline(mode: EditorMode): MonitorLayout | null {
	return mode.kind === 'definition' || mode.kind === 'panel' ? mode.baseline : null;
}
export function definitionBaseline(mode: EditorMode): MonitorLayout | null {
	return mode.kind === 'definition' ? mode.baseline : null;
}
export function desktopMonitor(state: { mode: EditorMode; monitor: MonitorLayout }): MonitorLayout {
	if (state.mode.kind === 'layout') return state.monitor;
	return state.mode.kind === 'panel' ? closedPanel(state.mode, state.monitor) : state.mode.desktop;
}

/** The monitor for designing or previewing `def`: a copy of its child as the root, with any pad or gap
 * that is too big for its canvas put right. */
export function scopedMonitorFromDef({
	id,
	child,
	size
}: Pick<WidgetDef, 'id' | 'child' | 'size'>): MonitorLayout {
	const copy = structuredClone(child);
	const root = isContainer(copy) ? copy : wrapPart(panelRootId(id), copy);
	return { root: clampTreeSpacing(root, size) as Container, floating: [] };
}

/** Fold only an editable definition into the library, preserving references when already current. */
export function editedLibrary(state: {
	mode: EditorMode;
	monitor: MonitorLayout;
	library: Library | undefined;
}): Library | undefined {
	const { mode, monitor, library } = state;
	if (mode.kind !== 'definition' || !library) return library;
	const def = library.defs.find((d) => d.id === mode.defId);
	// Opened and left as it was: it keeps what it had, without the container it is shown in.
	if (!def || sameContent(monitor.root, scopedMonitorFromDef(def).root)) return library;
	return {
		...library,
		defs: library.defs.map((d) => (d === def ? { ...d, child: monitor.root } : d))
	};
}
