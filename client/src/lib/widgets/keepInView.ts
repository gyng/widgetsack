/** Ref callback: something that just opened scrolls into sight instead of opening below the fold. */
export function keepInView(el: HTMLElement | null): void {
	el?.scrollIntoView({ block: 'nearest' });
}
