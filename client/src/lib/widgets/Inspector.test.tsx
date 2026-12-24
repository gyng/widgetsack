import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import Inspector, { groupPalette } from './Inspector';
import { container, group, leaf, type WidgetDef } from '../core/layoutTree';
import { createWidget } from '../core/widget';

vi.mock('./WidgetPreview', () => ({ default: () => null }));

const clock = createWidget('clock', 'w1');
const panel = () => screen.getByRole('region', { name: 'Properties' });
const catalog = () => document.querySelector<HTMLElement>('.st-props-add')!;

beforeEach(() => localStorage.clear());

it('still exports the palette grouping', () => {
	expect(groupPalette([{ type: 'a', label: 'A' }])).toHaveLength(1);
});

describe('Edit readings', () => {
	const system = createWidget('system', 's1');
	const props = { pane: 'configure' as const, docked: true, workspace: true, widget: system };
	const button = () => screen.queryByRole('button', { name: 'Edit readings' });

	it('turns only a System monitor into Readings, in one change', () => {
		const onOp = vi.fn();
		const view = render(<Inspector {...props} onOp={onOp} />);
		fireEvent.click(button()!);
		expect(onOp).toHaveBeenCalledExactlyOnceWith({
			op: 'patchWidget',
			id: 's1',
			patch: { type: 'readings', config: expect.objectContaining({ rows: expect.any(Array) }) }
		});
		view.rerender(<Inspector {...props} widget={clock} />);
		expect(button()).toBeNull();
	});

	it('is unavailable where an option of the shared widget sets this one', () => {
		const def: WidgetDef = {
			id: 'd',
			name: 'Desk',
			size: { w: 1, h: 1 },
			child: leaf(system),
			params: [{ key: 'showGpu', label: 'GPU', type: 'toggle', default: true } as never]
		};
		const view = render(<Inspector {...props} defs={[def]} editingDefId="d" />);
		expect(button()).toBeDisabled();
		expect(screen.getByText(/shared widget has options that change them/)).toBeVisible();
		view.rerender(<Inspector {...props} defs={[{ ...def, params: [] }]} editingDefId="d" />);
		expect(button()).toBeEnabled();
	});
});

describe('panes', () => {
	it('shows only the catalog in the Add pane, and only the properties in Configure', () => {
		const view = render(<Inspector docked workspace pane="add" widget={clock} />);
		const add = screen.getByRole('region', { name: 'Add' });
		expect(add).toHaveClass('inspector', 'docked');
		expect(within(add).getByRole('searchbox')).toBeVisible();
		expect(screen.queryByRole('heading', { name: 'Clock' })).toBeNull();
		view.rerender(<Inspector docked workspace pane="configure" widget={clock} />);
		expect(within(panel()).getByRole('heading', { name: 'Clock' })).toBeVisible();
		expect(screen.queryByRole('searchbox')).toBeNull();
		view.rerender(<Inspector docked workspace pane="hidden" />);
		expect(document.querySelector('.inspector')).not.toBeVisible();
	});

	it('says what to do when nothing is selected', () => {
		render(<Inspector pane="configure" />);
		expect(panel()).toHaveTextContent(/^Select a widget to edit it, or add one\.$/);
	});
});

describe('without panes, on an overlay', () => {
	it('opens the catalog when nothing is selected and closes it on a selection', () => {
		const view = render(<Inspector />);
		expect(catalog()).toBeVisible();
		view.rerender(<Inspector widget={clock} />);
		expect(catalog()).not.toBeVisible();
		fireEvent.click(screen.getByRole('button', { name: 'Add widget' }));
		expect(catalog()).toBeVisible();
		// One or the other: the properties give way to the catalog, and Done brings them back.
		expect(screen.queryByRole('button', { name: 'Add widget' })).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: 'Done' }));
		expect(catalog()).not.toBeVisible();
		fireEvent.click(screen.getByRole('button', { name: 'Add widget' }));
		view.rerender(<Inspector />);
		expect(catalog()).toBeVisible();
	});

	it('opens the catalog when the app asks for it', () => {
		const view = render(<Inspector widget={clock} />);
		view.rerender(<Inspector widget={clock} addRequest={1} />);
		expect(catalog()).toBeVisible();
	});

	it('names the selected container as the target, then the pinned one, by name or id', () => {
		const types = [{ type: 'gauge', label: 'Gauge', category: 'Meters' }];
		const target = () =>
			screen.getByRole('button', { name: /^Gauge/, hidden: true }).getAttribute('aria-description');
		const props = { widgetTypes: types, addTarget: 'c9' };
		const view = render(<Inspector {...props} container={container('r', 'row', [])} />);
		expect(target()).toContain('into this row');
		view.rerender(<Inspector {...props} addTargetLabel="Main column" />);
		expect(target()).toContain('into Main column');
		view.rerender(<Inspector {...props} />);
		expect(target()).toContain('into c9');
	});

	it('pins a container and opens the catalog with "Add inside"', () => {
		const onSetAddTarget = vi.fn();
		render(<Inspector container={container('c1', 'row', [])} onSetAddTarget={onSetAddTarget} />);
		expect(catalog()).not.toBeVisible();
		fireEvent.click(screen.getByRole('button', { name: 'Add inside' }));
		expect(onSetAddTarget).toHaveBeenCalledWith('c1');
		expect(catalog()).toBeVisible();
	});
});

