import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import PaletteSection from './PaletteSection';

afterEach(() => {
	localStorage.clear();
	vi.restoreAllMocks();
});
const section = (searching = false) => (
	<PaletteSection id="meters" label="Meters" searching={searching} setup="Setup">
		Items
	</PaletteSection>
);
const saved = () => JSON.parse(localStorage.getItem('widgetsack.palette.collapsed')!);
it('remembers folded sections across remounts, and opens them all while searching', () => {
	localStorage.setItem('widgetsack.palette.collapsed', JSON.stringify(['other']));
	let view = render(section());
	expect(screen.getByText(/Items/)).toBeVisible();
	fireEvent.click(screen.getByRole('button', { name: 'Meters section' }));
	expect(screen.queryByText(/Items/)).toBeNull();
	expect(saved()).toEqual(['other', 'meters']);
	view.unmount();
	view = render(section());
	expect(screen.getByRole('button', { name: 'Meters section' })).toHaveAttribute(
		'aria-expanded',
		'false'
	);
	view.rerender(section(true));
	expect(screen.getByRole('heading', { name: 'Meters' })).toBeVisible();
	expect(screen.getByText(/Items/)).toBeVisible();
	view.rerender(section());
	expect(screen.queryByText(/Items/)).toBeNull();
	fireEvent.click(screen.getByRole('button', { name: 'Meters section' }));
	expect(saved()).toEqual(['other']);
});
it('remembers a section that starts folded once it is opened', () => {
	const folded = () =>
		render(
			<PaletteSection id="t" label="Templates" folded>
				Items
			</PaletteSection>
		);
	const view = folded();
	expect(screen.queryByText('Items')).toBeNull();
	fireEvent.click(screen.getByRole('button', { name: 'Templates section' }));
	view.unmount();
	folded();
	expect(screen.getByText('Items')).toBeVisible();
});
it('opens, takes focus and reports back when asked to reveal itself', () => {
	const onReveal = vi.fn();
	render(
		<PaletteSection id="t" label="Templates" folded onReveal={onReveal}>
			Items
		</PaletteSection>
	);
	expect(screen.getByText('Items')).toBeVisible();
	expect(screen.getByRole('button', { name: 'Templates section' })).toHaveFocus();
	expect(onReveal).toHaveBeenCalledOnce();
});
it.each(['broken', '{}', '[1,"other"]'])('ignores malformed preference data: %s', (value) => {
	localStorage.setItem('widgetsack.palette.collapsed', value);
	render(
		<PaletteSection id="x" label="Other" tiles>
			Item
		</PaletteSection>
	);
	expect(screen.getByText('Item')).toBeVisible();
});
it('keeps the catalog usable when preference storage is unavailable', () => {
	vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
		throw new Error('Unavailable');
	});
	vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
		throw new Error('Unavailable');
	});
	render(section());
	fireEvent.click(screen.getByRole('button', { name: 'Meters section' }));
	expect(screen.queryByText(/Items/)).toBeNull();
});
