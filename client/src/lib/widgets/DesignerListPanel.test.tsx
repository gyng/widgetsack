import { getMeta, registerMeta } from '../core/widget';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react';

// copyToClipboard is a Tauri/clipboard adapter (outer ring) — mock it so the "Copy widget reference"
// button can be exercised without a backend. The outcome shows inline (no alert()).
vi.mock('../overlay', () => ({ copyToClipboard: vi.fn(() => Promise.resolve(true)) }));
vi.mock('./WidgetPreview', () => ({ default: () => <span>Sample meter</span> }));

import DesignerListPanel from './DesignerListPanel';
import { copyToClipboard } from '../overlay';
import { openCatalogGroups } from './openCatalogGroups';
import { registerTemplates, unregisterTemplates, TEMPLATES } from '../core/templates';
import type { Library } from '../core/layoutTree';
import type { DefEditor } from './canvas/useDefEditor';

// The grouped def-edit actions (useDefEditor) — every entry is a spy so we can assert which one a
// click/row dispatches. Only the subset DesignerListPanel uses is required.
function makeActions(): Pick<
	DefEditor,
	| 'startNewWidget'
	| 'openExistingDef'
	| 'renameWidget'
	| 'cloneDefToEdit'
	| 'deleteWidget'
	| 'previewTemplate'
	| 'newFromTemplate'
> {
	return {
		startNewWidget: vi.fn(),
		openExistingDef: vi.fn(),
		renameWidget: vi.fn(),
		cloneDefToEdit: vi.fn(),
		deleteWidget: vi.fn(),
		previewTemplate: vi.fn(),
		newFromTemplate: vi.fn()
	};
}

const library = (): Library => ({
	version: 1,
	defs: [
		{
			id: 'def-a',
			name: 'My Gauge',
			size: { w: 100, h: 40 },
			child: { id: 'x', kind: 'col', children: [] }
		},
		{
			id: 'def-b',
			name: 'My Clock',
			size: { w: 100, h: 40 },
			child: { id: 'y', kind: 'col', children: [] }
		}
	]
});

const baseProps = () => ({
	library: library(),
	editingDefId: null as string | null,
	previewName: null as string | null,
	designing: false,
	actions: makeActions()
});

it('uses sample tooltips for Custom templates and dismisses hover previews with Escape', () => {
	vi.useFakeTimers();
	try {
		const props = baseProps();
		const view = render(<DesignerListPanel {...props} />);
		const button = view.getByRole('button', { name: 'Network speed' });
		fireEvent.mouseEnter(button);
		act(() => vi.advanceTimersByTime(300));
		expect(view.getByRole('tooltip')).toHaveTextContent('Sample meter');
		fireEvent.keyDown(window, { key: 'ArrowRight' });
		expect(view.getByRole('tooltip')).toBeVisible();
		fireEvent.keyDown(window, { key: 'Escape' });
		expect(view.queryByRole('tooltip')).toBeNull();
		fireEvent.focus(button);
		act(() => vi.advanceTimersByTime(300));
		expect(view.getByRole('tooltip')).toBeVisible();
		fireEvent.click(button);
		expect(view.queryByRole('tooltip')).toBeNull();
		expect(props.actions.previewTemplate).toHaveBeenCalledWith('network');
	} finally {
		vi.useRealTimers();
	}
});

it('filters saved widgets and templates together without changing the edited definition', () => {
	const props = baseProps();
	const view = render(<DesignerListPanel {...props} editingDefId="def-b" />);
	const filter = view.getByRole('searchbox', { name: 'Filter custom widgets and templates' });
	fireEvent.change(filter, { target: { value: 'My Clock' } });
	expect(view.getByRole('button', { name: 'My Clock' })).toBeVisible();
	expect(view.queryByRole('button', { name: 'My Gauge' })).toBeNull();
	fireEvent.change(filter, { target: { value: 'no matching widget anywhere' } });
	expect(view.getByRole('status')).toHaveTextContent('No matches');
	fireEvent.change(filter, { target: { value: '' } });
	expect(view.getByRole('button', { name: 'My Gauge' })).toBeVisible();
	expect(props.actions.openExistingDef).not.toHaveBeenCalled();
});

