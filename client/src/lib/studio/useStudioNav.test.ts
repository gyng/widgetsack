import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { SECTIONS } from '../widgets/canvas/studioSections';
import { useStudioNav } from './useStudioNav';

const setup = (designing = false) =>
	renderHook((open: boolean) => useStudioNav(open), { initialProps: designing });

it('jumps to a section by its place in the list, and closes the catalog', () => {
	const { result } = setup();
	act(() => result.current.setAdding(true));
	act(() => result.current.gotoSection(2));
	expect(result.current.section).toBe(SECTIONS[2].id);
	expect(result.current.adding).toBe(false);
	act(() => result.current.gotoSection(SECTIONS.length));
	expect(result.current.section).toBe(SECTIONS[2].id);
	act(() => result.current.gotoSection(8)); // Ctrl+9: the last, however many there are
	expect(result.current.section).toBe('settings');
});

it('cycles both ways, around the ends', () => {
	const { result } = setup();
	act(() => result.current.cycleSection(-1));
	expect(result.current.section).toBe(SECTIONS.at(-1)!.id);
	act(() => result.current.cycleSection(1));
	expect(result.current.section).toBe(SECTIONS[0].id);
});

it('stays while a custom widget is open', () => {
	const { result } = setup(true);
	act(() => result.current.cycleSection(1));
	act(() => result.current.gotoSection(3));
	expect(result.current.section).toBe('layouts');
});
