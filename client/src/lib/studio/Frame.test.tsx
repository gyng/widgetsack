import { createRef } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const update = vi.hoisted(() => ({ badge: null as string | null }));
vi.mock('../appUpdate', () => ({ useAppUpdate: () => null }));
vi.mock('../core/updateNotice', () => ({ updateBadge: () => update.badge }));

import { SECTIONS } from '../widgets/canvas/studioSections';
import { Banner, BottomBar, StudioNav, TopBar, type StageControls } from './Frame';

afterEach(() => {
	update.badge = null;
});

const top = (over: Partial<Parameters<typeof TopBar>[0]> = {}) => ({
	menu: {
		open: false,
		onOpenChange: vi.fn(),
		ref: createRef<HTMLDivElement>(),
		onKeyDown: vi.fn(),
		items: [{ label: 'Keyboard shortcuts', onSelect: vi.fn() }]
	},
	monitor: <span>Display 1</span>,
	onMcp: vi.fn(),
	dev: false,
	window: { minimize: vi.fn(), toggleMaximize: vi.fn(), close: vi.fn() },
	...over
});

describe('TopBar', () => {
	it('opens the menu, runs an item and closes behind it', () => {
		const props = top();
		const view = render(<TopBar {...props} />);
		fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
		expect(props.menu.onOpenChange).toHaveBeenLastCalledWith(true);

		view.rerender(<TopBar {...props} menu={{ ...props.menu, open: true }} />);
		fireEvent.click(screen.getByRole('menuitem', { name: 'Keyboard shortcuts' }));
		expect(props.menu.onOpenChange).toHaveBeenLastCalledWith(false);
		expect(props.menu.items[0].onSelect).toHaveBeenCalledOnce();

		vi.mocked(props.menu.onOpenChange).mockClear();
		fireEvent.click(screen.getByTestId('menu-backdrop'));
		expect(props.menu.onOpenChange).toHaveBeenCalledWith(false);
	});

	it('controls the window, opens MCP settings and marks an extra copy', () => {
		const props = top({ dev: true });
		render(<TopBar {...props} />);
		for (const name of ['Minimize', 'Maximize or restore', 'Close', 'MCP settings'])
			fireEvent.click(screen.getByRole('button', { name }));
		expect(props.window.minimize).toHaveBeenCalledOnce();
		expect(props.window.toggleMaximize).toHaveBeenCalledOnce();
		expect(props.window.close).toHaveBeenCalledOnce();
		expect(props.onMcp).toHaveBeenCalledOnce();
		expect(screen.getByText('dev')).toBeVisible();
	});
});

describe('StudioNav', () => {
	it('marks the current place, reports a choice and shows a waiting update', () => {
		update.badge = '2.0';
		const onSelect = vi.fn();
		render(<StudioNav active="layouts" onSelect={onSelect} />);
		const nav = screen.getByRole('navigation', { name: 'Studio sections' });
		expect(within(nav).getAllByRole('button')).toHaveLength(SECTIONS.length);
		expect(screen.getByRole('button', { name: 'Layout' })).toHaveAttribute('aria-current', 'page');
		fireEvent.click(screen.getByRole('button', { name: /Settings.*Update 2\.0/ }));
		expect(onSelect).toHaveBeenCalledWith('settings');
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
		dropIntoFlow: false,
		dropIntoCells: true,
		onDropIntoFlow: vi.fn(),
		onDropIntoCells: vi.fn()
	});
	const save = { justSaved: false, onSave: vi.fn(), onRevert: vi.fn() };

	it('offers Save and Revert only while something would be lost', () => {
		const view = render(<BottomBar dirty={false} {...save} />);
		expect(screen.getByRole('status')).toHaveTextContent('Saved');
		expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
		expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();

		view.rerender(<BottomBar dirty={false} {...save} justSaved />);
		expect(screen.getByRole('status')).toHaveTextContent('Layout saved');

		view.rerender(<BottomBar dirty {...save} />);
		fireEvent.click(screen.getByRole('button', { name: 'Save' }));
		fireEvent.click(screen.getByRole('button', { name: 'Revert' }));
		expect(save.onSave).toHaveBeenCalledOnce();
		expect(save.onRevert).toHaveBeenCalledOnce();
	});

	it('drives the canvas', () => {
		const controls = { ...stage(), copyDebug: vi.fn() };
		render(<BottomBar dirty={false} {...save} stage={controls} />);
		expect(screen.getByLabelText('Zoom level')).toHaveTextContent('42%');
		expect(screen.getByRole('button', { name: 'Redo' })).toBeDisabled();
		for (const name of ['Undo', 'Fit', 'Zoom to content'])
			fireEvent.click(screen.getByRole('button', { name }));
		expect(controls.undo).toHaveBeenCalledOnce();
		expect(controls.fit).toHaveBeenCalledOnce();
		expect(controls.zoomToContent).toHaveBeenCalledOnce();
		fireEvent.click(screen.getByLabelText('Into grids'));
		fireEvent.click(screen.getByLabelText('Into cells'));
		fireEvent.click(screen.getByText('Copy debug info'));
		expect(controls.onDropIntoFlow).toHaveBeenCalledWith(true);
		expect(controls.onDropIntoCells).toHaveBeenCalledWith(false);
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
