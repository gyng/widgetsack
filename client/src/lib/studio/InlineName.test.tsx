import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import InlineName from './InlineName';

it('commits a changed name once, on Enter or blur, and ignores a blank or unchanged one', () => {
	const onCommit = vi.fn();
	render(<InlineName name="Clock" ariaLabel="Name" onCommit={onCommit} />);
	const field = screen.getByRole('textbox', { name: 'Name' });
	fireEvent.blur(field);
	fireEvent.change(field, { target: { value: '  ' } });
	fireEvent.blur(field);
	expect(onCommit).not.toHaveBeenCalled();
	fireEvent.change(field, { target: { value: 'Wall clock' } });
	field.focus();
	fireEvent.keyDown(field, { key: 'Enter' });
	expect(onCommit).toHaveBeenCalledTimes(1);
	expect(onCommit).toHaveBeenCalledWith('Wall clock');
});

it('puts the name back on Escape', () => {
	const onCommit = vi.fn();
	const onDone = vi.fn();
	render(<InlineName name="Clock" ariaLabel="Name" onCommit={onCommit} onDone={onDone} />);
	const field = screen.getByRole('textbox', { name: 'Name' });
	fireEvent.change(field, { target: { value: 'Other' } });
	fireEvent.keyDown(field, { key: 'Escape' });
	expect(field).toHaveValue('Clock');
	expect(onDone).toHaveBeenCalledOnce();
	expect(onCommit).not.toHaveBeenCalled();
});
