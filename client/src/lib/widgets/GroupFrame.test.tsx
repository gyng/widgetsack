import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import GroupFrame, { partAt } from './GroupFrame';

// happy-dom doesn't implement pointer capture; stub it so begin()'s setPointerCapture won't throw.
beforeAll(() => {
	Element.prototype.setPointerCapture = () => undefined;
});

const rect = { x: 10, y: 20, w: 100, h: 60 };
const box = (el: HTMLElement) => el.querySelector('[data-id="grp-1"]') as HTMLElement;
const overlay = (el: HTMLElement) => el.querySelector('.drag-overlay') as HTMLElement;

describe('GroupFrame', () => {
	it('renders its children inside one measurable, .widget-styled group box', () => {
		const { container, getByText } = render(
			<GroupFrame id="grp-1" rect={rect} defId="dashboard-work">
				<span>inner</span>
			</GroupFrame>
		);
		expect(getByText('inner')).toBeTruthy();
		const b = box(container);
		expect(b.classList.contains('widget')).toBe(true);
		expect(b.classList.contains('floating-group')).toBe(true);
		expect(b.style.left).toBe('10px');
		expect(b.style.width).toBe('100px');
		expect(b).toHaveAttribute('data-def', 'dashboard-work');
	});

	it('drags the whole group as one unit — move fires onChange(id), commit on release', () => {
		const onChange = vi.fn();
		const onCommit = vi.fn();
		const onSelect = vi.fn();
		const { container } = render(
			<GroupFrame
				id="grp-1"
				rect={rect}
				editMode
				selected
				onChange={onChange}
				onCommit={onCommit}
				onSelect={onSelect}
			/>
		);
		const ov = overlay(container);
		fireEvent.pointerDown(ov, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
		expect(onSelect).not.toHaveBeenCalled(); // deferred → a multi-selection survives the press
		fireEvent.pointerMove(ov, { pointerId: 1, clientX: 40, clientY: 10 }); // past DRAG_SLOP
		expect(onChange).toHaveBeenCalled();
		const arg = onChange.mock.calls.at(-1)?.[0] as { id: string; rect: { x: number } };
		expect(arg.id).toBe('grp-1');
		expect(arg.rect.x).toBeGreaterThan(rect.x); // moved right
		fireEvent.pointerUp(ov, { pointerId: 1, clientX: 40, clientY: 10 });
		expect(onCommit).toHaveBeenCalled();
		expect(onSelect).not.toHaveBeenCalled(); // a real drag never re-selects
	});

	it('resizes via a handle — collapses selection on press, then onChange fires', () => {
		const onSelect = vi.fn();
		const onChange = vi.fn();
		const { container } = render(
			<GroupFrame
				id="grp-1"
				rect={rect}
				editMode
				selected
				onSelect={onSelect}
				onChange={onChange}
			/>
		);
		const handle = container.querySelector('.handle.se') as HTMLElement;
		fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 110, clientY: 80 });
		expect(onSelect).toHaveBeenCalledWith({ id: 'grp-1' }); // resize selects immediately (single unit)
		fireEvent.pointerMove(handle, { pointerId: 1, clientX: 140, clientY: 110 });
		expect(onChange).toHaveBeenCalled();
	});

	it('renders no edit overlay when not in edit mode (passive overlay)', () => {
		const { container } = render(<GroupFrame id="grp-1" rect={rect} />);
		expect(container.querySelector('.drag-overlay')).toBeNull();
		expect(container.querySelector('.handle')).toBeNull();
	});

	it('is one tab stop, selected with Enter or Space', () => {
		const onSelect = vi.fn();
		const props = { id: 'grp-1', rect, editMode: true, onSelect };
		const { container, rerender } = render(<GroupFrame {...props} />);
		const stops = () => container.querySelectorAll('button:not([tabindex="-1"])').length;
		expect(stops()).toBe(1);
		fireEvent.keyDown(overlay(container), { key: 'a' });
		expect(onSelect).not.toHaveBeenCalled();
		fireEvent.keyDown(overlay(container), { key: 'Enter' });
		fireEvent.keyDown(overlay(container), { key: ' ' });
		expect(onSelect).toHaveBeenCalledTimes(2);
		rerender(<GroupFrame {...props} selected />);
		expect(stops()).toBe(9);
	});

	it('context menu in edit mode selects the group then opens the menu at the cursor', () => {
		const onSelect = vi.fn();
		const onContextMenu = vi.fn();
		const { container } = render(
			<GroupFrame
				id="grp-1"
				rect={rect}
				editMode
				onSelect={onSelect}
				onContextMenu={onContextMenu}
			/>
		);
		fireEvent.contextMenu(box(container), { button: 2, clientX: 33, clientY: 44 });
		expect(onSelect).toHaveBeenCalledWith({ id: 'grp-1' });
		expect(onContextMenu).toHaveBeenCalledWith({ id: 'grp-1', x: 33, y: 44 });
	});

	it('context menu does nothing outside edit mode (passive overlay)', () => {
		const onContextMenu = vi.fn();
		const { container } = render(
			<GroupFrame id="grp-1" rect={rect} onContextMenu={onContextMenu} />
		);
		fireEvent.contextMenu(box(container));
		expect(onContextMenu).not.toHaveBeenCalled();
	});

	it('suppresses the context menu (and skips selection) when suppressContextMenu() is true', () => {
		const onSelect = vi.fn();
		const onContextMenu = vi.fn();
		const { container } = render(
			<GroupFrame
				id="grp-1"
				rect={rect}
				editMode
				onSelect={onSelect}
				onContextMenu={onContextMenu}
				suppressContextMenu={() => true}
			/>
		);
		fireEvent.contextMenu(box(container));
		expect(onSelect).not.toHaveBeenCalled();
		expect(onContextMenu).not.toHaveBeenCalled();
	});

	it('applies multi / highlighted modifier classes', () => {
		const { container } = render(
			<GroupFrame id="grp-1" rect={rect} editMode selected multi highlighted name="My Group" />
		);
		const b = box(container);
		expect(b.classList.contains('editable')).toBe(true);
		expect(b.classList.contains('selected')).toBe(true);
		expect(b.classList.contains('multi-member')).toBe(true);
		expect(b.classList.contains('hl')).toBe(true);
		// The move overlay uses the provided name in its aria-label.
		expect(overlay(container).getAttribute('aria-label')).toBe('Move My Group widget');
	});

	it('adds the .active class while a drag is in progress', () => {
		const { container } = render(<GroupFrame id="grp-1" rect={rect} editMode onChange={vi.fn()} />);
		const ov = overlay(container);
		expect(box(container).classList.contains('active')).toBe(false);
		fireEvent.pointerDown(ov, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
		expect(box(container).classList.contains('active')).toBe(true);
		fireEvent.pointerUp(ov, { pointerId: 1, clientX: 10, clientY: 10 });
		expect(box(container).classList.contains('active')).toBe(false);
	});

	it('fires onHover with the id on enter and null on leave', () => {
		const onHover = vi.fn();
		const { container } = render(<GroupFrame id="grp-1" rect={rect} onHover={onHover} />);
		fireEvent.mouseEnter(box(container));
		expect(onHover).toHaveBeenLastCalledWith('grp-1');
		fireEvent.mouseLeave(box(container));
		expect(onHover).toHaveBeenLastCalledWith(null);
	});
});

