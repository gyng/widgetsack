// Injects the assembled theme/def/instance stylesheet for a monitor (Phase 7). The string is built
// by the pure core/style.ts assembleStyles; this drops it into a <style> element. (Svelte used an
// {@html} string hack to dodge its preprocessor; React renders a real <style> via the inner HTML.)
type Props = { css?: string };

export default function StyleLayer({ css = '' }: Props) {
	return <style data-style-layer="" dangerouslySetInnerHTML={{ __html: css }} />;
}

/** Watch for a change of theme or widget styles, which touches nothing in the widgets themselves. */
export function observeStyles(observer: MutationObserver): void {
	for (const layer of document.querySelectorAll('[data-style-layer]'))
		observer.observe(layer, { childList: true, characterData: true, subtree: true });
}
