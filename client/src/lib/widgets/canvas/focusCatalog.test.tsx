import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { focusCatalogSearch } from './focusCatalog';

let frames: (() => void)[] = [];
beforeEach(() => {
	frames = [];
	vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
});
afterEach(() => {
	vi.unstubAllGlobals();
	document.body.innerHTML = '';
});

it('focuses the search field once the catalog has loaded', () => {
	focusCatalogSearch();
	document.body.innerHTML = '<input data-catalog-search>';
	frames.pop()!();
	expect(document.activeElement).toBe(document.querySelector('input'));
	expect(frames).toHaveLength(0);
});

it('waits while the catalog is there but hidden', () => {
	document.body.innerHTML = '<input data-catalog-search disabled>';
	focusCatalogSearch();
	expect(document.activeElement).toBe(document.body);
	document.querySelector('input')!.disabled = false;
	frames.pop()!();
	expect(document.activeElement).toBe(document.querySelector('input'));
	expect(frames).toHaveLength(0);
});

it('gives up when it never appears', () => {
	focusCatalogSearch(2);
	for (let run = frames.pop(); run; run = frames.pop()) run();
	expect(document.activeElement).toBe(document.body);
});
