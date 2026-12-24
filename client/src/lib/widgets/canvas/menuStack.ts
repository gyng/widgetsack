// What is under a right-click. Picking an entry points the menu at it, so a covered widget, or any of the
// containers around one, can be acted on too.
import { isContainer, isGroup, type LayoutNode, type MonitorLayout } from '../../core/layoutTree';
import { contains } from '../../core/layoutEdit';
import { nodeName } from '../../core/nodeName';
import type { ContainerBox, Renderable } from '../../core/solve';
import { lookup } from './editorOps';

export type NamedNode = { id: string; label: string };

/** Overlapping widgets, front to back, then the containers and grid cells around them, smallest first. */
export function menuStack(
	point: { x: number; y: number },
	monitor: MonitorLayout,
	renderables: readonly Renderable[],
	containers: readonly ContainerBox[]
): NamedNode[] {
	const widgets = new Map<string, NamedNode>();
	for (const r of [...renderables].reverse()) {
		if (!contains(r.rect, point) || widgets.has(r.selectId)) continue;
		const node = lookup(r.selectId, monitor);
		widgets.set(r.selectId, { id: r.selectId, label: node ? nodeName(node) : r.instance.type });
	}
	const around = containers
		.filter((c) => c.id !== monitor.root.id && contains(c.rect, point))
		.sort((a, b) => a.rect.w * a.rect.h - b.rect.w * b.rect.h)
		.map((c) => ({ id: c.id, label: c.name }));
	return [...widgets.values(), ...around];
}

/** What a list of selected nodes calls each of them. */
export function kindLabel(node: LayoutNode): string {
	if (isContainer(node)) return node.kind;
	return isGroup(node.unit) ? `group ${node.unit.name ?? ''}`.trim() : node.unit.type;
}

/** Tell look-alikes apart: by id where ids show (developer mode), else by number: "gauge (2)". */
export function disambiguate(items: readonly NamedNode[], withIds: boolean): NamedNode[] {
	if (withIds) return items.map(({ id, label }) => ({ id, label: `${label} · ${id}` }));
	const seen = new Map<string, number>();
	return items.map((item) => {
		const n = (seen.get(item.label) ?? 0) + 1;
		seen.set(item.label, n);
		return n > 1 ? { ...item, label: `${item.label} (${n})` } : item;
	});
}
