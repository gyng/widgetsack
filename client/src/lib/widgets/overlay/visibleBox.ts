/** The part of `control` that shows: what scrolls or clips around it, up to its widget, hides the rest. */
export function visibleBox(control: HTMLElement, widget: HTMLElement) {
	let { left, top, right, bottom } = control.getBoundingClientRect();
	for (let at = control; at !== widget;) {
		at = at.parentElement!;
		if (!/auto|scroll|hidden|clip/.test(getComputedStyle(at).overflow)) continue;
		const clip = at.getBoundingClientRect();
		left = Math.max(left, clip.left);
		top = Math.max(top, clip.top);
		right = Math.min(right, clip.right);
		bottom = Math.min(bottom, clip.bottom);
	}
	return new DOMRect(left, top, right - left, bottom - top);
}
