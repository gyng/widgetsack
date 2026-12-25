import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import SavedSharedPage, { type SavedSharedPageProps } from './SavedSharedPage';

const page = (over: Partial<SavedSharedPageProps['sacks']> = {}) => {
	const sacks = {
		infos: [],
		exportName: 'desk',
		onExportName: vi.fn(),
		exportNameError: null,
		notice: null,
		onExport: vi.fn(),
		onImport: vi.fn(),
		onOpenFolder: vi.fn(),
		...over
	};
	render(
		<SavedSharedPage
			layouts={{
				layoutNames: [],
				status: null,
				onSave: vi.fn(),
				onExport: vi.fn(),
				onLoad: vi.fn(),
				onDelete: vi.fn()
			}}
			sacks={sacks}
		/>
	);
	return sacks;
};

describe('SavedSharedPage', () => {
	it('groups saved layouts and sacks under one title, and exports', () => {
		const sacks = page();
		expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Saved and shared');
		expect(screen.getByRole('heading', { name: 'Layouts' })).toBeVisible();
		expect(screen.getByRole('heading', { name: 'Sacks' })).toBeVisible();
		expect(screen.getByText('No sacks yet.')).toBeVisible();
		fireEvent.change(screen.getByLabelText('Sack name'), { target: { value: 'desk 2' } });
		expect(sacks.onExportName).toHaveBeenCalledWith('desk 2');
		fireEvent.click(screen.getByRole('button', { name: 'Export' }));
		expect(sacks.onExport).toHaveBeenCalledOnce();
	});

	it('explains a bad name, but does not nag about an empty one', () => {
		page({ exportName: 'a/b', exportNameError: 'Use letters' });
		expect(screen.getByRole('alert')).toHaveTextContent('Use letters');
		expect(screen.getByLabelText('Sack name')).toHaveAttribute('aria-invalid', 'true');
		expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
	});

	it('says which sacks are built in instead of repeating it in their names', () => {
		const sack = { widgets: 3, defs: 0, hasTheme: false };
		page({
			infos: [
				{ name: 'Built-in: Work', ...sack },
				{ name: 'mine', ...sack }
			] as never
		});
		expect(screen.getByRole('button', { name: /^Work.*Built in/ })).toBeVisible();
		expect(screen.getByRole('button', { name: /^mine/ })).not.toHaveTextContent('Built in');
	});

	it('stays quiet about an empty name', () => {
		page({ exportName: ' ', exportNameError: 'Enter a name' });
		expect(screen.queryByRole('alert')).toBeNull();
		expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
	});

	it('shows where an export went and opens its folder', () => {
		const sacks = page({ notice: { tone: 'ok', text: 'Exported desk', path: '/sacks/desk.json' } });
		expect(screen.getByRole('status')).toHaveTextContent('Exported desk/sacks/desk.json');
		fireEvent.click(screen.getByRole('button', { name: 'Open sacks folder' }));
		expect(sacks.onOpenFolder).toHaveBeenCalledOnce();
	});

	it('announces a failure', () => {
		page({ notice: { tone: 'error', text: 'Could not write' } });
		expect(screen.getByRole('alert')).toHaveTextContent('Could not write');
	});

	it('lists sacks with their contents and imports one', () => {
		const sacks = page({ infos: [{ name: 'Work', widgets: 2, theme: null, tokens: 0 }] });
		fireEvent.click(screen.getByRole('button', { name: /^Work\s*2 widgets/ }));
		expect(sacks.onImport).toHaveBeenCalledWith('Work');
	});
});
