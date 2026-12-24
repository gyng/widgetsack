import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import ThemeEditorDialog from './ThemeEditorDialog';

vi.mock('../../widgets/CssEditor', () => ({
	default: (props: { value: string; ariaLabel: string; onChange: (value: string) => void }) => (
		<textarea
			aria-label={props.ariaLabel}
			value={props.value}
			onChange={(e) => props.onChange(e.currentTarget.value)}
		/>
	)
}));

it('starts on the name, edits both fields, keeps Tab inside, and closes on Escape', () => {
	const p = {
		name: 'mine',
		css: ':root {}',
		onName: vi.fn(),
		onCss: vi.fn(),
		onSave: vi.fn(),
		onPreview: vi.fn(),
		tryEffect: vi.fn(async () => ({ refused: '' })),
		onClose: vi.fn()
	};
	render(<ThemeEditorDialog {...p} />);
	const dialog = screen.getByRole('dialog', { name: 'Theme editor' });
	const name = screen.getByLabelText('Name');
	expect(name).toHaveFocus();
	fireEvent.change(name, { target: { value: 'yours' } });
	expect(p.onName).toHaveBeenCalledWith('yours');
	fireEvent.change(screen.getByLabelText('theme css'), { target: { value: 'a{}' } });
	expect(p.onCss).toHaveBeenCalledWith('a{}');
	fireEvent.click(screen.getByRole('button', { name: 'Save and apply' }));
	expect(p.onSave).toHaveBeenCalledOnce();

	const cancel = screen.getByRole('button', { name: 'Cancel' });
	cancel.focus();
	fireEvent.keyDown(dialog, { key: 'Tab' });
	expect(name).toHaveFocus();
	fireEvent.click(cancel);
	fireEvent.keyDown(dialog, { key: 'Escape' });
	expect(p.onClose).toHaveBeenCalledTimes(2);
});

it('leaves an Escape the code editor used to it', () => {
	const none = vi.fn();
	const onClose = vi.fn();
	const p = { name: '', css: '', onName: none, onCss: none, onSave: none, onPreview: none };
	render(<ThemeEditorDialog {...p} tryEffect={none} onClose={onClose} />);
	const code = screen.getByLabelText('theme css');
	code.addEventListener('keydown', (e) => e.preventDefault(), { once: true });
	fireEvent.keyDown(code, { key: 'Escape' });
	expect(onClose).not.toHaveBeenCalled();
	fireEvent.keyDown(code, { key: 'Escape' });
	expect(onClose).toHaveBeenCalledOnce();
});
