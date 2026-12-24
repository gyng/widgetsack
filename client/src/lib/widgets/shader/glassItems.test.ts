import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { glassItems } from './glassItems';

beforeEach(() => {
	Element.prototype.checkVisibility = function () {
		return !this.closest('.hidden');
	};
	vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
		return new DOMRect(
			Number(this.getAttribute('data-x') ?? 0),
			0,
			this.matches('.flat') ? 0 : 50,
			20
		);
	});
});
afterEach(() => {
	vi.restoreAllMocks();
	document.body.innerHTML = '';
});

const page = (html: string) => {
	document.body.innerHTML = html;
	return glassItems(document.body).map(({ box, style, dark }) => [box.x, style, dark]);
};

it('takes the widgets that ask for glass and show', () => {
	expect(
		page(`<div data-w="a" data-x="1" style="--np-glass: clear; column-rule-color: rgb(0, 0, 0)"></div>
			<div data-w="b" data-x="2"></div>
			<div class="hidden"><div data-w="c" style="--np-glass: clear"></div></div>
			<div data-w="d" class="flat" style="--np-glass: clear"></div>
			<div data-w="e" data-type="spacer" style="--np-glass: clear"></div>`)
	).toEqual([[1, 'clear', false]]);
});

it('gives a group one pane, and a widget inside a plain group its own', () => {
	expect(
		page(`<div data-group="" data-x="5" style="--np-glass: regular; column-rule-color: rgb(255, 255, 255)">
				<div data-w="a" style="--np-glass: regular; column-rule-color: rgb(255, 255, 255)"></div>
				<div data-w="b" style="--np-glass: regular; column-rule-color: rgb(255, 255, 255)"></div>
			</div>
			<div data-group="" data-x="6">
				<div data-w="c" data-x="7" style="--np-glass: clear; column-rule-color: rgb(255, 255, 255)"></div>
			</div>`)
	).toEqual([
		[5, 'regular', true],
		[7, 'clear', true]
	]);
});
