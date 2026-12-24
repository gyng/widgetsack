/** Put the cursor in the widget catalog's search field. The catalog loads on demand, so this waits for it
 * to appear, for at most about 3 seconds. */
export function focusCatalogSearch(frames = 180): void {
	const search = document.querySelector<HTMLInputElement>('[data-catalog-search]');
	if (search) search.focus();
	else if (frames > 0) requestAnimationFrame(() => focusCatalogSearch(frames - 1));
}
