// What a layout node is called in the Studio.
import { isContainer, isGroup, type LayoutNode } from './layoutTree';
import { getMeta } from './widget';

export const KIND_NAME = { row: 'Row', col: 'Column', grid: 'Grid' } as const;

/** A container's kind, a group's name, or a widget's own label, else its type's friendly name. */
export function nodeName(node: LayoutNode): string {
	if (isContainer(node)) return KIND_NAME[node.kind];
	if (isGroup(node.unit)) return node.unit.name ?? node.unit.def ?? 'Group';
	const label = node.unit.config?.label;
	const type = getMeta(node.unit.type)?.label ?? node.unit.type;
	if (typeof label !== 'string' || !label) return type;
	// A label that is only a symbol ("↓") says nothing on its own: name the type beside it.
	return /[\p{L}\p{N}]/u.test(label) ? label : `${type} ${label}`;
}
