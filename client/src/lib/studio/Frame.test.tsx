import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const update = vi.hoisted(() => ({ badge: null as string | null }));
vi.mock('../appUpdate', () => ({ useAppUpdate: () => null }));
vi.mock('../core/updateNotice', () => ({ updateBadge: () => update.badge }));

import type { LayoutMode } from '../core/layoutTree';
import { SECTIONS } from '../widgets/canvas/studioSections';
import { Banner, BottomBar, StudioNav, TopBar, type StageControls } from './Frame';

afterEach(() => {
	update.badge = null;
});

const top = (over: Partial<Parameters<typeof TopBar>[0]> = {}) => ({
	dev: false,
	version: null,
	onLanguage: vi.fn(),
	window: { minimize: vi.fn(), toggleMaximize: vi.fn(), close: vi.fn() },
	...over
});

describe('TopBar', () => {
	it('controls the window, and marks an extra copy', () => {
		const props = top({ dev: true });
		const { rerender } = render(<TopBar {...props} />);
		for (const name of ['Minimize', 'Maximize or restore', 'Close'])
			fireEvent.click(screen.getByRole('button', { name }));
		expect(props.window.minimize).toHaveBeenCalledOnce();
		expect(props.window.toggleMaximize).toHaveBeenCalledOnce();
		expect(props.window.close).toHaveBeenCalledOnce();
		expect(screen.getByText('dev')).toBeVisible();
		expect(screen.queryByText(/^v/)).toBeNull();
		rerender(<TopBar {...props} version="1.2.3" />);
		expect(screen.getByText('v1.2.3')).toBeVisible();
	});
});

describe('StudioNav', () => {
	it('marks the current place, reports a choice and shows a waiting update', () => {
		update.badge = '2.0';
		const onSelect = vi.fn();
		render(<StudioNav active="layouts" mcp={<i data-testid="switch" />} onSelect={onSelect} />);
		const nav = screen.getByRole('navigation', { name: 'Studio sections' });
		expect(within(nav).getAllByRole('button')).toHaveLength(SECTIONS.length);
		expect(screen.getByRole('button', { name: 'Layout' })).toHaveAttribute('aria-current', 'page');
		fireEvent.click(screen.getByRole('button', { name: /Settings.*Update 2\.0/ }));
		expect(onSelect).toHaveBeenCalledWith('settings');
		expect(screen.getByTestId('switch').parentElement).toHaveTextContent('MCP');
	});
});

