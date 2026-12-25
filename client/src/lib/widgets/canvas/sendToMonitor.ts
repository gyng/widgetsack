// Widgets that go from the open monitor to another one.
import type { Rect } from '../../core/layout';
import { emptyMonitorLayout, isLeaf, type Leaf, type MonitorLayout } from '../../core/layoutTree';
import { findNode, flowLeaves, removeNode } from '../../core/layoutEdit';
import { boundsOf } from '../../core/align';
import { floatingBox, keepInMode } from '../../core/layoutMode';
import type { Solved } from '../../core/solve';
import { freshIds } from '../../core/templates';
import { floatingLeafFrom } from './editorOps';
import type { EditorState } from './types';

export type Destination = {
	key: string;
	/** Its size. */
	area: Rect;
	/** Where its own widgets are. */
	boxes: Solved;
};
export type Sent = {
	monitor: MonitorLayout;
	others: Record<string, MonitorLayout>;
	/** What the widgets are called there: one that was taken gets a new id. */
	ids: string[];
	/** Around where they float there. Null when they went into its rows and columns. */
	area: Rect | null;
};

const inside = (at: number, size: number, room: number) =>
	Math.max(0, Math.min(Math.round(at), room - size));
const ids = ({ root, floating }: MonitorLayout) =>
	new Set([...floating, ...flowLeaves(root)].map((l) => l.id));

/** Move widgets to another monitor, to the boxes given there. Null when there is nothing to move. */
export function sendToMonitor(
	s: Pick<EditorState, 'monitor' | 'others' | 'library'>,
	moves: readonly { id: string; rect: Rect }[],
	{ key, area, boxes }: Destination
): Sent | null {
	const target = s.others?.[key] ?? emptyMonitorLayout();
	const taken = ids(target);
	const leaves: Leaf[] = [];
	const gone = new Set<string>();
	for (const { id, rect } of moves) {
		const node = s.monitor.floating.find((l) => l.id === id) ?? findNode(s.monitor.root, id);
		if (!node || !isLeaf(node)) continue;
		gone.add(id);
		const w = Math.min(rect.w, area.w);
		const h = Math.min(rect.h, area.h);
		const at = { x: inside(rect.x, w, area.w), y: inside(rect.y, h, area.h) };
		const moved = floatingLeafFrom(node, at.x, at.y, { ...rect, w, h });
		leaves.push(taken.has(moved.id) ? (freshIds(moved) as Leaf) : moved);
	}
	if (!leaves.length) return null;
	const names = new Set(leaves.map((l) => l.id));
	const more = { ...target, floating: [...target.floating, ...leaves] };
	const there = keepInMode(target, more, { area, boxes, library: s.library });
	return {
		monitor: {
			...s.monitor,
			floating: s.monitor.floating.filter((l) => !gone.has(l.id)),
			root: [...gone].reduce((root, id) => removeNode(root, id), s.monitor.root)
		},
		others: { ...s.others, [key]: there },
		ids: [...names],
		area: boundsOf(
			there.floating.filter((l) => names.has(l.id)).map((l) => floatingBox(l, s.library))
		)
	};
}
