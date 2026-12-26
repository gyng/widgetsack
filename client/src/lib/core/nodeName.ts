// What a layout node is called in the Studio.
import { t } from './i18n';
import { isContainer, isGroup, type Container, type LayoutNode } from './layoutTree';
import { getMeta } from './widget';

export const KIND_NAME = { row: 'Row', col: 'Column', grid: 'Grid' } as const;

/** What a node is called where it sits: a grid's children are its numbered cells. */
export function placedName(node: LayoutNode, parent: Container | null, index: number): string {
	return parent?.kind === 'grid' ? `Cell ${index + 1}` : nodeName(node);
}

/** A container's kind, a group's name, or a widget's own label, else its type's friendly name. */
export function nodeName(node: LayoutNode): string {
	if (isContainer(node)) return KIND_NAME[node.kind];
	if (isGroup(node.unit)) return node.unit.name ?? node.unit.def ?? t('Group');
	const { label, format } = node.unit.config ?? {};
	const type = getMeta(node.unit.type)?.label ?? node.unit.type;
	// A clock that shows no time is there for the date.
	if (node.unit.type === 'clock' && typeof format === 'string' && !/[hHmsS]/.test(format))
		return /[DMY]/.test(format) ? t('Date') : t('Weekday');
	if (typeof label !== 'string' || !label) return type;
	// A label that is only a symbol ("↓") says nothing on its own: name the type beside it.
	return /[\p{L}\p{N}]/u.test(label) ? label : `${type} ${label}`;
}
