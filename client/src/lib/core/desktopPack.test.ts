import { expect, it } from 'vitest';
import { desktopTemplates, desktopWidgets } from './desktopPack';
import type { Container } from './layoutTree';
import { readingProblems } from './readings';

it('has a widget for each group of the original desktop, minus what a Mac cannot do', () => {
	const names = (mac: boolean) => desktopWidgets(mac).map(({ name }) => name);
	expect(names(false)).toEqual([
		'Large date',
		'System readings',
		'Network speed',
		'AI quotas',
		'Monitor inputs'
	]);
	expect(names(true)).toEqual(names(false).slice(0, 4));
});

it('has rows that are valid, and colors left to the theme', () => {
	const text = JSON.stringify(desktopWidgets(false));
	expect(text).not.toMatch(/"color":|background|border/);
	const rows = JSON.parse(text.match(/"rows":(\[.*?\])/)![1]);
	expect(readingProblems(rows)).toEqual([]);
});

it('offers the whole set and each group to add, minus what a Mac cannot do', () => {
	const [all, ...groups] = desktopTemplates(false);
	expect(groups.map(({ id }) => id)).toEqual(desktopWidgets(false).map(({ id }) => id));
	expect(groups.every(({ description }) => description)).toBe(true);
	const tree = all.tree() as Container;
	expect(tree.children.map(({ basis }) => basis)).toEqual(groups.map(({ size }) => size.h));
	expect(all.size.h).toBe(groups.reduce((h, { size }) => h + size.h, 4 * 28));

	const mac = desktopTemplates(true);
	expect(mac.map(({ id }) => id)).not.toContain('desktop-inputs');
	expect(JSON.stringify(mac.map((t) => t.tree()))).not.toContain('monitorswitch');
});
