import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	keychain: vi.fn(),
	release: vi.fn(),
	read: vi.fn(),
	approve: vi.fn(),
	refresh: vi.fn(),
	toggle: vi.fn()
}));
vi.mock('../../appUpdate', () => ({
	appUpdateStore: { getSnapshot: () => ({ url: 'https://release' }) },
	openReleasePage: mocks.release,
	setClaudeKeychain: mocks.keychain
}));
vi.mock('../../widgets/plugins/ai-usage-commands', () => ({ readAiUsage: mocks.read }));
vi.mock('../../widgets/plugins/ai-usage-source', () => ({
	approveUsageCommand: mocks.approve,
	requestUsageRefresh: mocks.refresh
}));
vi.mock('../../widgets/LogPanel', () => ({ default: () => <p>The log</p> }));
vi.mock('../../widgets/plugins/packages', () => ({ togglePackage: mocks.toggle }));
import { usageProviders } from '../../core/aiUsage';
import type { InboxItem } from '../../core/inbox';
import { dismissedStore, runsStore } from '../inboxState';
import InboxPage from './InboxPage';

const [provider] = usageProviders([{ source: 'command', label: 'Team', command: 'usage.ps1' }]);
const onOpen = vi.fn();
const show = (...items: InboxItem[]) => render(<InboxPage items={items} onOpen={onOpen} />);
const click = (name: string) =>
	act(async () => void fireEvent.click(screen.getByRole('button', { name })));

beforeEach(() => {
	vi.clearAllMocks();
	mocks.release.mockResolvedValue(true);
	dismissedStore.set([]);
	runsStore.set({});
});

it('says when nothing waits', () => {
	show();
	expect(screen.getByText('Nothing is waiting for you.')).toBeVisible();
});

it('allows Claude usage, waiting for macOS, and shows a refusal', async () => {
	let refuse: (why: string) => void = () => undefined;
	mocks.keychain.mockReturnValueOnce(new Promise((_, no) => (refuse = no)));
	show({ kind: 'claude', id: 'claude' });
	await click('Allow');
	expect(screen.getByText('Waiting for macOS…')).toBeVisible();
	expect(screen.getByRole('button', { name: 'Allow' })).toBeDisabled();
	await act(async () => refuse('macOS didn’t allow it.'));
	expect(screen.getByRole('alert')).toHaveTextContent('macOS didn’t allow it.');
	expect(mocks.refresh).not.toHaveBeenCalled();
	await click('Allow');
	expect(mocks.keychain).toHaveBeenLastCalledWith(true);
	expect(mocks.refresh).toHaveBeenCalled();
	expect(screen.queryByRole('alert')).toBeNull();
});

it('shows a command, and activates it only after it worked', async () => {
	mocks.read.mockRejectedValueOnce(new Error('not JSON'));
	show({ kind: 'command', id: 'c', provider, timeout: 45 });
	expect(screen.getByText('usage.ps1')).toBeVisible();
	await click('Allow');
	expect(screen.getByRole('alert')).toHaveTextContent('not JSON');
	expect(mocks.approve).not.toHaveBeenCalled();
	await click('Allow');
	expect(mocks.read).toHaveBeenLastCalledWith(provider, 45);
	expect(mocks.approve).toHaveBeenCalledWith(provider);
});

it('lets the package ask what it always asks', async () => {
	const confirm = vi.fn(() => true);
	vi.stubGlobal('confirm', confirm);
	mocks.toggle.mockImplementation(async (_id, _on, ask: (message: string) => boolean) =>
		ask('Hosts?')
	);
	show({ kind: 'package', id: 'p', packageId: 'moon', name: 'Moon', parts: ['theme', 'network'] });
	expect(screen.getByText(/theme, network/)).toBeVisible();
	await click('Review');
	expect(mocks.toggle).toHaveBeenCalledWith('moon', true, expect.any(Function));
	expect(confirm).toHaveBeenCalledWith('Hosts?');
	vi.unstubAllGlobals();
});

it('opens where a message is dealt with, or puts it away', async () => {
	show(
		{ kind: 'problem', id: 'm', title: 'MQTT', text: 'Down.', opens: { plugin: 'mqtt' } },
		{ kind: 'update', id: 'u', version: '9.0.0' }
	);
	expect(screen.queryByText('Needs your approval')).toBeNull();
	await click('Open settings');
	expect(onOpen).toHaveBeenCalledWith({ plugin: 'mqtt' });
	await click('Download');
	expect(mocks.release).toHaveBeenCalledWith('https://release');
	fireEvent.click(screen.getAllByRole('button', { name: 'Dismiss' })[0]);
	expect(dismissedStore.getSnapshot()).toEqual(['m']);
});

it('says when the download page did not open', async () => {
	mocks.release.mockResolvedValueOnce(false);
	show({ kind: 'update', id: 'u', version: '9.0.0' });
	await click('Download');
	expect(screen.getByRole('alert')).toHaveTextContent('The download page didn’t open.');
});

it('has no button for a problem that Studio cannot solve', () => {
	show({ kind: 'problem', id: 'c', title: 'Codex usage', text: 'Not installed.', opens: null });
	expect(screen.queryByRole('button', { name: 'Open settings' })).toBeNull();
	expect(screen.getByRole('button', { name: 'Dismiss' })).toBeVisible();
});

it('keeps saying what it waits for after another page was shown', async () => {
	mocks.keychain.mockReturnValueOnce(new Promise(() => undefined));
	const view = show({ kind: 'claude', id: 'claude' });
	await click('Allow');
	view.unmount();
	show({ kind: 'claude', id: 'claude' });
	expect(screen.getByRole('button', { name: 'Allow' })).toBeDisabled();
	expect(screen.getByText('Waiting for macOS…')).toBeVisible();
});

it('moves the focus on when an item leaves with it', () => {
	const item: InboxItem = { kind: 'claude', id: 'claude' };
	const view = show(item);
	screen.getByRole('button', { name: 'Not now' }).focus();
	view.rerender(<InboxPage items={[]} onOpen={onOpen} />);
	expect(document.activeElement).toHaveClass('st-inbox');
});

it('leaves the focus where it is otherwise', () => {
	const view = show({ kind: 'claude', id: 'claude' }, { kind: 'update', id: 'u', version: '9' });
	const later = screen.getByRole('button', { name: 'Not now' });
	later.focus();
	view.rerender(<InboxPage items={[{ kind: 'claude', id: 'claude' }]} onOpen={onOpen} />);
	expect(later).toHaveFocus();
});

it('has the log as its other view', async () => {
	show({ kind: 'claude', id: 'claude' });
	expect(screen.queryByText('The log')).toBeNull();
	await click('Logs');
	expect(screen.getByText('The log')).toBeVisible();
	expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
	expect(screen.getByRole('button', { name: 'Logs' })).toHaveAttribute('aria-pressed', 'true');
	await click('Waiting');
	expect(screen.getByRole('button', { name: 'Allow' })).toBeVisible();
});
