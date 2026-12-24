import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, waitFor } from '@testing-library/react';

// Mock the Agenda Tauri command adapter so the panel runs without a backend. Each fn is a spy so we can
// assert call args + ordering (Save must save → restart). The feed URL is a secret held
// write-only: the status carries only its host, and a blank field on save keeps the saved feed.
vi.mock('./agenda-commands', () => ({
	agendaConfigStatus: vi.fn(() =>
		Promise.resolve({
			configured: true,
			host: 'calendar.example.com',
			title: 'Work',
			pollSeconds: 1800
		})
	),
	saveAgendaConfig: vi.fn(() => Promise.resolve()),
	agendaConnect: vi.fn(() => Promise.resolve()),
	agendaReconnect: vi.fn(() => Promise.resolve())
}));

import AgendaSettings, { hostOf } from './AgendaSettings';
import {
	agendaConfigStatus,
	agendaConnect,
	agendaReconnect,
	saveAgendaConfig
} from './agenda-commands';
import { renderWithHub } from '../testHub';

const renderPanel = () => renderWithHub(<AgendaSettings />);

beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(agendaConfigStatus).mockResolvedValue({
		configured: true,
		host: 'calendar.example.com',
		title: 'Work',
		pollSeconds: 1800
	});
});

describe('hostOf', () => {
	it('extracts the hostname from https and webcal feeds, empty when unparseable', () => {
		expect(hostOf('https://calendar.google.com/calendar/ical/x/basic.ics')).toBe(
			'calendar.google.com'
		);
		expect(hostOf('webcal://cal.example/feed.ics')).toBe('cal.example');
		expect(hostOf('not a url')).toBe('');
	});
});

describe('AgendaSettings', () => {
	it('prefills the form from agenda_config_status (URL stays blank, host in the placeholder) and starts the live feed', async () => {
		const { container } = renderPanel();
		const url = container.querySelector('input[inputmode="url"]') as HTMLInputElement;
		await waitFor(() => expect(url.placeholder).toContain('Saved (calendar.example.com)'));
		expect(url.value).toBe(''); // the secret is never read back
		expect(url.type).toBe('password');
		const title = container.querySelector('input[placeholder="Agenda"]') as HTMLInputElement;
		expect(title.value).toBe('Work');
		// pollSeconds is shown as minutes (1800s → 30min).
		const poll = container.querySelector('input[type="number"]') as HTMLInputElement;
		expect(poll.value).toBe('30');
		// The studio panel kicks the poll task so the badge has a live status to read.
		expect(agendaConnect).toHaveBeenCalled();
	});

	it('when unconfigured, shows an empty URL with a URL-shaped placeholder; Save is disabled until a URL is typed', async () => {
		vi.mocked(agendaConfigStatus).mockResolvedValue({
			configured: false,
			host: '',
			title: '',
			pollSeconds: 1800
		});
		const { container, getByRole } = renderPanel();
		await act(async () => {});
		const url = container.querySelector('input[inputmode="url"]') as HTMLInputElement;
		expect(url.value).toBe('');
		expect(url.placeholder).toContain('https://');
		// no saved feed + blank field → nothing to keep → Save stays disabled
		expect(getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true);
	});

	it('flags a non-URL value and disables Save', async () => {
		const { container, getByRole } = renderPanel();
		const url = container.querySelector('input[inputmode="url"]') as HTMLInputElement;
		await waitFor(() => expect(url.placeholder).toContain('Saved'));
		fireEvent.change(url, { target: { value: 'not-a-url' } });
		expect(url.getAttribute('aria-invalid')).toBe('true');
		const save = getByRole('button', { name: 'Save' });
		expect(save.hasAttribute('disabled')).toBe(true);
		// A bad URL must not reach the backend.
		fireEvent.click(save);
		expect(saveAgendaConfig).not.toHaveBeenCalled();
	});

	it('accepts a webcal:// URL as valid', async () => {
		const { container, getByRole } = renderPanel();
		const url = container.querySelector('input[inputmode="url"]') as HTMLInputElement;
		await waitFor(() => expect(url.placeholder).toContain('Saved'));
		fireEvent.change(url, { target: { value: 'webcal://cal.example/feed.ics' } });
		expect(url.getAttribute('aria-invalid')).toBe('false');
		expect(getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(false);
	});

	it('saves the trimmed config (minutes → seconds) then restarts the task in order, clearing the field', async () => {
		const { container, getByRole } = renderPanel();
		const url = container.querySelector('input[inputmode="url"]') as HTMLInputElement;
		await waitFor(() => expect(url.placeholder).toContain('Saved'));
		// Leading/trailing whitespace is trimmed before it crosses the bridge.
		fireEvent.change(url, { target: { value: '  https://new.example/feed.ics  ' } });
		const title = container.querySelector('input[placeholder="Agenda"]') as HTMLInputElement;
		fireEvent.change(title, { target: { value: 'Personal' } });
		const poll = container.querySelector('input[type="number"]') as HTMLInputElement;
		fireEvent.change(poll, { target: { value: '45' } });

		fireEvent.click(getByRole('button', { name: 'Save' }));

		await waitFor(() =>
			expect(saveAgendaConfig).toHaveBeenCalledWith({
				url: 'https://new.example/feed.ics',
				title: 'Personal',
				pollSeconds: 2700 // 45 minutes
			})
		);
		await waitFor(() => expect(agendaReconnect).toHaveBeenCalled());
		// Restart order: save → restart (the running task holds the old config).
		const save = vi.mocked(saveAgendaConfig).mock.invocationCallOrder[0];
		const restart = vi.mocked(agendaReconnect).mock.invocationCallOrder[0];

		expect(save).toBeLessThan(restart);

		// the secret is cleared from the field and the placeholder now names the NEW host
		await waitFor(() => expect(url.value).toBe(''));
		expect(url.placeholder).toContain('Saved (new.example)');
	});

	it('a blank URL on save keeps the saved feed (url: "") — the write-only contract', async () => {
		const { container, getByRole } = renderPanel();
		const url = container.querySelector('input[inputmode="url"]') as HTMLInputElement;
		await waitFor(() => expect(url.placeholder).toContain('Saved'));
		const title = container.querySelector('input[placeholder="Agenda"]') as HTMLInputElement;
		fireEvent.change(title, { target: { value: 'Renamed' } });
		fireEvent.click(getByRole('button', { name: 'Save' }));
		await waitFor(() =>
			expect(saveAgendaConfig).toHaveBeenCalledWith({
				url: '',
				title: 'Renamed',
				pollSeconds: 1800
			})
		);
		expect(url.placeholder).toContain('Saved (calendar.example.com)');
	});

	it('falls back to a 30-minute poll when the saved status has no pollSeconds', async () => {
		vi.mocked(agendaConfigStatus).mockResolvedValue({
			configured: true,
			host: '',
			title: '',
			pollSeconds: 0 // unset/zero → the || 1800 fallback → 30 minutes
		});
		const { container } = renderPanel();
		const poll = container.querySelector('input[type="number"]') as HTMLInputElement;
		await waitFor(() => expect(poll.value).toBe('30'));
	});
});

it('uses a generic saved placeholder when the stored feed has no hostname', async () => {
	vi.mocked(agendaConfigStatus).mockResolvedValueOnce({
		configured: true,
		host: '',
		title: '',
		pollSeconds: 1800
	});
	const { container } = renderPanel();
	await waitFor(() =>
		expect(
			(container.querySelector('input[inputmode="url"]') as HTMLInputElement).placeholder
		).toContain('Saved')
	);
});
