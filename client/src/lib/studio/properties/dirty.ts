// Which fields of the selection differ from the last save. Keys: sensor, rect.<x|y|w|h>, config.<key>,
// css, the container's own keys, name and param.<key>.
import type { Container, Group, WidgetInstance } from '../../core/layoutTree';

const RECT_KEYS = ['x', 'y', 'w', 'h'] as const;
const CONTAINER_KEYS = [
	'kind',
	'cols',
	'rows',
	'gap',
	'pad',
	'margin',
	'align',
	'justify',
	'basis',
	'cellW',
	'cellH',
	'aspect',
	'condition'
] as const;

export const differs = (a: unknown, b: unknown): boolean =>
	JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);

const changedKeys = (
	now: Record<string, unknown> | undefined,
	base: Record<string, unknown> | undefined,
	all: boolean
): string[] =>
	[...new Set([...Object.keys(now ?? {}), ...Object.keys(base ?? {})])].filter(
		(key) => all || differs(now?.[key], base?.[key])
	);

export type Selection = {
	widget?: WidgetInstance | null;
	container?: Container | null;
	group?: Group | null;
};

/** `isNew`: the node did not exist at the last save. All of it is unsaved, so no single field stands out. */
export function dirtyKeys(now: Selection, saved: Selection, isNew: boolean): Set<string> {
	const dirty = new Set<string>();
	if (isNew) return dirty;
	const base = saved;
	const { widget, container, group } = now;
	if (widget) {
		const b = base.widget;
		if (!b || differs(widget.sensor, b.sensor)) dirty.add('sensor');
		for (const key of RECT_KEYS) if (widget.rect[key] !== b?.rect[key]) dirty.add('rect.' + key);
		for (const key of changedKeys(widget.config, b?.config, !b)) dirty.add('config.' + key);
		if (!b || differs(widget.css, b.css)) dirty.add('css');
	}
	if (container) {
		const b = base.container;
		for (const key of CONTAINER_KEYS) if (!b || differs(container[key], b[key])) dirty.add(key);
		if (!b || !!container.overlap !== !!b.overlap) dirty.add('overlap');
	}
	if (group) {
		const b = base.group;
		if (!b || differs(group.name, b.name)) dirty.add('name');
		if (!b || differs(group.css, b.css)) dirty.add('css');
		for (const key of changedKeys(group.params, b?.params, !b)) dirty.add('param.' + key);
	}
	return dirty;
}
