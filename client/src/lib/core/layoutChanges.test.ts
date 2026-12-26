import { expect, it } from 'vitest';
import type { EditorMode } from './editorMode';
import { editorReducer, initialEditorState } from './editorReducer';
import { layoutChanges, sameLibrary } from './layoutChanges';
import { container, type Leaf, type Library, type MonitorLayout } from './layoutTree';

const widget = (id: string, x = 0, w = 10): Leaf => ({
	id,
	unit: { id, type: 'text', rect: { x, y: 0, w, h: 10 }, config: { label: id } }
});
const group = (id: string, x?: number, w = 10): Leaf => ({
	id,
	unit: {
		id,
		kind: 'group',
		name: id,
		size: { w, h: 10 },
		child: widget(`${id}-part`),
		...(x === undefined ? {} : { config: { x, y: 0 } })
	}
});
const desk = (floating: Leaf[] = [], flow: Leaf[] = []): MonitorLayout => ({
	root: container('r', 'col', flow),
	floating
});
const layout: EditorMode = { kind: 'layout' };
const draft = (monitor: MonitorLayout, more: object = {}) => ({
	mode: layout,
	monitor,
	library: undefined as Library | undefined,
	selectedTheme: 'a',
	themeLock: true,
	tokenOverrides: {},
	...more
});
const baseline = (monitor: MonitorLayout, more: object = {}) => ({
	monitor,
	library: undefined as Library | undefined,
	theme: 'a',
	themeLock: true,
	tokens: {},
	...more
});
const say = (now: ReturnType<typeof draft>, saved: ReturnType<typeof baseline>) =>
	layoutChanges(now, saved, 'main').map(({ monitor, name, what }) =>
		[monitor, name, what].filter(Boolean).join(' ')
	);
const between = (was: MonitorLayout, now: MonitorLayout) => say(draft(now), baseline(was));

it('names each widget that was added, removed, moved, resized or changed', () => {
	const edited = widget('E');
	const was = desk([widget('A'), widget('M'), widget('R'), widget('E'), widget('Same')]);
	const now = desk([
		widget('M', 5),
		widget('R', 5, 20),
		{ ...edited, unit: { ...edited.unit, css: 'x' } },
		widget('Same'),
		widget('N')
	]);
	expect(between(was, now)).toEqual([
		'main M Moved',
		'main R Resized',
		'main E Changed',
		'main N Added',
		'main A Removed'
	]);
	expect(between(was, structuredClone(was))).toEqual([]);
});

it('sees a widget move in a row, into one, and to the front', () => {
	const [a, b] = [widget('A'), widget('B')];
	expect(between(desk([], [a, b]), desk([], [b, a]))).toEqual(['main B Moved', 'main A Moved']);
	expect(between(desk([a, b]), desk([b, a]))).toEqual(['main B Moved', 'main A Moved']);
	const inRow = { root: container('r', 'col', [container('row', 'row', [a])]), floating: [] };
	expect(between(desk([a]), inRow)).toEqual(['main Row Added', 'main A Moved']);
	const wide = {
		root: container('r', 'col', [container('row', 'row', [a], { gap: 9 })]),
		floating: []
	};
	expect(between(inRow, wide)).toEqual(['main Row Changed']);
});

it('counts a group as one, wherever its place is kept', () => {
	expect(between(desk([group('G')]), desk([group('G', 8)]))).toEqual(['main G Moved']);
	expect(between(desk([group('G', 8)]), desk([group('G', 8, 20)]))).toEqual(['main G Resized']);
	const other = group('G', 8);
	const now = desk([{ ...other, unit: { ...other.unit, child: widget('new') } as Leaf['unit'] }]);
	expect(between(desk([group('G', 8)]), now)).toEqual(['main G Changed']);
});

it('names what belongs to the monitor or to all of them', () => {
	const now = {
		...desk(),
		mode: 'grid' as const,
		theme: 'x',
		background: { kind: 'color' as const }
	};
	expect(
		say(draft(now, { themeLock: false, tokenOverrides: { font: 'x' } }), baseline(desk()))
	).toEqual([
		'main Arrangement Changed',
		'main Background Changed',
		'main Theme Changed',
		'Theme Changed',
		'Theme adjustments Changed'
	]);
	expect(say(draft(desk(), { selectedTheme: 'b' }), baseline(desk()))).toEqual(['Theme Changed']);
});

it('names a theme once, with the monitor it is for', () => {
	const each = { themeLock: false };
	const themed = { ...desk(), theme: 'b' };
	const was = baseline(desk(), each);
	expect(say(draft(desk(), { ...each, selectedTheme: 'b' }), was)).toEqual(['main Theme Changed']);
	// The lock was only just taken off.
	expect(say(draft(desk(), { ...each, selectedTheme: 'b' }), baseline(desk()))).toEqual([
		'main Theme Changed',
		'Theme Changed'
	]);
	expect(say(draft(themed, { ...each, selectedTheme: 'b' }), was)).toEqual(['main Theme Changed']);
});

it('covers the other monitors, also one that is new or gone', () => {
	expect(
		say(
			draft(desk(), { others: { left: desk([widget('A')]), same: desk() } }),
			baseline(desk(), { others: { right: desk([widget('B')]), same: desk() } })
		)
	).toEqual(['left A Added', 'right B Removed']);
});

it('covers your own widgets, with the one that is open', () => {
	const def = (id: string, part = 'p') => ({
		id,
		name: id,
		size: { w: 1, h: 1 },
		child: container(part, 'col', [])
	});
	const library = { version: 1, defs: [def('new'), def('open'), def('same')] };
	const mode: EditorMode = {
		kind: 'definition',
		defId: 'open',
		desktop: desk(),
		baseline: desk()
	};
	const canvas = { root: container('edited', 'col', []), floating: [] };
	expect(
		say(
			draft(canvas, { mode, library }),
			baseline(desk(), { library: { version: 1, defs: [def('open'), def('same'), def('gone')] } })
		)
	).toEqual(['new Added', 'open Changed', 'gone Removed']);
});

it('takes no library for an empty one', () => {
	expect(sameLibrary(undefined, { version: 1, defs: [] })).toBe(true);
	expect(sameLibrary({ version: 1, defs: [] }, undefined)).toBe(true);
});

it('has nothing to say about a widget that was only opened', () => {
	const library = {
		version: 1,
		defs: [{ id: 'd', name: 'd', size: { w: 9, h: 9 }, child: widget('part') }]
	};
	const start = {
		...initialEditorState(true, desk()),
		library,
		savedBaseline: baseline(desk(), { library, theme: '' })
	};
	const opened = editorReducer(start, { type: 'enterDefEdit', defId: 'd' });
	expect(opened.monitor.root.children).toHaveLength(1);
	expect(layoutChanges(opened, opened.savedBaseline!, 'main')).toEqual([]);
});
