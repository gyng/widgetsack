import { fireEvent, render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import CatalogEntryButton from './CatalogEntryButton';

it('offers the same preview on pointer and focus, dismisses it, and keeps activation separate', () => {
	const showPreview = vi.fn(),
		hidePreview = vi.fn(),
		onActivate = vi.fn();
	const spec = { label: 'Network', desc: 'Download and upload', hint: 'Click to preview' };
	const view = render(
		<div className="catalog-entry">
			<CatalogEntryButton
				spec={spec}
				ariaLabel="Network"
				showPreview={showPreview}
				hidePreview={hidePreview}
				onActivate={onActivate}
			/>
		</div>
	);
	const button = view.getByRole('button', { name: 'Network' });
	expect(button).not.toHaveAttribute('title');
	fireEvent.mouseEnter(button);
	expect(showPreview).toHaveBeenCalledWith(spec, button.parentElement);
	fireEvent.mouseLeave(button);
	expect(hidePreview).toHaveBeenCalledOnce();
	fireEvent.focus(button);
	expect(showPreview).toHaveBeenCalledTimes(2);
	fireEvent.keyDown(button, { key: 'Enter' });
	expect(hidePreview).toHaveBeenCalledOnce();
	fireEvent.keyDown(button, { key: 'Escape' });
	expect(hidePreview).toHaveBeenCalledTimes(2);
	expect(onActivate).not.toHaveBeenCalled();
	fireEvent.blur(button);
	fireEvent.click(button);
	expect(onActivate).toHaveBeenCalledOnce();
	expect(hidePreview).toHaveBeenCalledTimes(4);
});

it('opens the row actions under the row, and shows a sample above it', () => {
	const view = render(
		<CatalogEntryButton
			spec={{ label: 'Network', hint: 'Click to add' }}
			ariaLabel="Network"
			sample={<i>Sample</i>}
			more={<button type="button">Rename</button>}
			showPreview={vi.fn()}
			hidePreview={vi.fn()}
			onActivate={vi.fn()}
		/>
	);
	expect(view.getByText('Sample')).toBeVisible();
	const more = view.getByRole('button', { name: 'More actions for Network' });
	expect(more).toHaveAttribute('aria-expanded', 'false');
	fireEvent.click(more);
	expect(view.getByRole('group', { name: 'Network actions' })).toContainElement(
		view.getByRole('button', { name: 'Rename' })
	);
	fireEvent.click(more);
	expect(view.queryByRole('group')).toBeNull();
});
