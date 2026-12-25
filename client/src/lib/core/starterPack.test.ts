import { expect, it } from 'vitest';
import { isContainer, isGroup, type LayoutNode } from './layoutTree';
import { starterWidgets } from './starterPack';

const ids = (node: LayoutNode): string[] => [
	node.id,
	...(isContainer(node)
		? node.children.flatMap(ids)
		: isGroup(node.unit) && node.unit.child
			? ids(node.unit.child)
			: [])
];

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
