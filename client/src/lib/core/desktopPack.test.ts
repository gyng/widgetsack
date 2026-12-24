import { expect, it } from 'vitest';
import { builtinLayout } from './builtinLayouts';
import { DESKTOP_NAME, DESKTOP_SACK } from './desktopPack';
import { isGroup } from './layoutTree';
import { MAC_UNSUPPORTED_WIDGETS } from './platform';
import { readingProblems } from './readings';
import { unpackSack } from './sack';
import { unpackLayout } from './savedLayout';

const widgets = (mac: boolean) =>
	unpackLayout(builtinLayout(DESKTOP_NAME, mac)!)!.floating.map(({ unit }) =>
		isGroup(unit) ? unit.name : unit.type
	);

it('has a widget for each group of the original desktop', () => {
	expect(widgets(false)).toEqual(['Large date', 'readings', 'Network', 'aiusage', 'monitorswitch']);
});

it('leaves out what a Mac cannot do', () => {
	expect(widgets(true)).toEqual(widgets(false).filter((w) => !MAC_UNSUPPORTED_WIDGETS.has(w!)));
	expect(widgets(true)).toHaveLength(4);
});

it('ships as a sack that imports, with rows that are valid and colors left to the theme', () => {
	expect(unpackSack(JSON.stringify(DESKTOP_SACK))).toEqual(DESKTOP_SACK);
	const text = JSON.stringify(DESKTOP_SACK);
	expect(text).not.toMatch(/"color":|background|border/);
	const rows = JSON.parse(text.match(/"rows":(\[.*?\])/)![1]);
	expect(readingProblems(rows)).toEqual([]);
});
