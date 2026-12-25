// The layout as an agent reads it: every id and what sets the node apart, without the defaults.
// `studio_read` with an id returns that node whole. Pure.
import { isContainer, isGroup, type LayoutNode, type Library } from './layoutTree';
import { resolveGroup } from './solve';
import { getMeta } from './widget';

const LONG = 160;
const brief = (value: unknown): unknown =>
	typeof value === 'string' && value.length > LONG
		? `${value.slice(0, 60)}… (${value.length} characters; read this id for all of it)`
		: value;

export function outlineNode(
	node: LayoutNode,
	library?: Library,
	prefix = ''
): Record<string, unknown> {
	const id = prefix + node.id;
	if (isContainer(node)) {
		const { id: _id, children, pair: _pair, ...rest } = node;
		return { id, ...rest, children: children.map((child) => outlineNode(child, library, prefix)) };
	}
	const { id: _id, unit, ...layout } = node;
	const look = {
		...(unit.css && unit.css !== getMeta('type' in unit ? unit.type : '')?.defaultCss
			? { css: brief(unit.css) }
			: {}),
		...(unit.tokens && Object.keys(unit.tokens).length ? { tokens: unit.tokens } : {})
	};
	if (isGroup(unit)) {
		const name = library?.defs.find((d) => d.id === unit.def)?.name;
		return {
			id,
			group: name ?? unit.name ?? 'group',
			...(name ? { widget: name } : {}),
			...layout,
			size: unit.size,
			...(unit.config ? { rect: unit.config } : {}),
			...(unit.params ? { params: unit.params } : {}),
			...look,
			child: outlineNode(resolveGroup(unit, library).child, library, `${id}/`)
		};
	}
	const defaults = getMeta(unit.type)?.defaultConfig ?? {};
	const config = Object.fromEntries(
		Object.entries(unit.config)
			.filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(defaults[key]))
			.map(([key, value]) => [key, brief(value)])
	);
	return {
		id,
		type: unit.type,
		...(unit.sensor ? { sensor: unit.sensor } : {}),
		...layout,
		rect: unit.rect,
		...(Object.keys(config).length ? { config } : {}),
		...look
	};
}

/** The node with this rendered id, whole, or null. Ids inside a group look like `group/child`. */
export function readNode(node: LayoutNode, id: string, library?: Library): LayoutNode | null {
	if (node.id === id) return node;
	if (isContainer(node)) {
		for (const child of node.children) {
			const found = readNode(child, id, library);
			if (found) return found;
		}
		return null;
	}
	return isGroup(node.unit) && id.startsWith(`${node.id}/`)
		? readNode(resolveGroup(node.unit, library).child, id.slice(node.id.length + 1), library)
		: null;
}
