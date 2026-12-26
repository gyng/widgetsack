import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import LauncherHost from './LauncherHost';

const invoke = vi.hoisted(() => vi.fn<(command: string, args?: unknown) => Promise<unknown>>());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

const ICON = 'data:image/png;base64,AA==';
beforeEach(() => {
	invoke.mockReset();
	invoke.mockResolvedValue(ICON);
});
const images = (root: HTMLElement) => root.querySelectorAll('img').length;

it('opens what is pressed, and asks for each icon once', async () => {
	const onControl = vi.fn();
	const items = [
		{ id: 'a', name: 'Files', target: 'explorer' },
		{ id: 'b', name: '', target: 'https://example.com' },
		{ id: 'c', name: 'Empty', target: '' }
	];
	const { container } = render(<LauncherHost items={items} onControl={onControl} />);
	await waitFor(() => expect(images(container)).toBe(1));
	const other = render(<LauncherHost items={items.slice(0, 1)} />);
	await waitFor(() => expect(images(other.container)).toBe(1));
	expect(invoke.mock.calls.filter(([, args]) => JSON.stringify(args).includes('explorer'))).toEqual(
		[['app_icon', { target: 'explorer' }]]
	);
	expect(JSON.stringify(invoke.mock.calls)).not.toContain('example.com');

	fireEvent.click(screen.getByRole('button', { name: 'Open example.com' }));
	expect(onControl).toHaveBeenCalledExactlyOnceWith({
		domain: 'open',
		service: 'target',
		data: { target: 'https://example.com' }
	});
	expect(screen.getByRole('button', { name: 'Open Empty' })).toBeDisabled();
});

it('shows a letter for an app without an icon', async () => {
	invoke.mockRejectedValue('gone');
	render(<LauncherHost items={[{ target: 'C:\\old.exe' }]} labels={false} cols={3} size={4} />);
	const button = screen.getByRole('button', { name: 'Open old' });
	await waitFor(() => expect(button.querySelector('[data-loading]')).toBeNull());
	expect(button).toHaveTextContent(/^O$/);
	expect(button).toHaveAttribute('title', 'old');
	expect(button.parentElement).toHaveStyle({ '--launcher-icon': '16px' });
	fireEvent.click(button);

	invoke.mockResolvedValue(ICON);
	const again = render(<LauncherHost items={[{ target: 'C:\\old.exe' }]} />);
	await waitFor(() => expect(images(again.container)).toBe(1));
});

it('says how to start, except in the picture of the Add list', () => {
	const { rerender } = render(<LauncherHost items={[]} />);
	expect(screen.getByText(/Choose apps/)).toBeVisible();
	rerender(<LauncherHost items={[]} previewMode />);
	expect(screen.getAllByRole('button')).toHaveLength(4);
});

it('drops an icon that comes after it is gone', async () => {
	let found = (_icon: string) => {};
	invoke.mockReturnValue(new Promise((resolve) => (found = resolve)));
	render(<LauncherHost items={[{ target: 'slow' }]} />).unmount();
	await act(async () => found(ICON));
});
