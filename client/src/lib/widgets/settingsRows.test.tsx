import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../overlay', () => ({ copyToClipboard: vi.fn() }));

import { copyToClipboard } from '../overlay';
import { CopyLine, PageSection, useOpenSection } from './settingsRows';

describe('CopyLine', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('says Copied for a moment, then shows its value again', async () => {
		vi.mocked(copyToClipboard).mockResolvedValue(true);
		render(<CopyLine id="cpu.total" name="CPU" meta="12%" />);
		const line = screen.getByRole('button', { name: 'Copy sensor id cpu.total' });
		await act(async () => fireEvent.click(line));
		expect(copyToClipboard).toHaveBeenCalledWith('cpu.total');
		expect(line).toHaveTextContent('Copied');
		act(() => {
			vi.advanceTimersByTime(1500);
		});
		expect(line).toHaveTextContent('12%');
	});
});

describe('useOpenSection', () => {
	function Page({ open }: { open: string }) {
		const { root, markClicked, onShown } = useOpenSection(open);
		return (
			<div ref={root} className="st-page">
				<button onClick={onShown}>shown</button>
				<PageSection id="a" title="A" open={open === 'a'} onToggle={() => markClicked('a')}>
					body
				</PageSection>
				<PageSection id="b" title="B" open={open === 'b'}>
					body
				</PageSection>
			</div>
		);
	}

	it('brings a section opened from elsewhere to the top, and leaves a clicked one where it is', () => {
		const scroll = vi
			.spyOn(Element.prototype, 'scrollIntoView')
			.mockImplementation(() => undefined);
		const view = render(<Page open="" />);
		view.rerender(<Page open="gone" />);
		expect(scroll).not.toHaveBeenCalled();
		view.rerender(<Page open="b" />);
		expect(scroll).toHaveBeenLastCalledWith({ block: 'start' });
		expect(scroll.mock.contexts.at(-1)).toHaveAttribute('data-section', 'b');
		// Once more when what it holds is there.
		fireEvent.click(screen.getByText('shown'));
		expect(scroll).toHaveBeenCalledTimes(2);
		fireEvent.click(screen.getByRole('button', { name: 'A' }));
		view.rerender(<Page open="a" />);
		fireEvent.click(screen.getByText('shown'));
		expect(scroll).toHaveBeenCalledTimes(2);
		scroll.mockRestore();
	});
});