describe('BottomBar', () => {
	const stage = (): StageControls => ({
		canUndo: true,
		canRedo: false,
		undo: vi.fn(),
		redo: vi.fn(),
		zoom: 0.424,
		fit: vi.fn(),
		zoomToContent: vi.fn(),
		selection: false
	});
	const save = { justSaved: false, onSave: vi.fn(), onChanges: vi.fn(), onRevert: vi.fn() };

	it('offers Revert while there are changes, and Save only when they are not saved by themselves', () => {
		const view = render(<BottomBar dirty={false} {...save} />);
		expect(screen.getByRole('status')).toHaveTextContent('Saved');
		expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
		expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();

		view.rerender(<BottomBar dirty={false} {...save} justSaved />);
		expect(screen.getByRole('status')).toHaveTextContent('Layout saved');

		view.rerender(<BottomBar dirty noSave {...save} />);
		expect(view.container).not.toHaveTextContent('Save');
		view.rerender(<BottomBar dirty {...save} />);
		expect(screen.getByRole('status')).toHaveTextContent('Saved automatically');
		expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: 'See changes' }));
		view.rerender(<BottomBar dirty unwritten {...save} />);
		expect(screen.queryByRole('button', { name: 'See changes' })).toBeNull();
		expect(screen.getByRole('status')).toHaveTextContent('Not saved yet');
		fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		fireEvent.click(screen.getByRole('button', { name: 'Revert' }));
		expect(save.onSave).toHaveBeenCalledOnce();
		// Undone again, but the undo itself did not reach the disk.
		view.rerender(<BottomBar dirty={false} unwritten {...save} />);
		expect(screen.getByRole('status')).toHaveTextContent('Not saved yet');
		expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Revert' })).toBeNull();
		expect(save.onRevert).toHaveBeenCalledOnce();
		expect(save.onChanges).toHaveBeenCalledOnce();
	});

	it('switches how widgets are arranged', () => {
		const set = vi.fn();
		const view = render(
			<BottomBar dirty={false} {...save} stage={{ ...stage(), arrange: { mode: 'grid', set } }} />
		);
		const button = (name: string) => screen.getByRole('button', { name });
		expect(button('Grid')).toHaveAttribute('aria-pressed', 'true');
		const pill = screen.getByRole('group', { name: 'Arrange widgets' });
		const to = (mode: LayoutMode) => {
			view.rerender(
				<BottomBar dirty={false} {...save} stage={{ ...stage(), arrange: { mode, set } }} />
			);
			return pill.dataset.to;
		};
		// The filled part leads with the edge on the side it goes to.
		expect([to('free'), to('flow'), to('grid')]).toEqual(['left', 'right', 'left']);
		fireEvent.click(button('Grid'));
		expect(set).not.toHaveBeenCalled();
		for (const [name, mode] of [
			['Free', 'free'],
			['Flow', 'flow']
		]) {
			fireEvent.click(button(name));
			expect(set).toHaveBeenLastCalledWith(mode);
		}
	});

	it('shows and hides the wallpaper', () => {
		const toggle = vi.fn();
		render(
			<BottomBar dirty={false} {...save} stage={{ ...stage(), wallpaper: { on: true, toggle } }} />
		);
		const button = screen.getByRole('button', { name: 'Wallpaper' });
		expect(button).toHaveAttribute('aria-pressed', 'true');
		fireEvent.click(button);
		expect(toggle).toHaveBeenCalledOnce();
	});

	it('drives the canvas', () => {
		const controls = { ...stage(), copyDebug: vi.fn() };
		const view = render(
			<BottomBar dirty={false} {...save} stage={{ ...controls, selection: true }} />
		);
		expect(screen.getByRole('button', { name: 'Zoom to selection' })).toBeVisible();
		view.rerender(<BottomBar dirty={false} {...save} stage={{ ...controls, fitAll: vi.fn() }} />);
		expect(screen.getByRole('button', { name: 'All screens' })).toBeVisible();
		view.rerender(<BottomBar dirty={false} {...save} stage={controls} />);
		expect(screen.queryByRole('button', { name: 'All screens' })).toBeNull(); // only one
		expect(screen.getByLabelText('Zoom level')).toHaveTextContent('42%');
		expect(screen.getByRole('button', { name: 'Redo' })).toBeDisabled();
		for (const name of ['Undo', 'Fit', 'Zoom to widgets'])
			fireEvent.click(screen.getByRole('button', { name }));
		expect(controls.undo).toHaveBeenCalledOnce();
		expect(controls.fit).toHaveBeenCalledOnce();
		expect(controls.zoomToContent).toHaveBeenCalledOnce();
		fireEvent.click(screen.getByText('Copy debug info'));
		expect(controls.copyDebug).toHaveBeenCalledOnce();
	});
});

describe('Banner', () => {
	it('interrupts only when urgent', () => {
		render(
			<>
				<Banner actions={<button type="button">Reload</button>}>Changed on disk</Banner>
				<Banner urgent actions={null}>
					Could not read the layout
				</Banner>
			</>
		);
		expect(screen.getByRole('alert')).toHaveTextContent('Could not read the layout');
		expect(screen.getByRole('button', { name: 'Reload' })).toBeVisible();
	});
});

it('counts what waits in the Inbox', () => {
	const view = render(<StudioNav active="layouts" inbox={2} onSelect={vi.fn()} />);
	expect(screen.getByRole('button', { name: 'Inbox 2' })).toBeVisible();
	view.rerender(<StudioNav active="layouts" onSelect={vi.fn()} />);
	expect(screen.getByRole('button', { name: 'Inbox' })).toBeVisible();
});
