import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { newRule } from '../core/layoutRules';

vi.mock('../keyNames', async (original) => ({
	...(await original<typeof import('../keyNames')>()),
	onMac: true
}));
vi.mock('../bridge/layoutSwitch', () => ({
	layoutRules: async () => [{ ...newRule('Night', 'default'), when: { kind: 'app', exe: '' } }],
	shownNames: async () => ({}),
	onLayoutSwitched: async () => () => undefined
}));
import LayoutSwitcher from './LayoutSwitcher';

it('names apps as a Mac does, and offers no switch for full screen', async () => {
	render(<LayoutSwitcher layoutNames={['Night']} monitors={[{ key: 'default', label: 'Desk' }]} />);
	await act(async () => undefined);
	fireEvent.click(screen.getByRole('button', { name: /Night/ }));
	expect(screen.getByPlaceholderText('Photos')).toBeVisible();
	fireEvent.click(screen.getByRole('combobox', { name: 'When it shows' }));
	expect(
		screen.getByText('While an app is open', { selector: '.np-select-opt-label' })
	).toBeVisible();
	expect(screen.queryByText('While an app is full screen')).toBeNull();
});
