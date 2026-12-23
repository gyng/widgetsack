const UNIT = '[data-id], [data-w]';

/** Whether text of this widget is cut off or runs past its edge. Editor handles, decoration and the
 * widgets inside a group (which are measured on their own) do not count. */
export function contentOverflows(widget: HTMLElement): boolean {
	const box = widget.getBoundingClientRect();
	// Subpixel text metrics and rounding stay under this.
	const slack = 2;
	for (const element of widget.querySelectorAll<HTMLElement>('*')) {
		if (element.closest(UNIT) !== widget || !/\S/.test(ownText(element))) continue;
		const style = getComputedStyle(element);
		if (style.visibility === 'hidden' || style.opacity === '0') continue;
		if (style.overflowX !== 'visible' && element.scrollWidth > element.clientWidth + slack)
			return true;
		if (style.overflowY !== 'visible' && element.scrollHeight > element.clientHeight + slack)
			return true;
		const text = element.getBoundingClientRect();
		if (
			text.left < box.left - slack ||
			text.right > box.right + slack ||
			text.top < box.top - slack ||
			text.bottom > box.bottom + slack
		)
			return true;
	}
	return false;
}

const ownText = (element: Element) =>
	[...element.childNodes]
		.filter((n) => n.nodeType === Node.TEXT_NODE)
		.map((n) => n.nodeValue)
		.join('');
