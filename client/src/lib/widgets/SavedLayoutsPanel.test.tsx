import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import SavedLayoutsPanel, { type SavedLayoutsProps } from './SavedLayoutsPanel';

// Presentational: the inline name field + Save (no prompt), the outcome line from the hook, and the
// load / delete rows. The file I/O lives in useSavedLayouts (tested there).
const props = () => ({
	layoutNames: [] as string[],
	pictures: {},
	status: null,
	onSave: vi.fn(),
	onExport: vi.fn(),
	onLoad: vi.fn(),
	onDelete: vi.fn()
});

describe('SavedLayoutsPanel', () => {
	it('saves under the typed name from the inline field (Save is inert while blank)', () => {
		const p = props();
		const { getByLabelText, getByRole } = render(<SavedLayoutsPanel {...p} />);
		const save = getByRole('button', { name: 'Save' }) as HTMLButtonElement;
		expect(save.disabled).toBe(true);
		fireEvent.change(getByLabelText('Layout name'), { target: { value: 'Gaming' } });
		expect(save.disabled).toBe(false);
		fireEvent.click(save);
		expect(p.onSave).toHaveBeenCalledWith('Gaming');
	});

	it('exports under the typed name, or without one', () => {
		const p = props();
		const { getByLabelText, getByRole } = render(<SavedLayoutsPanel {...p} />);
		const button = getByRole('button', { name: 'Export layout' });
		fireEvent.click(button);
		expect(p.onExport).toHaveBeenLastCalledWith('');
		fireEvent.change(getByLabelText('Layout name'), { target: { value: 'Gaming' } });
		fireEvent.click(button);
		expect(p.onExport).toHaveBeenLastCalledWith('Gaming');
	});

	it('shows the hook’s outcome line as a status (ok) or an alert (error)', () => {
		const p = props();
		const { getByRole, rerender } = render(
			<SavedLayoutsPanel
				{...p}
				status={{ kind: 'ok', message: 'Saved layout Gaming · 1 layout' }}
			/>
		);
		expect(getByRole('status').textContent).toBe('Saved layout Gaming · 1 layout');
		rerender(<SavedLayoutsPanel {...p} status={{ kind: 'error', message: 'Could not save' }} />);
		expect(getByRole('alert').textContent).toBe('Could not save');
	});

	it('draws a layout once it has been read', () => {
		const p = props();
		const show = (pictures: SavedLayoutsProps['pictures']) => (
			<SavedLayoutsPanel {...p} layoutNames={['Home']} pictures={pictures} />
		);
		const { container, rerender } = render(show({}));
		const widgets = () => container.querySelectorAll('.st-layout-picture g > rect').length;
		expect(widgets()).toBe(0);
		rerender(show({ Home: [{ x: 1, y: 1, w: 9, h: 9 }] }));
		expect(widgets()).toBe(1);
	});

	it('lists the presets with load + delete, and an empty stub otherwise', () => {
		const p = props();
		const { getByText, getByRole, getByLabelText, rerender } = render(<SavedLayoutsPanel {...p} />);
		expect(getByText(/^None yet/)).toBeTruthy();
		rerender(<SavedLayoutsPanel {...p} layoutNames={['Home', 'Work']} />);
		fireEvent.click(getByRole('button', { name: 'Work' }));
		expect(p.onLoad).toHaveBeenCalledWith('Work');
		fireEvent.click(getByLabelText('Delete saved layout Home'));
		expect(p.onDelete).toHaveBeenCalledWith('Home');
	});
});

it('lets users load the shipped preset without offering to delete it', () => {
	const p = props();
	const { getByRole, queryByLabelText } = render(
		<SavedLayoutsPanel {...p} layoutNames={['Built-in: Local desktop (legacy)']} />
	);
	fireEvent.click(getByRole('button', { name: /Local desktop \(legacy\)/ }));
	expect(p.onLoad).toHaveBeenCalledWith('Built-in: Local desktop (legacy)');
	expect(queryByLabelText('Delete saved layout Built-in: Local desktop (legacy)')).toBeNull();
});
