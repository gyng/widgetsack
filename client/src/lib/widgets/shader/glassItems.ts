// Which widgets on the page sit on glass, and where they are on the screen.
import { GLASS_TOKEN, glassOf, wantsDarkGlass, type GlassItem } from '../../core/glass';

/** One item for each outermost group, or widget, that shares its glass. */
export function glassItems(root: Element): GlassItem[] {
	const found = new Map<Element, GlassItem>();
	const styleOf = (el: Element) => glassOf(getComputedStyle(el).getPropertyValue(GLASS_TOKEN));
	for (const widget of root.querySelectorAll('[data-w]:not([data-type="spacer"])')) {
		const style = styleOf(widget);
		if (!style || !widget.checkVisibility({ visibilityProperty: true })) continue;
		let box: Element = widget;
		for (let up = widget.parentElement; up && up !== root; up = up.parentElement)
			if (up.hasAttribute('data-group') && styleOf(up) === style) box = up;
		if (found.has(box)) continue;
		const { x, y, width: w, height: h } = box.getBoundingClientRect();
		// The text color, where Stage.css has the browser work it out.
		const color = getComputedStyle(widget).getPropertyValue('column-rule-color');
		found.set(box, { box: { x, y, w, h }, style, dark: wantsDarkGlass(color) });
	}
	return [...found.values()].filter(({ box }) => box.w > 0 && box.h > 0);
}
