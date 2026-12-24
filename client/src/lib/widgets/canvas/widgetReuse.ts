import { isGroup, isLeaf, type Group, type WidgetDef } from '../../core/layoutTree';
import { groupContents, updateNode } from '../../core/layoutEdit';
import { lookup, clone, type Patch } from './editorOps';
import type { EditorState } from './types';

/** Retarget exactly one placement; shared defaults and other placements remain unchanged. */
export function makeIndependentCopy(state: EditorState, id: string, newId: string): Patch {
	const node = lookup(id, state.monitor);
	if (!node || !isLeaf(node) || !isGroup(node.unit) || !node.unit.def) return {};
	const sourceId = node.unit.def;
	const source = state.library?.defs.find((def) => def.id === sourceId);
	if (!source) return {};
	const copy: WidgetDef = { ...clone(source), id: newId, name: `${source.name} copy` };
	const replacement = {
		...node,
		unit: { ...clone(node.unit), def: newId, name: copy.name, child: clone(copy.child) }
	};
	return {
		library: { ...state.library!, defs: [...state.library!.defs, copy] },
		monitor: {
			...state.monitor,
			root: updateNode(state.monitor.root, id, () => replacement),
			floating: state.monitor.floating.map((leaf) => (leaf.id === id ? replacement : leaf))
		},
		selectedId: id
	};
}

/** Make one linked copy a plain group: it looks the same, and later changes to the shared widget no
 * longer reach it. Unlike an independent copy, nothing is added to My widgets. */
export function unlinkGroup(state: EditorState, id: string): Patch {
	const node = lookup(id, state.monitor);
	if (!node || !isLeaf(node) || !isGroup(node.unit)) return {};
	const { def: defId, params: _params, css, config, tokens, ...rest } = node.unit;
	const def = state.library?.defs.find((d) => d.id === defId);
	// Its overrides stay on the group, so they are not carried onto the parts as well.
	const child = def && groupContents({ ...node.unit, tokens: undefined }, state.library);
	if (!child) return {};
	const { presentation: _presentation, ...place } = config ?? {};
	const styles = [def.css, css].filter(Boolean).join('\n');
	const unit: Group = {
		...rest,
		name: rest.name ?? def.name,
		size: { ...def.size },
		child,
		config: place,
		...(tokens ? { tokens } : {}),
		...(styles ? { css: styles } : {})
	};
	const replacement = { ...node, unit };
	return {
		monitor: {
			...state.monitor,
			root: updateNode(state.monitor.root, id, () => replacement),
			floating: state.monitor.floating.map((leaf) => (leaf.id === id ? replacement : leaf))
		},
		selectedId: id
	};
}
