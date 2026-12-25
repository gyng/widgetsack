import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { appUpdateStore, putUpdateAside, updateAsideStore } from '../appUpdate';
import { dismissedStore } from './inboxState';
import UpdateToast from './UpdateToast';

const invoke = vi.hoisted(() => vi.fn(async () => null));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: async () => () => undefined }));

const url = 'https://github.com/gyng/widgetsack/releases/tag/v1.2.0';
const found = (latest: string, updateAvailable = true) =>
	act(() => appUpdateStore.set({ current: '1.1.0', latest, url, updateAvailable }));
beforeEach(() => {
	invoke.mockClear();
	localStorage.clear();
	updateAsideStore.set(null);
	appUpdateStore.set(null);
	dismissedStore.set([]);
});
afterEach(() => appUpdateStore.set(null));

it('links to the download of a new version, and leads to the settings', () => {
	const onSettings = vi.fn();
	render(<UpdateToast onSettings={onSettings} />);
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
	const { unmount } = render(<UpdateToast onSettings={vi.fn()} />);
	found('1.2.0');
	fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
	expect(screen.queryByRole('button')).toBeNull();
	unmount();
	expect(dismissedStore.getSnapshot()).toEqual(['update:1.2.0']); // in the Inbox too
	dismissedStore.set([]);
	render(<UpdateToast onSettings={vi.fn()} />);
	expect(screen.getByRole('button', { name: 'Download' })).toBeVisible();
});

it('stays away for a skipped version, and comes back for the next', () => {
	render(<UpdateToast onSettings={vi.fn()} />);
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
	const view = render(<UpdateToast onSettings={vi.fn()} quiet />);
	found('1.2.0');
	expect(screen.queryByRole('button')).toBeNull();
	view.rerender(<UpdateToast onSettings={vi.fn()} />);
	expect(screen.getByRole('button', { name: 'Download' })).toBeVisible();
});