/** Open the actions under a row. */
const more = (
	view: { getByRole: (role: 'button', o: { name: string }) => HTMLElement },
	name: string
) => fireEvent.click(view.getByRole('button', { name: `More actions for ${name}` }));

let alertSpy: ReturnType<typeof vi.spyOn>;
let promptSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
	localStorage.clear();
	openCatalogGroups();
	vi.clearAllMocks();
	// Neither dialog may fire: rename is inline, the copy outcome is an inline status line.
	alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
	promptSpy = vi.spyOn(window, 'prompt').mockImplementation(() => null);
});
afterEach(() => {
	expect(alertSpy).not.toHaveBeenCalled();
	expect(promptSpy).not.toHaveBeenCalled();
	alertSpy.mockRestore();
	promptSpy.mockRestore();
});

describe('DesignerListPanel library list', () => {
	it('renders one row per library def with its name', () => {
		const { getByText } = render(<DesignerListPanel {...baseProps()} />);
		expect(getByText('My Gauge')).toBeTruthy();
		expect(getByText('My Clock')).toBeTruthy();
	});

	it('clicking a def label opens it for editing', () => {
		const props = baseProps();
		const { getByText } = render(<DesignerListPanel {...props} />);
		fireEvent.click(getByText('My Gauge'));
		expect(props.actions.openExistingDef).toHaveBeenCalledWith('def-a');
	});

	it('a row’s actions duplicate and delete that def', () => {
		const props = baseProps();
		const view = render(<DesignerListPanel {...props} />);
		more(view, 'My Gauge');
		fireEvent.click(view.getByRole('button', { name: 'Duplicate My Gauge' }));
		expect(props.actions.cloneDefToEdit).toHaveBeenCalledWith('def-a');
		fireEvent.click(view.getByRole('button', { name: 'Delete My Gauge' }));
		expect(props.actions.deleteWidget).toHaveBeenCalledWith('def-a', 'My Gauge');
	});

	it('Rename turns the row into a field; Enter commits the new name and closes it', () => {
		const props = baseProps();
		const view = render(<DesignerListPanel {...props} />);
		more(view, 'My Gauge');
		fireEvent.click(view.getByRole('button', { name: 'Rename My Gauge' }));
		const field = view.getByRole('textbox', { name: 'Rename My Gauge' });
		expect(field).toHaveValue('My Gauge');
		expect(field).toHaveFocus(); // typing starts right away
		fireEvent.change(field, { target: { value: 'Big Gauge' } });
		fireEvent.keyDown(field, { key: 'Enter' });
		if (field.isConnected) fireEvent.blur(field); // Enter blurs the field, which commits (once)
		expect(props.actions.renameWidget).toHaveBeenCalledTimes(1);
		expect(props.actions.renameWidget).toHaveBeenCalledWith('def-a', 'Big Gauge');
		expect(view.queryByRole('textbox', { name: 'Rename My Gauge' })).toBeNull();
		expect(view.getByRole('button', { name: 'My Gauge' })).toHaveFocus();
	});

	it('Escape cancels an inline rename; an unchanged or blank name commits nothing', () => {
		const props = baseProps();
		const view = render(<DesignerListPanel {...props} />);
		const rename = () => {
			more(view, 'My Clock');
			fireEvent.click(view.getByRole('button', { name: 'Rename My Clock' }));
			return view.getByRole('textbox', { name: 'Rename My Clock' });
		};
		let field = rename();
		fireEvent.change(field, { target: { value: 'Nope' } });
		fireEvent.keyDown(field, { key: 'a' }); // other keys pass through
		fireEvent.keyDown(field, { key: 'Escape' });
		expect(view.queryByRole('textbox', { name: 'Rename My Clock' })).toBeNull();
		fireEvent.blur(rename());
		field = rename();
		fireEvent.change(field, { target: { value: '   ' } });
		fireEvent.blur(field);
		expect(props.actions.renameWidget).not.toHaveBeenCalled();
	});

	it('marks the def being edited', () => {
		const view = render(<DesignerListPanel {...baseProps()} editingDefId="def-b" />);
		expect(view.getByRole('button', { name: 'My Clock' })).toHaveAttribute('aria-current', 'true');
		expect(view.getByRole('button', { name: 'My Gauge' })).not.toHaveAttribute('aria-current');
	});

	it('shows the empty-library stub when there are no defs', () => {
		const { getByText, rerender } = render(
			<DesignerListPanel {...baseProps()} library={{ version: 1, defs: [] }} editingDefId="gone" />
		);
		expect(getByText(/No custom widgets yet/)).toBeTruthy();
		rerender(<DesignerListPanel {...baseProps()} library={undefined} />);
		expect(getByText(/No custom widgets yet/)).toBeVisible();
	});
});

