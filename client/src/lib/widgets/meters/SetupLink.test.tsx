import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SetupContext, WidgetIdContext } from '../setupContext';
import SetupLink from './SetupLink';

it('leads to the page of the plugin on the desktop', () => {
	const open = vi.fn();
	render(
		<SetupContext.Provider value={open}>
			<SetupLink plugin="rss">Add a feed</SetupLink>
		</SetupContext.Provider>
	);
	fireEvent.click(screen.getByRole('button', { name: 'Add a feed' }));
	expect(open).toHaveBeenCalledWith({ plugin: 'rss' });
});

it('leads to the properties of the widget where no plugin is the place to go', () => {
	const open = vi.fn();
	render(
		<SetupContext.Provider value={open}>
			<WidgetIdContext.Provider value="weather-1">
				<SetupLink>Choose the place again</SetupLink>
			</WidgetIdContext.Provider>
		</SetupContext.Provider>
	);
	fireEvent.click(screen.getByRole('button', { name: 'Choose the place again' }));
	expect(open).toHaveBeenCalledWith({ widget: 'weather-1' });
});

it('is only text outside a widget', () => {
	render(
		<SetupContext.Provider value={vi.fn()}>
			<SetupLink>Choose apps</SetupLink>
		</SetupContext.Provider>
	);
	expect(screen.queryByRole('button')).toBeNull();
});

it('is only text in Studio, where a click selects the widget', () => {
	render(<SetupLink plugin="rss">Add a feed</SetupLink>);
	expect(screen.getByText('Add a feed')).toBeInTheDocument();
	expect(screen.queryByRole('button')).toBeNull();
});
