import { useState } from 'react';
import type { LayoutNode } from '../../core/layoutTree';
import { parseLayoutNode } from '../../core/migration';

const print = (node: LayoutNode | null): string => (node ? JSON.stringify(node, null, 2) : '');

type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw =>
	!!value && typeof value === 'object' && !Array.isArray(value);

/** Throws a readable error unless `raw` and everything in it is a widget or a container. */
function check(raw: unknown, depth = 0): void {
	// The depth `parseLayoutNode` stops at: it would drop the rest without a word.
	if (depth > 64) throw new Error('This is nested too deep.');
	if (!isObject(raw)) throw new Error('Expected a JSON object.');
	if (raw.kind === 'row' || raw.kind === 'col' || raw.kind === 'grid') {
		if (typeof raw.id !== 'string') throw new Error('A container inside needs an "id".');
		if (!Array.isArray(raw.children)) throw new Error('A container needs a "children" list.');
		raw.children.forEach((child) => check(child, depth + 1));
		return;
	}
	if (!parseLayoutNode(raw))
		throw new Error('Expected a widget (has "unit") or a container ("kind" + "children").');
	const unit = raw.unit as Raw;
	if (unit.kind === 'group' && unit.child) check(unit.child, depth + 1);
}

/** Throws a readable error unless `text` is a widget or a container. */
export function parseNode(text: string, id: string): LayoutNode {
	const parsed: unknown = JSON.parse(text);
	// The slot keeps its id, so the selection and any references survive the change.
	const raw = isObject(parsed) ? { ...parsed, id } : parsed;
	check(raw);
	return parseLayoutNode(raw)!;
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
