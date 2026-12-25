import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import MonitorPicker from './MonitorPicker';

const option = (key: string) => ({
	key,
	label: `${key} · 1920×1080`,
	name: key,
	w: 1920,
	h: 1080,
	desk: { x: 0, y: 0, w: 1920, h: 1080 },
	at: { x: 0, y: 0 }
});

it('is there to choose from two or more', () => {
	const onChange = vi.fn();
	const { rerender, container } = render(
		<MonitorPicker value="Desk" monitors={[option('Desk')]} onChange={onChange} />
	);
	expect(container.innerHTML).toBe('');
	rerender(
		<MonitorPicker value="Desk" monitors={[option('Desk'), option('TV')]} onChange={onChange} />
	);
	fireEvent.click(screen.getByRole('combobox', { name: 'Monitor' }));
	fireEvent.click(screen.getByRole('option', { name: 'TV · 1920×1080' }));
	expect(onChange).toHaveBeenCalledWith('TV');
});
