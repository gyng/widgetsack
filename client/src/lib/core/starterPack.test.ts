import { expect, it } from 'vitest';
import { BUILTIN_LAYOUT_NAMES, builtinLayout, isBuiltinLayout } from './builtinLayouts';
import { isContainer, isGroup, type LayoutNode } from './layoutTree';
import { MAC_UNSUPPORTED_WIDGETS } from './platform';
import { unpackSack } from './sack';
import { unpackLayout } from './savedLayout';
import { STARTER_SACK, starterWidgets } from './starterPack';

const ids = (node: LayoutNode): string[] => [
	node.id,
	...(isContainer(node)
		? node.children.flatMap(ids)
		: isGroup(node.unit) && node.unit.child
			? ids(node.unit.child)
			: [])
];
const types = (node: LayoutNode): string[] =>
	isContainer(node) ? node.children.flatMap(types) : isGroup(node.unit) ? [] : [node.unit.type];

it('stacks its widgets without overlap, each standing alone', () => {
	const boxes = starterWidgets().map(({ unit }) => {
		if (!isGroup(unit)) return { y: unit.rect.y, h: unit.rect.h };
		expect(unit.def).toBeUndefined();
		return { y: Number(unit.config!.y), h: unit.size.h };
	});
	boxes.slice(1).forEach((box, i) => expect(box.y).toBeGreaterThan(boxes[i].y + boxes[i].h));
	// Everything is on screen on a small laptop.
	expect(boxes.at(-1)!.y + boxes.at(-1)!.h).toBeLessThan(720);
});

it('places single widgets as themselves, so one click selects them', () => {
	const single = starterWidgets().flatMap(({ unit }) => (isGroup(unit) ? [] : unit.type));
	expect(single).toEqual(['nowplaying', 'readings']);
});

it('gives every copy its own ids', () => {
	const all = [...starterWidgets(), ...starterWidgets()].flatMap(ids);
	expect(new Set(all).size).toBe(all.length);
});

it('ships as a sack that imports, with widgets every platform has', () => {
	expect(unpackSack(JSON.stringify(STARTER_SACK))).toEqual(STARTER_SACK);
	for (const def of STARTER_SACK.library!.defs)
		for (const type of types(def.child)) expect(MAC_UNSUPPORTED_WIDGETS.has(type)).toBe(false);
});

it('offers readable built-in layouts, the new one first', () => {
	expect(BUILTIN_LAYOUT_NAMES).toEqual([
		'Built-in: Starter',
		'Built-in: Desktop',
		'Built-in: Local desktop (legacy)'
	]);
	for (const name of BUILTIN_LAYOUT_NAMES)
		expect(unpackLayout(builtinLayout(name)!)).not.toBeNull();
	expect(isBuiltinLayout('Mine')).toBe(false);
	expect(builtinLayout('Mine')).toBeNull();
});
