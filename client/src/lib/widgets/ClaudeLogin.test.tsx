import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const { getAppPrefs, setClaudeKeychain } = vi.hoisted(() => ({
	getAppPrefs: vi.fn(),
	setClaudeKeychain: vi.fn()
}));
vi.mock('../appUpdate', () => ({ getAppPrefs, setClaudeKeychain }));
import ClaudeLogin from './ClaudeLogin';

const settle = () => act(async () => undefined);
const toggle = () => screen.getByRole('checkbox', { name: /Claude usage/ });
beforeEach(() => {
	vi.resetAllMocks();
	getAppPrefs.mockResolvedValue({ claude_keychain: false });
});

it('turns on only once macOS has let it', async () => {
	let answer!: (on: boolean) => void;
	setClaudeKeychain.mockReturnValueOnce(new Promise((done) => (answer = done)));
	render(<ClaudeLogin />);
	expect(toggle()).toBeDisabled();
	await settle();
	expect(toggle()).not.toBeChecked();
	fireEvent.click(toggle());
	expect(screen.getByText('Waiting for macOS…')).toBeVisible();
	expect(toggle()).toBeDisabled();
	expect(toggle()).not.toBeChecked();
	await act(async () => answer(true));
	expect(toggle()).toBeChecked();
});

it('stays off when the user refuses, and says why', async () => {
	setClaudeKeychain.mockRejectedValueOnce('macOS didn’t allow it.');
	render(<ClaudeLogin />);
	await settle();
	fireEvent.click(toggle());
	await settle();
	expect(toggle()).not.toBeChecked();
	expect(screen.getByText('macOS didn’t allow it.')).toBeVisible();
});

it('ignores settings that arrive after it is closed', async () => {
	let answer!: (prefs: unknown) => void;
	getAppPrefs.mockReturnValue(new Promise((done) => (answer = done)));
	render(<ClaudeLogin />).unmount();
	await act(async () => answer({ claude_keychain: true }));
});