describe('title', () => {
	afterEach(() => localStorage.clear());
	const heading = () => within(panel()).getByRole('heading', { level: 1 });

	it('is the type of a widget or container, with the id only in the tooltip', () => {
		const view = render(<Inspector pane="configure" widget={clock} />);
		expect(heading()).toHaveTextContent(/^Clock$/);
		expect(screen.getByTitle('Clock (clock) · w1')).toBeVisible();
		view.rerender(<Inspector pane="configure" widget={{ ...clock, type: 'mystery' }} />);
		expect(heading()).toHaveTextContent(/^mystery$/);
		view.rerender(<Inspector pane="configure" container={container('c1', 'col', [])} />);
		expect(heading()).toHaveTextContent(/^Column$/);
		expect(screen.getByTitle('Container · c1')).toBeVisible();
	});

	it('shows the id in developer mode', () => {
		localStorage.setItem('widgetsack.overlay.prefs', JSON.stringify({ developerMode: true }));
		render(<Inspector pane="configure" widget={clock} />);
		expect(within(panel()).getByText('w1')).toBeVisible();
	});

	it('is the name of a group, edited in place on one line', () => {
		const onOp = vi.fn();
		const unit = group('g1', { w: 1, h: 1 }, leaf(clock), { name: 'Desk' });
		const view = render(<Inspector pane="configure" groupUnit={unit} onOp={onOp} />);
		const name = screen.getByRole('textbox', { name: 'Name' });
		expect(name).toHaveValue('Desk');
		expect(name).toHaveAttribute('title', 'Group · g1');
		fireEvent.change(name, { target: { value: 'My\ndesk' } });
		expect(onOp).toHaveBeenLastCalledWith({
			op: 'patchGroup',
			id: 'g1',
			patch: { name: 'My desk' }
		});
		name.focus();
		fireEvent.keyDown(name, { key: 'a' });
		expect(name).toHaveFocus();
		fireEvent.keyDown(name, { key: 'Enter' });
		expect(name).not.toHaveFocus();
		const def: WidgetDef = { id: 'd', name: 'Shared', size: { w: 1, h: 1 }, child: leaf(clock) };
		view.rerender(
			<Inspector pane="configure" groupUnit={{ ...unit, name: undefined }} def={def} onOp={onOp} />
		);
		expect(screen.getByPlaceholderText('Shared')).toHaveAttribute('title', 'Custom widget · g1');
		view.rerender(<Inspector pane="configure" groupUnit={{ ...unit, name: undefined }} />);
		expect(screen.getByPlaceholderText('Group')).toHaveValue('');
	});

	it('offers the parents above it, but not the monitor or the selection itself', () => {
		const onOp = vi.fn();
		const props = {
			widget: clock,
			contextLabels: [
				{ id: '', label: 'Monitor' },
				{ id: 'parent', label: 'Panel' },
				{ id: 'w1', label: 'Clock' }
			],
			onOp
		};
		const view = render(<Inspector workspace pane="configure" {...props} />);
		const path = screen.getByRole('navigation', { name: 'Editing context' });
		expect(within(path).getAllByRole('button')).toHaveLength(1);
		fireEvent.click(within(path).getByRole('button', { name: 'Panel' }));
		expect(onOp).toHaveBeenCalledWith({ op: 'select', id: 'parent' });
		view.rerender(<Inspector pane="configure" {...props} />);
		expect(screen.queryByRole('navigation')).toBeNull();
	});
});

it('opens Position first, and keeps each section as it was left for the next selection', () => {
	const view = render(<Inspector pane="configure" widget={clock} placement="floating" />);
	const section = (name: string) => screen.getByRole('button', { name });
	expect(section('Position')).toHaveAttribute('aria-expanded', 'true');
	expect(section('Appearance')).toHaveAttribute('aria-expanded', 'false');
	fireEvent.click(section('Position'));
	fireEvent.click(section('Appearance'));
	view.rerender(
		<Inspector pane="configure" widget={createWidget('gauge', 'w2')} placement="floating" />
	);
	expect(section('Position')).toHaveAttribute('aria-expanded', 'false');
	expect(section('Appearance')).toHaveAttribute('aria-expanded', 'true');
});

it('ignores edits when nothing listens', () => {
	render(<Inspector pane="configure" widget={clock} />);
	fireEvent.click(screen.getByRole('button', { name: 'More' }));
	fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
	expect(panel()).toBeVisible();
});
