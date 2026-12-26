import { afterEach, expect, it, vi } from 'vitest';
import { contentOverflows } from './contentOverflow';

const rect = (x: number, y: number, w: number, h: number) =>
	({ left: x, top: y, right: x + w, bottom: y + h }) as DOMRect;
function widget(html: string, boxes: Record<string, DOMRect> = {}) {
	const host = document.createElement('div');
	host.dataset.w = 'one';
	host.innerHTML = html;
	document.body.append(host);
	vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
		return boxes[this.className] ?? rect(0, 0, 100, 50);
	});
	return host;
}
afterEach(() => {
	document.body.innerHTML = '';
	vi.restoreAllMocks();
});

it('ignores handles, hidden text and widgets measured on their own', () => {
	const far = rect(90, 0, 100, 10);
	const host = widget(
		`<i class="handle"></i><b class="hidden" style="visibility:hidden">x</b>
		<b class="faint" style="opacity:0">x</b><b class="fits">x</b>
		<div data-w="two"><b class="nested">x</b></div>`,
		{ handle: far, hidden: far, faint: far, nested: far }
	);
	expect(contentOverflows(host)).toBe(false);
});

it.each([
	['left', rect(-9, 0, 20, 9)],
	['right', rect(90, 0, 20, 9)],
	['top', rect(0, -9, 20, 9)],
	['bottom', rect(0, 45, 20, 20)]
])('finds text past the %s edge', (_, box) => {
	expect(contentOverflows(widget('<b class="t">x</b>', { t: box }))).toBe(true);
});

it.each(['Width', 'Height'])('finds text its own box cuts off by %s', (side) => {
	const host = widget('<b style="overflow-x:hidden;overflow-y:hidden">long</b>');
	Object.defineProperty(host.firstChild!, `scroll${side}`, { value: 40 });
	Object.defineProperty(host.firstChild!, `client${side}`, { value: 20 });
	expect(contentOverflows(host)).toBe(true);
});

it('accepts a headline shortened with an ellipsis, but not a value', () => {
	vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100);
	vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(200);
	const cut = (text: string) =>
		widget(`<b style="overflow-x:hidden;text-overflow:ellipsis">${text}</b>`);
	expect(contentOverflows(cut('A long headline that still tells what happened'))).toBe(false);
	expect(contentOverflows(cut('1,234.56 GB'))).toBe(true);
});
