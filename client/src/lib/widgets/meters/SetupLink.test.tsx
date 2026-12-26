import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SetupContext } from '../setupContext';
import SetupLink from './SetupLink';

it('leads to the page of the plugin on the desktop', () => {
	const open = vi.fn();
	render(
		<SetupContext.Provider value={open}>
			<SetupLink plugin="rss">Add a feed</SetupLink>
		</SetupContext.Provider>
	);
	fireEvent.click(screen.getByRole('button', { name: 'Add a feed' }));
	expect(open).toHaveBeenCalledWith('rss');
});

it('is only text where the plugin is not the place to go', () => {
	render(
		<SetupContext.Provider value={vi.fn()}>
			<SetupLink>Choose the place again</SetupLink>
		</SetupContext.Provider>
	);
	expect(screen.queryByRole('button')).toBeNull();
});

it('is only text in Studio, where a click selects the widget', () => {
	render(<SetupLink plugin="rss">Add a feed</SetupLink>);
	expect(screen.getByText('Add a feed')).toBeInTheDocument();
	expect(screen.queryByRole('button')).toBeNull();
});
