import { useState } from 'react';
import type { LayoutNode } from '../../core/layoutTree';

const print = (node: LayoutNode | null): string => (node ? JSON.stringify(node, null, 2) : '');

/** Throws a readable error unless `text` is a widget or a container. */
export function parseNode(text: string, id: string): LayoutNode {
	const parsed = JSON.parse(text) as Record<string, unknown>;
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
		throw new Error('Expected a JSON object.');
	const isLeaf = !!parsed.unit && typeof parsed.unit === 'object';
	const isContainer = parsed.kind === 'row' || parsed.kind === 'col' || parsed.kind === 'grid';
	if (!isLeaf && !isContainer)
		throw new Error('Expected a widget (has "unit") or a container ("kind" + "children").');
	// The slot keeps its id, so the selection and any references survive the change.
	return { ...parsed, id } as unknown as LayoutNode;
}

/** An editable JSON copy of the selected node. It follows the node whenever the node changes. */
export function useNodeJson(node: LayoutNode | null, onApply: (node: LayoutNode) => void) {
	const [text, setText] = useState(() => print(node));
	const [error, setError] = useState<string | null>(null);
	const [shown, setShown] = useState(node);
	const revert = () => {
		setText(print(node));
		setError(null);
	};
	if (node !== shown) {
		setShown(node);
		revert();
	}
	const apply = () => {
		try {
			onApply(parseNode(text, node!.id));
			setError(null);
		} catch (e) {
			setError((e as Error).message);
		}
	};
	return { text, setText, error, apply, revert, changed: text !== print(node) };
}
