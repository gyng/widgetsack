import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { InboxItem } from '../core/inbox';
import { usageProviders } from '../core/aiUsage';
import { appUpdateStore, putUpdateAside, updateAsideStore } from '../appUpdate';
import { dismissedStore, toldStore } from './inboxState';
import Toasts from './Toasts';

const invoke = vi.hoisted(() => vi.fn(async () => null));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: async () => () => undefined }));

const show = (props: Partial<Parameters<typeof Toasts>[0]> = {}) => (
	<Toasts inbox={[]} inboxOpen={false} onInbox={vi.fn()} onSettings={vi.fn()} {...props} />
);
const url = 'https://github.com/gyng/widgetsack/releases/tag/v1.2.0';
const found = (latest: string, updateAvailable = true) =>
	act(() => appUpdateStore.set({ current: '1.1.0', latest, url, updateAvailable }));
beforeEach(() => {
	invoke.mockClear();
	localStorage.clear();
	updateAsideStore.set(null);
	appUpdateStore.set(null);
	dismissedStore.set([]);
	toldStore.set([]);
});
afterEach(() => appUpdateStore.set(null));

it('links to the download of a new version, and leads to the settings', () => {
	const onSettings = vi.fn();
	render(show({ onSettings }));
	expect(screen.queryByRole('button')).toBeNull();
	found('1.1.0', false);
	expect(screen.queryByRole('button')).toBeNull();
	found('1.2.0');
	expect(screen.getByRole('status')).toHaveTextContent('Version 1.2.0 is available.');
	fireEvent.click(screen.getByRole('button', { name: 'Download' }));
	expect(invoke).toHaveBeenCalledWith('open_url', { url });
	fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
	expect(onSettings).toHaveBeenCalledOnce();
});

it('hides until Studio is opened again on Not now', () => {
	const { unmount } = render(show());
	found('1.2.0');
	fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
	expect(screen.queryByRole('button')).toBeNull();
	unmount();
	expect(dismissedStore.getSnapshot()).toEqual(['update:1.2.0']); // in the Inbox too
	dismissedStore.set([]);
	render(show());
	expect(screen.getByRole('button', { name: 'Download' })).toBeVisible();
});

it('stays away for a skipped version, and comes back for the next', () => {
	render(show());
	found('1.2.0');
	fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
	expect(screen.queryByRole('button')).toBeNull();
	expect(localStorage.getItem('widgetsack.studio.updateAside')).toBe('1.2.0');
	found('1.3.0');
	expect(screen.getByRole('button', { name: 'Download' })).toBeVisible();
	act(() => putUpdateAside('1.3.0'));
	expect(screen.queryByRole('button')).toBeNull();
});

it('stays quiet while the Inbox shows the same', () => {
	const view = render(show({ inboxOpen: true }));
	found('1.2.0');
	expect(screen.queryByRole('button')).toBeNull();
	view.rerender(show());
	expect(screen.getByRole('button', { name: 'Download' })).toBeVisible();
});

const claude: InboxItem = { kind: 'claude', id: 'claude' };
const [provider] = usageProviders([{ source: 'command', label: 'Team', command: 'x' }]);
const command: InboxItem = { kind: 'command', id: 'command:x', provider };
const problem: InboxItem = { kind: 'problem', id: 'p', title: 'MQTT', text: 'Off', opens: null };

it('tells about approvals before a new version, and leads to the Inbox', () => {
	const onInbox = vi.fn();
	const view = render(show({ inbox: [problem], onInbox }));
	expect(screen.queryByRole('button')).toBeNull(); // problems wait in the Inbox
	found('1.2.0');
	view.rerender(show({ inbox: [claude, problem], onInbox }));
	expect(screen.getByRole('status')).toHaveTextContent('Claude usage needs your approval.');
	expect(screen.queryByRole('button', { name: 'Download' })).toBeNull();
	view.rerender(show({ inbox: [claude, command], onInbox }));
	expect(screen.getByRole('status')).toHaveTextContent('2 things need your approval.');
	fireEvent.click(screen.getByRole('button', { name: 'Open Inbox' }));
	expect(onInbox).toHaveBeenCalledOnce();
	fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
	expect(screen.getByRole('button', { name: 'Download' })).toBeVisible();
	// Still in the Inbox, and not told again while its command is being typed.
	view.rerender(show({ inbox: [claude, { ...command, id: 'command:xy' }], onInbox }));
	expect(screen.queryByRole('button', { name: 'Open Inbox' })).toBeNull();
});

it('does not tell about approvals already seen in the Inbox', () => {
	const view = render(show({ inbox: [claude], inboxOpen: true }));
	expect(screen.queryByRole('button')).toBeNull();
	view.rerender(show({ inbox: [claude] }));
	expect(screen.queryByRole('button')).toBeNull();
	view.rerender(show({ inbox: [claude, command] }));
	expect(screen.getByRole('status')).toHaveTextContent('Team usage command needs your approval.');
	// Allowed, and later changed to another command.
	fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
	view.rerender(show({ inbox: [claude] }));
	view.rerender(show({ inbox: [claude, { ...command, id: 'command:y' }] }));
	expect(screen.getByRole('status')).toHaveTextContent('Team usage command needs your approval.');
});