describe('DesignerListPanel template groups', () => {
	it('lists a built-in template with the widgets about the same', () => {
		const view = render(<DesignerListPanel {...baseProps()} />);
		fireEvent.click(view.getByRole('button', { name: '2 more like Clock' }));
		const group = within(view.getByRole('region', { name: 'Time and tasks' }));
		expect(group.getByRole('button', { name: 'Clock (JP weekday)' })).toHaveTextContent('template');
		expect(group.getByRole('button', { name: /^Clock —/ })).toBeVisible();
	});

	it('clicking a template name previews it (read-only)', () => {
		const props = baseProps();
		const { getByRole } = render(<DesignerListPanel {...props} />);
		fireEvent.click(getByRole('button', { name: '2 more like Clock' }));
		fireEvent.click(getByRole('button', { name: 'Clock (JP weekday)' }));
		expect(props.actions.previewTemplate).toHaveBeenCalledWith('clock-jp');
	});

	it('Use clones a template into a new library widget', () => {
		const props = baseProps();
		const view = render(<DesignerListPanel {...props} />);
		fireEvent.click(view.getByRole('button', { name: '1 more like Network speed' }));
		fireEvent.click(view.getByRole('button', { name: 'Use Network speed template' }));
		expect(props.actions.newFromTemplate).toHaveBeenCalledWith('network');
	});

	it('highlights the previewed template row by name', () => {
		const view = render(<DesignerListPanel {...baseProps()} previewName="Network speed" />);
		expect(view.getByRole('button', { name: 'Network speed' })).toHaveAttribute(
			'aria-current',
			'true'
		);
	});

	it('lists a plugin package as a group of its own, above the built-in ones', () => {
		registerTemplates('My Pack', [{ ...TEMPLATES[1], id: 'pack-system', name: 'Pack System' }]);
		let unmount: () => void = () => undefined;
		try {
			const view = render(<DesignerListPanel {...baseProps()} />);
			unmount = view.unmount;
			const groups = view
				.getAllByRole('button', { name: / section$/ })
				.map((el) => el.getAttribute('aria-label'));
			expect(groups.indexOf('My Pack section')).toBeLessThan(groups.indexOf('Network section'));
			fireEvent.click(view.getByRole('button', { name: 'My Pack section' }));
			expect(view.getByRole('button', { name: 'Pack System' })).toBeVisible();
		} finally {
			unmount();
			unregisterTemplates('My Pack');
		}
	});
});

describe('DesignerListPanel header actions', () => {
	it('discards a clipboard result after leaving the designer', async () => {
		let finish!: (ok: boolean) => void;
		vi.mocked(copyToClipboard).mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finish = resolve;
				})
		);
		const view = render(<DesignerListPanel {...baseProps()} />);
		fireEvent.click(view.getByRole('button', { name: 'For an assistant' }));
		fireEvent.click(view.getByRole('button', { name: 'Copy widget reference' }));
		view.unmount();
		await act(async () => finish(true));
	});
	it('the New custom widget button starts a fresh def', () => {
		const props = baseProps();
		const { getByRole } = render(<DesignerListPanel {...props} />);
		fireEvent.click(getByRole('button', { name: 'New custom widget' }));
		fireEvent.click(getByRole('button', { name: 'Create blank widget' }));
		expect(props.actions.startNewWidget).toHaveBeenCalledTimes(1);
	});

	it('Copy widget reference copies markdown and reports success inline', async () => {
		const { getByRole, findByRole } = render(<DesignerListPanel {...baseProps()} />);
		fireEvent.click(getByRole('button', { name: 'For an assistant' }));
		fireEvent.click(getByRole('button', { name: 'Copy widget reference' }));
		await waitFor(() => expect(copyToClipboard).toHaveBeenCalledTimes(1));
		// The copied payload is the generated widget-reference markdown (non-empty).
		const md = vi.mocked(copyToClipboard).mock.calls[0][0];
		expect(typeof md).toBe('string');
		expect(md.length).toBeGreaterThan(0);
		expect((await findByRole('status')).textContent).toMatch(/copied/i);
	});

	it('reports a failure inline (and does not claim success) when the copy fails', async () => {
		vi.mocked(copyToClipboard).mockResolvedValueOnce(false);
		const { getByRole, findByRole } = render(<DesignerListPanel {...baseProps()} />);
		fireEvent.click(getByRole('button', { name: 'For an assistant' }));
		fireEvent.click(getByRole('button', { name: 'Copy widget reference' }));
		expect((await findByRole('status')).textContent).toMatch(/Copy failed/i);
	});
});

