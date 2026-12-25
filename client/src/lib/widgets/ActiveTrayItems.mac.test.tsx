import { act, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';

vi.mock('../keyNames', async (original) => ({
	...(await original<typeof import('../keyNames')>()),
	onMac: true
}));
vi.mock('./ClaudeLogin', () => ({ default: () => <p>Claude login</p> }));
vi.mock('./TrayAdder', () => ({ default: () => null }));
vi.mock('./MenuBarSettings', () => ({ default: () => <p>Icon and readings</p> }));
vi.mock('../bridge/trayItems', () => ({
	listTrayItems: async () => [],
	onTrayChanged: async () => () => undefined
}));
import StudioSettingsPanel from './StudioSettingsPanel';

it('has the menu bar’s own settings on a Mac, then what widgets add to it', async () => {
	const props = { tab: 'menubar' } as ComponentProps<typeof StudioSettingsPanel>;
	render(<StudioSettingsPanel {...props} />);
	await act(async () => undefined);
	expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Menu bar');
	expect(screen.getByText('Icon and readings')).toBeVisible();
	expect(screen.getByRole('list', { name: 'Show in the menu bar' })).toBeVisible();
});

it('offers Claude usage in General on a Mac', async () => {
	const overlay = {
		prefs: { overlayLayer: 'bottom', respectWorkArea: true },
		setPrefs: vi.fn(),
		layerStatus: ''
	};
	const props = { tab: 'general', overlay } as unknown as ComponentProps<
		typeof StudioSettingsPanel
	>;
	render(<StudioSettingsPanel {...props} />);
	await act(async () => undefined);
	expect(screen.getByText('Claude login')).toBeVisible();
});
