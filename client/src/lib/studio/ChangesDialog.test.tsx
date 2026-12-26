import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { initialEditorState } from '../core/editorReducer';
import { container, type MonitorLayout } from '../core/layoutTree';
import type { EditorState } from '../widgets/canvas/types';
import ChangesDialog from './ChangesDialog';

const desk = (...labels: string[]): MonitorLayout => ({
	root: container('r', 'col', []),
	floating: labels.map((label) => ({
		id: label,
		unit: { id: label, type: 'text', rect: { x: 0, y: 0, w: 1, h: 1 }, config: { label } }
	}))
});
const saved = { monitor: desk('Old'), library: undefined, theme: '', themeLock: true, tokens: {} };
const state = (over: Partial<EditorState> = {}): EditorState => ({
	...initialEditorState(true, desk()),
	monitor: desk('New'),
	library: undefined,
	selectedTheme: '',
	themeLock: true,
	tokenOverrides: {},
	savedBaseline: saved,
	...over
});
const monitor = (key: string, label: string) => ({ key, label }) as never;
const props = () => ({
	open: 'a',
	monitors: [monitor('a', 'Main screen')],
	revert: false,
	onClose: vi.fn(),
	onSave: vi.fn(),
	onDiscard: vi.fn()
});

it('lists what was changed, and keeps it when asked to', () => {
	const p = props();
	render(<ChangesDialog {...p} state={state()} />);
	const rows = screen.getAllByRole('listitem').map((row) => row.textContent);
	expect(rows).toEqual(['NewAdded', 'OldRemoved']);
	expect(screen.queryByText('Main screen')).toBeNull(); // the only one
	fireEvent.click(screen.getByRole('button', { name: 'Keep changes' }));
	fireEvent.click(screen.getByRole('button', { name: 'Close' }));
	expect(p.onSave).toHaveBeenCalledOnce();
	expect(p.onClose).toHaveBeenCalledOnce();
});

it('names the monitors, also one that is not connected, and discards when asked to', () => {
	const p = { ...props(), revert: true };
	const now = state({ others: { gone: desk('There') }, selectedTheme: 'x' });
	render(<ChangesDialog {...p} state={now} />);
	const dialog = screen.getByRole('dialog', { name: 'Discard all these changes?' });
	for (const place of ['Main screen', 'gone', 'All monitors'])
		expect(within(dialog).getByText(place)).toBeInTheDocument();
	fireEvent.click(within(dialog).getByRole('button', { name: 'Discard changes' }));
	expect(p.onDiscard).toHaveBeenCalledOnce();
});

it('has nothing to list before a layout has loaded', () => {
	render(<ChangesDialog {...props()} state={state({ savedBaseline: null })} />);
	expect(screen.queryByRole('listitem')).toBeNull();
});
