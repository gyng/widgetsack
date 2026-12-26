import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PaletteThumb from './PaletteThumb';
import './registry';

let show: (visible: boolean) => void;
let leave: () => void;
const disconnect = vi.fn();

beforeEach(() => {
	vi.stubGlobal(
		'IntersectionObserver',
		class {
			constructor(cb: IntersectionObserverCallback) {
				leave = () =>
					cb([{ isIntersecting: false } as IntersectionObserverEntry], {} as IntersectionObserver);
				show = (isIntersecting) =>
					act(() =>
						cb([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver)
					);
			}
			observe() {}
			disconnect = disconnect;
		}
	);
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

it('draws a sample only while its row is in view, fitted to what it draws', () => {
	vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 96, 24));
	const { container, unmount } = render(<PaletteThumb type="clock" />);
	const thumb = container.querySelector('.st-thumb')!;
	expect(thumb).toHaveAttribute('inert');
	expect(thumb).toBeEmptyDOMElement();
	show(true);
	expect(thumb.firstElementChild).toHaveStyle({ visibility: 'hidden' });
	act(() => vi.advanceTimersByTime(150));
	expect(thumb.firstElementChild).toHaveStyle({
		transform: 'translate(-5px, -4px) scale(0.5)'
	});
	show(false);
	expect(thumb).toBeEmptyDOMElement();
	unmount();
	expect(disconnect).toHaveBeenCalled();
});

it('leaves out a widget that draws nothing', () => {
	const { container } = render(<PaletteThumb type="zone" />);
	show(true);
	act(() => vi.advanceTimersByTime(150));
	expect(container.querySelector('.st-thumb')).toHaveTextContent('');
	expect(container.querySelector('.st-thumb > span')).toHaveStyle({ visibility: 'hidden' });
});

it('counts pictures and filled shapes as drawn', () => {
	vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 96, 48));
	const { container } = render(<PaletteThumb type="bar" />);
	show(true);
	const styles = vi.spyOn(window, 'getComputedStyle').mockReturnValue({
		backgroundColor: 'rgb(255, 0, 0)',
		backgroundImage: 'none'
	} as CSSStyleDeclaration);
	act(() => vi.advanceTimersByTime(150));
	styles.mockRestore();
	expect(container.querySelector('.st-thumb > span')).toHaveStyle({
		transform: 'translate(0px, 0px) scale(0.5)'
	});
});

it('survives leaving the view at the moment it is measured, and is measured again on return', () => {
	vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 96, 24));
	const { container } = render(<PaletteThumb type="clock" />);
	const thumb = container.querySelector('.st-thumb')!;
	show(true);
	// Both land before the next render.
	act(() => {
		leave();
		vi.advanceTimersByTime(150);
	});
	expect(thumb).toBeEmptyDOMElement();
	show(true);
	expect(thumb.firstElementChild).toHaveStyle({ visibility: 'hidden' });
	act(() => vi.advanceTimersByTime(150));
	expect(thumb.firstElementChild).toHaveStyle({ transform: 'translate(-5px, -4px) scale(0.5)' });
});
