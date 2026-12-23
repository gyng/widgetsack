import { render, screen, fireEvent } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import DesignPresets from './DesignPresets';

it('previews style and density choices, preserves overrides, and applies the selection together', () => {
	const onApply = vi.fn();
	render(
		<DesignPresets
			values={{ '--np-text-body': '22px', '--np-accent': 'orange' }}
			onApply={onApply}
		/>
	);
	for (const name of ['Soft', 'Instrument', 'Transparent']) {
		fireEvent.click(screen.getByRole('combobox', { name: 'Design style' }));
		fireEvent.click(screen.getByText(name, { selector: '.np-select-opt-label' }));
	}
	for (const name of ['Compact', 'Comfortable', 'Large']) {
		fireEvent.click(screen.getByRole('combobox', { name: 'Design density' }));
		fireEvent.click(screen.getByText(name, { selector: '.np-select-opt-label' }));
	}
	fireEvent.click(screen.getByRole('button', { name: 'Apply design preset' }));
	expect(onApply).toHaveBeenLastCalledWith(
		expect.objectContaining({
			'--np-text-body': '22px',
			'--np-design-style': 'transparent',
			'--np-design-density': 'large'
		})
	);
	fireEvent.click(screen.getByRole('checkbox', { name: 'Replace matching token overrides' }));
	fireEvent.click(screen.getByRole('button', { name: 'Apply design preset' }));
	expect(onApply).toHaveBeenLastCalledWith(
		expect.objectContaining({ '--np-text-body': '20px', '--np-accent': 'orange' })
	);
});

it('applies presentation, style and density in a single callback', () => {
	const onApply = vi.fn();
	const onApplyPresentation = vi.fn();
	const view = render(
		<DesignPresets values={{}} onApply={onApply} onApplyPresentation={onApplyPresentation} />
	);
	for (const mode of ['Minimal', 'Detailed', 'Compact']) {
		const choice = view.getByRole('combobox', { name: 'Widget presentation' });
		fireEvent.click(choice);
		fireEvent.click(screen.getByText(mode, { selector: '.np-select-opt-label' }));
		expect(choice).toHaveTextContent(mode);
		fireEvent.click(view.getByRole('button', { name: 'Apply design preset' }));
		expect(onApplyPresentation).toHaveBeenLastCalledWith(
			mode.toLowerCase(),
			expect.objectContaining({ '--np-design-density': 'large' })
		);
	}
	expect(onApply).not.toHaveBeenCalled();
});
