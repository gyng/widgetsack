import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { cellsOf } from '../../core/cells';
import CellGrid from './CellGrid';

it('draws every cell, stronger while something moves', () => {
	const cells = cellsOf({ cols: 4, gap: 10 }, { x: 0, y: 0, w: 450, h: 230 });
	const view = render(<CellGrid cells={cells} busy={false} near={null} />);
	const svg = view.container.querySelector('svg')!;
	expect(svg.querySelector('path')!.getAttribute('d')!.match(/z/g)).toHaveLength(8);
	expect(svg).not.toHaveAttribute('data-busy');
	view.rerender(<CellGrid cells={cells} busy near={{ x: 10, y: 10, w: 100, h: 100 }} />);
	expect(svg).toHaveAttribute('data-busy');
	const glow = view.container.querySelector<HTMLElement>('.near')!;
	expect(glow.style.getPropertyValue('--near-x')).toBe('60px');
});
