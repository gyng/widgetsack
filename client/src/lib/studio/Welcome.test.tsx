import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { isWelcomed } from '../widgets/canvas/firstRun';
import Welcome, { useWelcome } from './Welcome';

const { getEditHotkey } = vi.hoisted(() => ({ getEditHotkey: vi.fn() }));
vi.mock('../appUpdate', () => ({ getEditHotkey }));
vi.mock('../widgets/LaunchAtLogin', () => ({ default: () => <p>Login</p> }));

beforeEach(() => {
	localStorage.clear();
	getEditHotkey.mockResolvedValue({ hotkey: 'Ctrl+Alt+W', active: true, error: null });
});

const setup = (isNew = true) => {
	const commitOp = vi.fn();
	const hook = renderHook(({ saved }) => useWelcome(isNew, saved, commitOp, true), {
		initialProps: { saved: false }
	});
	return { ...hook, commitOp };
};

it('shows only to someone with no layout, until they save', () => {
	expect(setup(false).result.current.open).toBe(false);
	const { result, rerender } = setup();
	expect(result.current.open).toBe(true);
	rerender({ saved: true });
	expect(result.current.open).toBe(false);
	expect(isWelcomed()).toBe(true);
	expect(setup().result.current.open).toBe(false);
});

it('puts the picked set in place of the widgets', () => {
	const { result, commitOp } = setup();
	act(() => result.current.pick(result.current.picked));
	// Already there: only fitted to the cells of this monitor.
	expect(commitOp).toHaveBeenCalledOnce();
	expect(commitOp.mock.calls[0][0]().monitor).toMatchObject({ mode: 'grid' });
	commitOp.mockClear();
	const show = () => (
		<Welcome welcome={result.current} onSave={() => undefined} onAgent={() => undefined} />
	);
	const { rerender } = render(show());
	fireEvent.click(screen.getByRole('button', { name: 'Minimal' }));
	rerender(show());
	expect(screen.getByRole('button', { name: 'Minimal' })).toHaveAttribute('aria-pressed', 'true');
	expect(screen.getByRole('status')).toHaveTextContent('Minimal: time, download speed and CPU.');
	const [change] = commitOp.mock.calls[0];
	expect(change().monitor.floating).toHaveLength(1);
	act(() => result.current.pick(result.current.picked)); // brings it back after an undo
	expect(commitOp).toHaveBeenCalledTimes(2);
});

it('names the edit shortcut in use, or none', async () => {
	const { result } = setup();
	const show = () =>
		render(<Welcome welcome={result.current} onSave={() => undefined} onAgent={() => undefined} />);
	const first = show();
	expect(await screen.findByText(/Ctrl\+Alt\+W edits widgets/)).toBeInTheDocument();
	first.unmount();
	getEditHotkey.mockResolvedValue({ hotkey: 'Off', active: false, error: null });
	const off = show();
	await act(async () => undefined);
	expect(screen.queryByText(/edits widgets/)).toBeNull();
	off.unmount();
	getEditHotkey.mockResolvedValue(null); // can't be read: the default
	show();
	await act(async () => undefined);
	expect(screen.getByText(/Ctrl\+Alt\+E edits widgets/)).toBeInTheDocument();
});

it('can be skipped for good', () => {
	const { result } = setup();
	render(<Welcome welcome={result.current} onSave={() => undefined} onAgent={() => undefined} />);
	fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
	expect(isWelcomed()).toBe(true);
	expect(result.current.open).toBe(false);
});
