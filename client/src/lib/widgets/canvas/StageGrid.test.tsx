import { fireEvent, render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import StageGrid from './StageGrid';

it('lights the crosses under the pointer, and stops when it goes away', () => {
	const view = render(
		<div data-testid="world">
			<StageGrid />
		</div>
	);
	const world = view.getByTestId('world');
	const grid = world.querySelector<HTMLElement>('.stage-grid')!;
	fireEvent.pointerMove(world, { clientX: 60, clientY: 30 });
	expect(grid.style.getPropertyValue('--px')).toBe(''); // no size: the theme hides it
	vi.spyOn(grid, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 10, 200, 100));
	fireEvent.pointerMove(world, { clientX: 60, clientY: 30 });
	expect(grid.style.getPropertyValue('--px')).toBe('25%');
	expect(grid.style.getPropertyValue('--py')).toBe('20%');
	const removed = vi.spyOn(world, 'removeEventListener');
	view.unmount();
	expect(removed).toHaveBeenCalledWith('pointermove', expect.any(Function));
});
