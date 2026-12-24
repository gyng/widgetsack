import { fireEvent, render } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useWidgetDrag, type DragCallbacks } from './useWidgetDrag';

const calls = {
	onChange: vi.fn(),
	onCommit: vi.fn(),
	onCancel: vi.fn(),
	onDragOver: vi.fn(),
	onDrop: vi.fn(),
	onSuppressContextMenu: vi.fn()
} satisfies DragCallbacks;

function Thing({ movable = true, editMode = true }: { movable?: boolean; editMode?: boolean }) {
	const { action, bind } = useWidgetDrag({
		id: 'w',
		rect: { x: 0, y: 0, w: 100, h: 40 },
		editMode,
		movable,
		selected: true,
		grid: 8,
		scale: 2,
		...calls
	});
	return <div data-testid="thing" data-action={action ?? ''} {...bind('move')} />;
}

let el: HTMLElement;
let unmount: () => void;
const show = (movable = true) => {
	const view = render(<Thing movable={movable} />);
	el = view.getByTestId('thing');
	({ unmount } = view);
};
const press = (button = 0) =>
	fireEvent.pointerDown(el, { button, pointerId: 1, clientX: 0, clientY: 0 });
const move = (clientX: number, keys = {}) =>
	fireEvent.pointerMove(el, { pointerId: 1, clientX, clientY: 0, ...keys });
const last = () => calls.onChange.mock.lastCall![0];

beforeEach(() => {
	vi.clearAllMocks();
	Element.prototype.setPointerCapture = () => undefined;
});

it('moves on the grid, or by single px with Alt, even when Alt is pressed without moving', () => {
	show();
	press();
	fireEvent.keyDown(window, { key: 'Alt', altKey: true });
	expect(calls.onChange).not.toHaveBeenCalled();
	move(50);
	expect(last()).toMatchObject({ rect: { x: 24 }, at: { free: false } });
	fireEvent.keyDown(window, { key: 'Alt', altKey: true });
	expect(last()).toMatchObject({ rect: { x: 25 }, at: { free: true } });
	fireEvent.keyDown(window, { key: 'a' });
	expect(calls.onChange).toHaveBeenCalledTimes(2);
	fireEvent.keyUp(window, { key: 'Alt' });
	expect(last()).toMatchObject({ rect: { x: 24 } });
});

it('Escape puts it back, and does not reach the rest of the Studio', () => {
	const studio = vi.fn();
	window.addEventListener('keydown', studio);
	show();
	press();
	move(50);
	fireEvent.keyDown(window, { key: 'Escape' });
	expect(calls.onCancel).toHaveBeenCalledExactlyOnceWith({ commit: false });
	expect(studio).not.toHaveBeenCalled();
	expect(el.dataset.action).toBe('');
	fireEvent.pointerUp(el, { pointerId: 1, clientX: 50, clientY: 0 });
	expect(calls.onCommit).not.toHaveBeenCalled();
	fireEvent.keyDown(window, { key: 'Escape' });
	expect(studio).toHaveBeenCalledOnce();
	window.removeEventListener('keydown', studio);
});

it('Escape before moving has nothing to put back', () => {
	show();
	press();
	fireEvent.keyDown(window, { key: 'Escape' });
	expect(calls.onCancel).not.toHaveBeenCalled();
});

it('a right-button drag that is escaped opens no menu', () => {
	show();
	press(2);
	move(50);
	fireEvent.keyDown(window, { key: 'Escape' });
	fireEvent.pointerUp(el, { button: 2, pointerId: 1, clientX: 50, clientY: 0 });
	expect(calls.onSuppressContextMenu).toHaveBeenCalledOnce();
});

it('in the layout reports how far the ghost is, and changes nothing if interrupted', () => {
	show(false);
	press();
	move(50, { shiftKey: true });
	expect(calls.onDragOver).toHaveBeenLastCalledWith({
		id: 'w',
		x: 50,
		y: 0,
		dx: 25,
		dy: 0,
		free: false,
		share: true
	});
	fireEvent.pointerCancel(el, { pointerId: 1 });
	expect(calls.onCancel).toHaveBeenCalledExactlyOnceWith({ commit: false });
});

it('stops listening for keys when it goes away', () => {
	show();
	press();
	move(50);
	unmount();
	fireEvent.keyDown(window, { key: 'Escape' });
	expect(calls.onCancel).not.toHaveBeenCalled();
});

it('lets go when edit mode ends mid-drag', () => {
	const view = render(<Thing />);
	el = view.getByTestId('thing');
	press();
	move(80);
	view.rerender(<Thing editMode={false} />);
	expect(calls.onCancel).toHaveBeenCalledWith({ commit: true });
	expect(el).toHaveAttribute('data-action', '');
	const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
	window.dispatchEvent(escape);
	expect(escape.defaultPrevented).toBe(false); // its keys are free again
});
