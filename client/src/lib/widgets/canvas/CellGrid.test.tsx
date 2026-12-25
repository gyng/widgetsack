import { fireEvent, render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { cellsOf } from '../../core/cells';
import CellGrid from './CellGrid';

it('draws a plus wherever cells meet, which glow only around where something goes', () => {
	const cells = cellsOf({ cols: 4, gap: 10 }, { x: 0, y: 0, w: 450, h: 230 });
	const view = render(<CellGrid cells={cells} busy={false} near={null} />);
	const svg = view.container.querySelector('svg')!;
	const pluses = svg.querySelector('path')!.getAttribute('d')!;
	expect(pluses.match(/h/g)).toHaveLength(5 * 3); // 4 by 2 cells, with their outer corners
	// In the middle of the gap between the first cells.
	expect(pluses).toContain('M115 107v16');
	expect(view.container.querySelector('.near')).toBeNull();
	expect(svg).not.toHaveAttribute('data-busy');
	view.rerender(<CellGrid cells={cells} busy near={{ x: 10, y: 10, w: 100, h: 100 }} />);
	expect(svg).toHaveAttribute('data-busy');
	const glow = view.container.querySelector<HTMLElement>('.near')!;
	expect(glow.querySelector('path')).toHaveAttribute('d', pluses);
	expect(glow.style.getPropertyValue('--near-x')).toBe('60px');
});

it('ripples from where something landed, once, and not when it left the grid first', () => {
	const cells = cellsOf({ cols: 4, gap: 10 }, { x: 0, y: 0, w: 450, h: 230 });
	const near = { x: 10, y: 10, w: 100, h: 100 };
	const view = render(<CellGrid cells={cells} busy near={near} />);
	const ripple = () => view.container.querySelector<HTMLElement>('.ripple');
	expect(ripple()).toBeNull();
	view.rerender(<CellGrid cells={cells} busy={false} near={null} />);
	expect(ripple()!.style.getPropertyValue('--near-x')).toBe('60px');
	fireEvent.animationEnd(ripple()!);
	expect(ripple()).toBeNull();
	view.rerender(<CellGrid cells={cells} busy near={near} />);
	view.rerender(<CellGrid cells={cells} busy near={null} />);
	view.rerender(<CellGrid cells={cells} busy={false} near={null} />);
	expect(ripple()).toBeNull();
	// The next one starts its own.
	for (const busy of [true, false, true, false])
		view.rerender(<CellGrid cells={cells} busy={busy} near={busy ? near : null} />);
	expect(ripple()).not.toBeNull();
});
