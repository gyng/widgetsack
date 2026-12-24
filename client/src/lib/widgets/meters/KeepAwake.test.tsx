import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import KeepAwake from './KeepAwake';

it('is one switch that names itself and its state', () => {
	const onToggle = vi.fn();
	const { rerender } = render(<KeepAwake onToggle={onToggle} />);
	const button = screen.getByRole('switch', { name: 'Keep awake: Off' });
	expect(button).not.toBeChecked();
	fireEvent.click(button);
	expect(onToggle).toHaveBeenCalledOnce();
	rerender(<KeepAwake label="Coffee" on state="Until 15:30" color="red" />);
	expect(screen.getByRole('switch', { name: 'Coffee: Until 15:30' })).toBeChecked();
	expect(button.style.getPropertyValue('--ka-accent')).toBe('red');
});
