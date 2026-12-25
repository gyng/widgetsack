// Two widgets put beside each other by dropping one at the other's side. They share a row (or a column)
// made for them, which goes again once one is left.
import {
	findNode,
	findParent,
	insertChild,
	updateContainer,
	updateNode,
	type Beside
} from './layoutEdit';
import { isFr } from './flowStyle';
import {
	isContainer,
	isGroup,
	isLeaf,
	NEW_CONTAINER_GAP,
	type Container,
	type LayoutNode,
	type MonitorLayout
} from './layoutTree';

type Basis = LayoutNode['basis'];

function withBasis<T extends LayoutNode>(node: T, basis: Basis | null): T {
	const next = { ...node };
	delete next.basis;
	return basis === undefined || basis === null ? next : { ...next, basis };
}

/** A widget's own height or width. Nothing for a container: what is in it says how large it is. */
function ownSize(node: LayoutNode, side: 'w' | 'h'): number {
	if (!isLeaf(node)) return 0;
	return isGroup(node.unit) ? node.unit.size[side] : node.unit.rect[side];
}

/** A pair gives its members a share of its width, or in a stack their own height. This takes that back.
 * A size that was set since stays. */
function restored({ pair }: Container, node: LayoutNode): LayoutNode {
	const { basis } = node;
	if (!pair || !(node.id in pair) || !(isFr(basis) || basis === undefined)) return node;
	return withBasis(node, pair[node.id]);
}
const member = (kind: Container['kind'], node: LayoutNode) =>
	withBasis(node, kind === 'row' ? { fr: 1 } : undefined);

/** The node as it is outside its pair, if it is in one. */
export function unpaired(root: Container, node: LayoutNode): LayoutNode {
	const parent = findParent(root, node.id);
	return parent ? restored(parent, node) : node;
}

/** Put a node in a container. In a pair, it gets a share like the others. */
export function insertInto(
	root: Container,
	id: string,
	node: LayoutNode,
	index: number | undefined
): Container {
	const into = findNode(root, id);
	const pair = into && isContainer(into) ? into.pair : undefined;
	if (!pair) return insertChild(root, id, node, index);
	const { kind } = into as Container;
	return updateContainer(insertChild(root, id, member(kind, node), index), id, {
		pair: { ...pair, [node.id]: node.basis ?? null }
	});
}

/** Put `node` beside a leaf: both go into a new row (or column) that takes the leaf's place. */
export function wrapBeside(
	root: Container,
	{ id, side }: Beside,
	node: LayoutNode,
	name: string
): Container {
	const across = side === 'left' || side === 'right';
	const kind = across ? 'row' : 'col';
	const made = `pair-${name}`;
	const outer = findParent(root, id);
	const next = updateNode(root, id, (target) => {
		const children = [member(kind, target), member(kind, node)];
		if (side === 'left' || side === 'above') children.reverse();
		// Along its parent the pair needs a size of its own: a gauge in it would otherwise take any height,
		// and a bar none.
		const dim = across ? 'h' : 'w';
		const { basis } = target;
		const from = typeof basis === 'number' ? basis : ownSize(target, dim);
		const size = Math.max(from, ownSize(node, dim)) || undefined;
		const pair: Container = {
			id: made,
			kind,
			children,
			gap: NEW_CONTAINER_GAP,
			align: 'stretch',
			pair: { [id]: unpaired(root, target).basis ?? null, [node.id]: node.basis ?? null }
		};
		return withBasis(pair, isFr(basis) ? basis : size);
	});
	// Beside a member of another pair, the new one is a member there. On its own it is as large as its parts.
	return outer?.pair
		? updateContainer(next, outer.id, { pair: { ...outer.pair, [made]: null } })
		: next;
}

const MADE = new Set(['id', 'kind', 'children', 'gap', 'align', 'basis', 'pair']);
/** Nothing was set on it since it was made. */
const untouched = (c: Container) =>
	c.gap === NEW_CONTAINER_GAP && c.align === 'stretch' && Object.keys(c).every((k) => MADE.has(k));

/** After an edit: what left a pair gets its own size back, and a pair with one widget left goes. */
export function settlePairs(before: MonitorLayout, after: MonitorLayout): MonitorLayout {
	let { root } = after;
	const visit = (node: LayoutNode): void => {
		if (!isContainer(node)) return;
		node.children.forEach(visit);
		if (!node.pair) return;
		for (const { id, basis } of node.children) {
			const now = findNode(root, id);
			// Not if this edit sized it too, or put it in another pair.
			if (now && now.basis === basis && !findParent(root, id)?.pair)
				root = updateNode(root, id, (n) => restored(node, n));
		}
	};
	if (before.root !== root) visit(before.root);

	const tidy = (parent: Container): Container => {
		let { pair } = parent;
		const children = parent.children.flatMap((node): LayoutNode[] => {
			if (!isContainer(node)) return [node];
			const next = tidy(node);
			if (!next.pair || next.children.length > 1 || !untouched(next)) return [next];
			return next.children.map((child) => {
				const own = restored(next, child);
				if (!pair) return own;
				// In another pair, what is left is a member of that one instead, with the share there was.
				pair = { ...pair, [child.id]: own.basis ?? null };
				return isFr(next.basis) ? withBasis(child, next.basis) : member(parent.kind, child);
			});
		});
		const same =
			children.length === parent.children.length &&
			children.every((c, i) => c === parent.children[i]);
		return same ? parent : { ...parent, children, ...(pair && { pair }) };
	};
	root = tidy(root);
	return root === after.root ? after : { ...after, root };
}