it('remembers whether samples are shown, and keeps the row actions with them', () => {
	localStorage.removeItem('widgetsack.palette.view');
	const props = baseProps();
	const view = render(<DesignerListPanel {...props} />);
	fireEvent.click(view.getByRole('button', { name: 'Previews' }));
	expect(localStorage.getItem('widgetsack.palette.view')).toBe('tiles');
	expect(view.container.querySelectorAll('.st-specimen').length).toBeGreaterThan(2);
	more(view, 'My Gauge');
	fireEvent.click(view.getByRole('button', { name: 'Duplicate My Gauge' }));
	expect(props.actions.cloneDefToEdit).toHaveBeenCalledWith('def-a');
	view.unmount();
	const restored = render(<DesignerListPanel {...props} />);
	const toggle = restored.getByRole('button', { name: 'Previews' });
	expect(toggle).toHaveAttribute('aria-pressed', 'true');
	fireEvent.click(toggle);
	expect(restored.container.querySelector('.st-specimen')).toBeNull();
	expect(localStorage.getItem('widgetsack.palette.view')).toBe('rows');
});
it('keeps the catalog usable when view preferences cannot be read or saved', () => {
	const read = vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
		throw Error('blocked');
	});
	const write = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
		throw Error('blocked');
	});
	try {
		const view = render(<DesignerListPanel {...baseProps()} />);
		const toggle = view.getByRole('button', { name: 'Previews' });
		expect(toggle).toHaveAttribute('aria-pressed', 'false');
		fireEvent.click(toggle);
		expect(toggle).toHaveAttribute('aria-pressed', 'true');
	} finally {
		read.mockRestore();
		write.mockRestore();
	}
});

it('goes to the chosen starting group, clears a stale search, and can be cancelled', () => {
	const props = baseProps();
	const onNewFromWidget = vi.fn();
	const view = render(<DesignerListPanel {...props} onNewFromWidget={onNewFromWidget} />);
	const start = (choice: string) => {
		fireEvent.click(view.getByRole('button', { name: 'New custom widget' }));
		fireEvent.click(view.getByRole('button', { name: choice }));
	};
	fireEvent.change(view.getByRole('searchbox'), { target: { value: 'nothing matches' } });
	start('Start from a widget or template');
	expect(view.getByRole('searchbox')).toHaveValue('');
	expect(view.getByRole('button', { name: 'System section' })).toHaveFocus();
	start('Copy from My widgets');
	expect(view.getByRole('button', { name: 'Saved section' })).toHaveFocus();
	start('Start from a widget or template');
	expect(document.activeElement).toHaveAttribute('aria-expanded', 'true');
	fireEvent.click(view.getByRole('button', { name: /^Clock —/ }));
	expect(onNewFromWidget).toHaveBeenCalledWith('clock');
	start('Cancel');
	expect(view.queryByRole('dialog')).toBeNull();
	expect(props.actions.startNewWidget).not.toHaveBeenCalled();
});

it('keeps provider widgets without a friendly label discoverable by their type', () => {
	const meta = getMeta('clock')!;
	registerMeta({ ...meta, label: undefined });
	try {
		const view = render(<DesignerListPanel {...baseProps()} />);
		expect(view.getByRole('button', { name: /^clock —/ })).toBeVisible();
	} finally {
		registerMeta(meta);
	}
});
