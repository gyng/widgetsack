import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import ThemePreview from './ThemePreview';

vi.mock('./shader/TraceLayer', () => ({
	default: ({ kind }: { kind: string }) => <i data-testid="shader">{kind}</i>
}));

describe('ThemePreview', () => {
	it('renders representative meters in cells', () => {
		const { container, getByText } = render(<ThemePreview />);
		// one cell per seeded widget
		expect(container.querySelectorAll('.st-preview-cell').length).toBe(6);
		// the button meter renders its label — a stable, non-time-dependent assertion
		expect(getByText('Tap')).toBeTruthy();
	});

	it('draws a shader theme with its shader', async () => {
		const { findByTestId } = render(
			<ThemePreview gpu={{ kind: 'scope', limits: { fps: 30, scale: 0.75 } }} />
		);
		expect(await findByTestId('shader')).toHaveTextContent('scope');
	});
});
