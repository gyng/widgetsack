import { act, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('../keyNames', async (original) => ({
	...(await original<typeof import('../keyNames')>()),
	onMac: true
}));
vi.mock('../appUpdate', () => ({ getAppPrefs: async () => ({ tray_widgets: [] }) }));
import TrayAdder from './TrayAdder';

it('is about the menu bar on a Mac', async () => {
	render(<TrayAdder />);
	await act(async () => undefined);
	expect(screen.getByRole('combobox', { name: 'Add to the menu bar' })).toBeVisible();
});
