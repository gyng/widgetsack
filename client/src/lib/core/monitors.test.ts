import { expect, it } from 'vitest';
import { container, emptyMonitorLayout, type MonitorLayout } from './layoutTree';
import { changedMonitors, closed, followSaved, openAnother, sameLayout } from './monitors';

const layout = (id: string, theme?: string): MonitorLayout => ({
	root: container(id, 'col', []),
	floating: [],
	...(theme === undefined ? {} : { theme })
});
const a = layout('a');
const b = layout('b', 'own');

it('puts one monitor away and opens another', () => {
	const open = { monitor: a, others: { b }, theme: 'all' };
	const own = { themeLock: false, globalTheme: 'all' };
	const next = openAnother(open, 'a', 'b', own);
	expect(next).toEqual({ monitor: b, others: { a }, theme: 'own' });
	expect(next.others.a).toBe(a); // it shows the global theme, so there is nothing to note
	expect(openAnother(next, 'b', 'a', own)).toEqual(open);
	const shared = openAnother(open, 'a', 'b', { themeLock: true });
	expect(shared.theme).toBe('all');
});

it('keeps the theme that was picked for the open one', () => {
	const themes = { themeLock: false };
	expect(closed({ monitor: a, theme: 'new' }, themes)).toEqual({ ...a, theme: 'new' });
	expect(closed({ monitor: a, theme: 'new' }, { themeLock: true })).toBe(a);
	expect(closed({ monitor: a, theme: '' }, themes)).toBe(a);
});

it('opens one that nothing is known of as empty', () => {
	expect(openAnother({ monitor: a, theme: '' }, 'a', 'c', { themeLock: true }).monitor).toEqual(
		emptyMonitorLayout()
	);
});

it('names what is not the same', () => {
	expect(changedMonitors()).toEqual([]);
	expect(changedMonitors({ a, b }, { a })).toEqual(['b']);
	// By content; one that is missing is the same as an empty one.
	expect(changedMonitors({ a }, { a: layout('a'), b })).toEqual(['b']);
	expect(changedMonitors({ a: emptyMonitorLayout() })).toEqual([]);
	expect(changedMonitors(undefined, { a: emptyMonitorLayout() })).toEqual([]);
});

it('follows another window where nothing was changed here', () => {
	const copy = layout('a');
	const c = layout('c');
	const file = { a: layout('a-new'), b: layout('b-new'), c: layout('c') };
	const next = followSaved({ a: copy, b: layout('mine'), c }, { a, b, c, gone: b }, file);
	expect(next.layout(a)).toBe(file.a);
	expect(next.layout(copy)).toBe(file.a);
	for (const it of [b, c]) expect(next.layout(it)).toBe(it);
	expect(next.set({ a, b })).toEqual({ a: file.a, b });
	// The same set stays the same, or it would count as a change.
	const others = { a, c };
	expect(next.set(others)).toBe(next.set(others));
	const untouched = { b, c };
	expect(next.set(untouched)).toBe(untouched);
	// One that was saved empty, and never opened here.
	const bare = emptyMonitorLayout();
	expect(followSaved({}, { a: bare }, { a }).layout(bare)).toBe(a);
	// One that is new, unless there is something on it here.
	expect(followSaved({ c }, { c }, { a, c }).set({ c })).toEqual({ a, c });
	expect(followSaved({ a: b }, {}, { a }).set({ a: b })).toEqual({ a: b });
});

it('tells layouts apart by what is in them, not by the order of the fields', () => {
	const { root, floating } = layout('a');
	expect(sameLayout({ floating, root }, a)).toBe(true);
	expect(sameLayout(a, b)).toBe(false);
	expect(sameLayout(undefined, emptyMonitorLayout())).toBe(true);
});
