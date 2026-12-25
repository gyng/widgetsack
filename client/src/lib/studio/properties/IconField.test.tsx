import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const menuBarImage = vi.hoisted(() => vi.fn());
vi.mock('../../widgets/menuBarImage', () => ({ menuBarImage }));
import IconField from './IconField';

const pick = (files: File[]) =>
	act(
		async () =>
			void fireEvent.change(screen.getByLabelText('icon while on: file'), { target: { files } })
	);
const picture = new File(['x'], 'cup.png', { type: 'image/png' });

it('uploads a picture, and says when it cannot be read', async () => {
	const onChange = vi.fn();
	const view = render(<IconField label="icon while on" value="" onChange={onChange} />);
	const open = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
	fireEvent.click(screen.getByRole('button', { name: 'Upload icon while on' }));
	expect(open).toHaveBeenCalledOnce();
	open.mockRestore();
	await pick([]);
	menuBarImage.mockRejectedValueOnce(new Error("The picture can't be read"));
	await pick([picture]);
	expect(screen.getByText("The picture can't be read")).toBeVisible();
	expect(onChange).not.toHaveBeenCalled();
	menuBarImage.mockResolvedValueOnce({ image: 'data:image/png;base64,AA', tint: true });
	await pick([picture]);
	expect(onChange).toHaveBeenCalledExactlyOnceWith('data:image/png;base64,AA');
	expect(screen.queryByText("The picture can't be read")).toBeNull();
	const shown = () => view.container.querySelector('img')?.getAttribute('src');
	view.rerender(
		<IconField label="icon while on" value="data:image/png;base64,AA" onChange={onChange} />
	);
	expect(shown()).toBe('data:image/png;base64,AA');
	view.rerender(<IconField label="icon while on" value="<svg/>" onChange={onChange} />);
	expect(shown()).toBe('data:image/svg+xml,%3Csvg%2F%3E');
});
