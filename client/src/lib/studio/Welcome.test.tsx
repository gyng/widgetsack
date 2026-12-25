import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { isWelcomed } from '../widgets/canvas/firstRun';
import { WELCOME_SETS } from '../core/welcome';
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
	const start = vi.fn();
	const hook = renderHook(({ saved, on }) => useWelcome(isNew, saved, commitOp, start, on), {
		initialProps: { saved: false, on: { key: 'one', bare: false } }
	});
	return { ...hook, commitOp, start };
};

it('shows only to someone with no layout, until they save', () => {
	expect(setup(false).result.current.open).toBe(false);
	const { result, rerender } = setup();
	expect(result.current.open).toBe(true);
	rerender({ saved: true, on: { key: 'one', bare: false } });
	expect(result.current.open).toBe(false);
	expect(isWelcomed()).toBe(true);
	expect(setup().result.current.open).toBe(false);
});

it('puts the picked set in place of the widgets', () => {
	const { result, commitOp, start } = setup();
	act(() => result.current.pick(result.current.picked));
	// Already there: only fitted to the cells of this monitor, which is not an edit.
	expect(start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ mode: 'grid' }));
	expect(commitOp).not.toHaveBeenCalled();
	const show = () => (
		<Welcome welcome={result.current} onSave={() => undefined} onAgent={() => undefined} />
	);
	const { rerender } = render(show());
	fireEvent.click(screen.getByRole('button', { name: 'Minimal' }));
	rerender(show());
	expect(screen.getByRole('button', { name: 'Minimal' })).toHaveAttribute('aria-pressed', 'true');
	expect(screen.getByRole('button', { name: 'Minimal' })).toHaveAccessibleDescription(
		'Time, network speed and CPU'
	);
	const [change] = commitOp.mock.calls[0];
	expect(change().monitor.floating).toHaveLength(3);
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

it('puts the set back after a look at another monitor', () => {
	const { result, rerender, start } = setup();
	expect(start).toHaveBeenCalledTimes(1);
	rerender({ saved: false, on: { key: 'two', bare: true } });
	expect(start).toHaveBeenCalledTimes(1);
	rerender({ saved: false, on: { key: 'one', bare: true } });
	expect(start).toHaveBeenCalledTimes(2);
	expect(start.mock.lastCall![0].floating.length).toBeGreaterThan(1);
	const empty = WELCOME_SETS.find((set) => !set.make().floating.length)!;
	act(() => result.current.pick(empty));
	rerender({ saved: false, on: { key: 'one', bare: true } });
	expect(start).toHaveBeenCalledTimes(2); // nothing to put back
	// Saving a desktop that was emptied on purpose leaves it empty.
	rerender({ saved: false, on: { key: 'one', bare: false } });
	act(() => result.current.pick(WELCOME_SETS[1]));
	rerender({ saved: true, on: { key: 'one', bare: true } });
	expect(start).toHaveBeenCalledTimes(2);
});
