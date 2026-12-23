import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ConnectionStatus } from './settingsFeedback';

it('spells out only the status the plugin row cannot explain', () => {
	const { rerender } = render(<ConnectionStatus raw="connected" />);
	expect(screen.getByText('Connected')).toHaveAttribute('aria-live', 'polite');
	expect(screen.queryByRole('alert')).toBeNull();
	rerender(<ConnectionStatus raw="auth_failed" />);
	expect(screen.getByRole('alert')).toHaveTextContent('Token rejected');
});
