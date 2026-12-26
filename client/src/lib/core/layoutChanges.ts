// What was changed since the last save, for someone to read before they save or revert.
import { desktopMonitor, editedLibrary, type EditorMode } from './editorMode';
import { t } from './i18n';
import type { Baseline } from './layoutPersistence';
import {
	isContainer,
	isGroup,
	type LayoutNode,
	type Library,
	type MonitorLayout
} from './layoutTree';
import { changedMonitors, sameContent, type Monitors } from './monitors';
import { nodeName } from './nodeName';

export type Change = {
	/** The monitor it is on. Absent for what all of them share. */
	monitor?: string;
	/** A widget's own name, or what else was changed. */
	name: string;
	what: 'Added' | 'Removed' | 'Moved' | 'Resized' | 'Changed';
};

type Placed = { node: LayoutNode; parent: string };

/** Every widget and container but the outermost, by id. What is inside a group belongs to it. */
function placed({ root, floating }: MonitorLayout): Map<string, Placed> {
	const all = new Map<string, Placed>();
	const add = (node: LayoutNode, parent: string): void => {
		all.set(node.id, { node, parent });
		if (isContainer(node)) for (const child of node.children) add(child, node.id);
	};
	for (const child of root.children) add(child, 'root');
	for (const leaf of floating) add(leaf, 'floating');
	return all;
}

/** The order of what is in both, so that adding one widget does not move the ones after it. */
function order(of: Map<string, Placed>, both: Map<string, Placed>): Map<string, number> {
	const counts = new Map<string, number>();
	const at = new Map<string, number>();
	for (const [id, { parent }] of of) {
		if (both.get(id)?.parent !== parent) continue;
		const index = counts.get(parent) ?? 0;
		at.set(id, index);
		counts.set(parent, index + 1);
	}
	return at;
}

/** A node apart from where it is and how large. */
function parts(node: LayoutNode): { rest: unknown; at: unknown; size: unknown } {
	if (isContainer(node)) return { rest: { ...node, children: [] }, at: 0, size: 0 };
	const { unit } = node;
	if (isGroup(unit)) {
		const { x, y, ...config } = unit.config ?? {};
		return { rest: { ...node, unit: { ...unit, config, size: 0 } }, at: { x, y }, size: unit.size };
	}
	const { x, y, w, h } = unit.rect;
	return { rest: { ...node, unit: { ...unit, rect: 0 } }, at: { x, y }, size: { w, h } };
}

function widgetChanges(was: MonitorLayout, now: MonitorLayout): Change[] {
	const [before, after] = [placed(was), placed(now)];
	const [orderBefore, orderAfter] = [order(before, after), order(after, before)];
	const out: Change[] = [];
	for (const [id, { node, parent }] of after) {
		const old = before.get(id);
		const name = nodeName(node);
		if (!old) {
			out.push({ name, what: 'Added' });
			continue;
		}
		const [a, b] = [parts(old.node), parts(node)];
		const moved =
			old.parent !== parent ||
			orderBefore.get(id) !== orderAfter.get(id) ||
			!sameContent(a.at, b.at);
		if (!sameContent(a.rest, b.rest)) out.push({ name, what: 'Changed' });
		else if (!sameContent(a.size, b.size)) out.push({ name, what: 'Resized' });
		else if (moved) out.push({ name, what: 'Moved' });
	}
	for (const [id, { node }] of before)
		if (!after.has(id)) out.push({ name: nodeName(node), what: 'Removed' });
	return out;
}

/** `themed`: it shows another theme than it did. */
function monitorChanges(was: MonitorLayout, now: MonitorLayout, themed = false): Change[] {
	const changed = (name: string, same: boolean): Change[] =>
		same ? [] : [{ name, what: 'Changed' }];
	const arrangement = ({ root, mode, grid }: MonitorLayout) => [
		{ ...root, children: [] },
		mode,
		grid
	];
	return [
		...widgetChanges(was, now),
		...changed(t('Arrangement'), sameContent(arrangement(was), arrangement(now))),
		...changed(t('Background'), sameContent(was.background, now.background)),
		...changed(t('Theme'), was.theme === now.theme && !themed)
	];
}

/** Whether both hold the same widgets of your own. No library is an empty one. */
export const sameLibrary = (a: Library | undefined, b: Library | undefined): boolean =>
	sameContent(a?.defs ?? [], b?.defs ?? []);

function libraryChanges(was: Library | undefined, now: Library | undefined): Change[] {
	const [before, after] = [was?.defs ?? [], now?.defs ?? []];
	const out: Change[] = [];
	for (const def of after) {
		const old = before.find(({ id }) => id === def.id);
		if (!old) out.push({ name: def.name, what: 'Added' });
		else if (!sameContent(old, def)) out.push({ name: def.name, what: 'Changed' });
	}
	for (const def of before)
		if (!after.some(({ id }) => id === def.id)) out.push({ name: def.name, what: 'Removed' });
	return out;
}

type Draft = {
	mode: EditorMode;
	monitor: MonitorLayout;
	others?: Monitors;
	library: Library | undefined;
	selectedTheme: string;
	themeLock: boolean;
	tokenOverrides: Record<string, string>;
};

/** Everything that Save would keep and Revert would undo. `open` is the key of the monitor being edited. */
export function layoutChanges(now: Draft, saved: Baseline, open: string): Change[] {
	// With a theme for each monitor, the picked one is that of the open monitor.
	const each = !now.themeLock && !saved.themeLock;
	const picked = now.selectedTheme !== saved.theme;
	const out = monitorChanges(saved.monitor, desktopMonitor(now), each && picked).map((c) => ({
		...c,
		monitor: open
	}));
	for (const key of changedMonitors(now.others, saved.others)) {
		const none: MonitorLayout = { root: saved.monitor.root, floating: [] };
		const [was, is] = [saved.others?.[key], now.others?.[key]];
		const bare = { ...none, root: { ...(is ?? was)!.root, children: [] } };
		out.push(...monitorChanges(was ?? bare, is ?? bare).map((c) => ({ ...c, monitor: key })));
	}
	const shared: Change[] = libraryChanges(saved.library, editedLibrary(now));
	if ((picked && !each) || now.themeLock !== saved.themeLock)
		shared.push({ name: t('Theme'), what: 'Changed' });
	if (!sameContent(now.tokenOverrides, saved.tokens))
		shared.push({ name: t('Theme adjustments'), what: 'Changed' });
	return [...out, ...shared];
}