it('finishes an interrupted group drag once and clears its active state', () => {
	const onCancel = vi.fn();
	const { container } = render(
		<GroupFrame id="grp-1" rect={rect} editMode selected onCancel={onCancel} />
	);
	const target = overlay(container);
	fireEvent.pointerDown(target, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
	fireEvent.pointerMove(target, { pointerId: 1, clientX: 40, clientY: 10 });
	fireEvent.pointerCancel(target, { pointerId: 1 });
	fireEvent.lostPointerCapture(target, { pointerId: 1 });
	expect(onCancel).toHaveBeenCalledExactlyOnceWith({ commit: true });
	expect(box(container).classList.contains('active')).toBe(false);
});

describe('opening a group', () => {
	it('is a double-click, with the part under the pointer, or Enter once it is selected', () => {
		const onOpen = vi.fn();
		const onSelect = vi.fn();
		const frame = (selected: boolean) => (
			<GroupFrame
				id="grp-1"
				rect={rect}
				editMode
				selected={selected}
				onOpen={onOpen}
				onSelect={onSelect}
			>
				<div data-id="grp-1/box/clock">
					<b>08:00</b>
				</div>
			</GroupFrame>
		);
		const { container, getByText, rerender } = render(frame(false));
		document.elementsFromPoint = () => [overlay(container), getByText('08:00')];
		fireEvent.doubleClick(overlay(container));
		expect(onOpen).toHaveBeenLastCalledWith('grp-1', 'box');
		fireEvent.keyDown(overlay(container), { key: 'Enter' });
		expect(onOpen).toHaveBeenCalledTimes(1);
		expect(onSelect).toHaveBeenCalledTimes(1);
		rerender(frame(true));
		fireEvent.keyDown(overlay(container), { key: 'Enter' });
		expect(onOpen).toHaveBeenLastCalledWith('grp-1');
		fireEvent.keyDown(overlay(container), { key: ' ' });
		expect(onSelect).toHaveBeenCalledTimes(2);
	});

	it('knows no part where there is none', () => {
		const loose = document.createElement('i');
		expect(partAt([loose], 'grp-1')).toBeUndefined();
	});
});
