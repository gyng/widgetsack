import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { visibleBox } from './visibleBox';

const at = (el: Element, left: number, top: number, width: number, height: number) => {
	el.getBoundingClientRect = () => new DOMRect(left, top, width, height);
};

it('is the part of a control that its widget and what scrolls in it let through', () => {
	const { container } = render(
		<div>
			<ul style={{ overflow: 'auto' }}>
				<li>
					<button />
				</li>
			</ul>
		</div>
	);
	const [widget, list, row, button] = container.querySelectorAll('*');
	at(widget, 0, 0, 10, 10); // does not clip
	at(list, 0, 0, 100, 50);
	at(row, 0, 40, 100, 20);
	at(button, 80, 40, 40, 20);
	const box = (el: Element) => {
		const { x, y, width, height } = visibleBox(el as HTMLElement, widget as HTMLElement);
		return [x, y, width, height];
	};
	expect(box(button)).toEqual([80, 40, 20, 10]);
	at(button, 0, 90, 40, 20); // scrolled out of sight
	expect(visibleBox(button as HTMLElement, widget as HTMLElement).height).toBeLessThan(1);
});
