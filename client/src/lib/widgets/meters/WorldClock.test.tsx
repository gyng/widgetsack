import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import WorldClock from './WorldClock';

it('shows each place with its time, and says which it does not know', () => {
	render(<WorldClock places="Tokyo, Atlantis" />);
	const [tokyo, atlantis] = screen.getAllByRole('listitem');
	expect(tokyo).toHaveTextContent(/^Tokyo.* h\d\d:\d\d$|^TokyoSame time\d\d:\d\d$/);
	expect(atlantis).toHaveTextContent('AtlantisUnknown place');
});

it('can leave out the difference, and asks for a place without any', () => {
	const { rerender } = render(<WorldClock places="Tokyo" showOffset={false} />);
	expect(screen.getByRole('listitem')).toHaveTextContent(/^Tokyo\d\d:\d\d$/);
	rerender(<WorldClock />);
	expect(screen.getByText('Name some cities in the settings.')).toBeVisible();
});
