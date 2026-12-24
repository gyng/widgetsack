import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, waitFor } from '@testing-library/react';

// Mock the RSS Tauri command adapter so the panel runs without a backend. Each fn is a spy so we
// can assert call args + ordering (Save must save → restart to apply the new config
// to the running poll task). Public feeds — nothing here is secret.
vi.mock('./rss-commands', () => ({
	rssConfigStatus: vi.fn(() =>
		Promise.resolve({
			configured: true,
			url: 'https://example.com/feed.xml',
			count: 12,
			title: 'My Headlines',
			pollSeconds: 1800
		})
	),
	saveRssConfig: vi.fn(() => Promise.resolve()),
	rssConnect: vi.fn(() => Promise.resolve()),
	rssReconnect: vi.fn(() => Promise.resolve())
}));

import RssSettings from './RssSettings';
import { rssConfigStatus, rssConnect, rssReconnect, saveRssConfig } from './rss-commands';
import { renderWithHub } from '../testHub';

const renderPanel = () => renderWithHub(<RssSettings />);

beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(rssConfigStatus).mockResolvedValue({
		configured: true,
		url: 'https://example.com/feed.xml',
		count: 12,
		title: 'My Headlines',
		pollSeconds: 1800
	});
});

describe('RssSettings', () => {
	it('prefills every field from rss_config_status (pollSeconds → minutes)', async () => {
		const { container } = renderPanel();
		const url = container.querySelector('input[type="text"]') as HTMLInputElement;
		await waitFor(() => expect(url.value).toBe('https://example.com/feed.xml'));
		const texts = container.querySelectorAll('input[type="text"]');
		expect((texts[1] as HTMLInputElement).value).toBe('My Headlines'); // title
		const numbers = container.querySelectorAll('input[type="number"]');
		expect((numbers[0] as HTMLInputElement).value).toBe('12'); // headline count
		expect((numbers[1] as HTMLInputElement).value).toBe('30'); // 1800s / 60 = 30 min
		// "configured" state reflected next to the badge.
		// The live feed is started in the studio window for the badge.
		expect(rssConnect).toHaveBeenCalled();
	});

	it('when unconfigured, defaults empty and zero fields', async () => {
		vi.mocked(rssConfigStatus).mockResolvedValueOnce({
			configured: false,
			url: '',
			count: 0, // falsy → default 8
			title: '',
			pollSeconds: 0 // falsy → default 900 → 15 min
		});
		const { container } = renderPanel();
		await act(async () => {});
		const numbers = container.querySelectorAll('input[type="number"]');
		expect((numbers[0] as HTMLInputElement).value).toBe('8'); // default headline count
		expect((numbers[1] as HTMLInputElement).value).toBe('15'); // default 900s / 60
	});

	it('flags an invalid (non-http) URL and disables Save', async () => {
		const { container, getByText, queryByText } = renderPanel();
		const url = container.querySelector('input[type="text"]') as HTMLInputElement;
		await waitFor(() => expect(url.value).toBe('https://example.com/feed.xml'));
		expect(queryByText(/Enter a full http/)).toBeNull(); // valid to start
		fireEvent.change(url, { target: { value: 'ftp://nope' } });
		expect(getByText(/Enter a full http/)).toBeTruthy();
		expect(url.getAttribute('aria-invalid')).toBe('true');
		expect((getByText('Save') as HTMLButtonElement).disabled).toBe(true);
	});

	it('saves (clamping count + minutes→seconds) then restarts in order (save → restart)', async () => {
		const { container, getByLabelText, getByText } = renderPanel();
		const url = container.querySelector('input[type="text"]') as HTMLInputElement;
		await waitFor(() => expect(url.value).toBe('https://example.com/feed.xml'));
		// Push count past its max (30) to prove the clamp on save.
		const count = container.querySelectorAll('input[type="number"]')[0] as HTMLInputElement;
		fireEvent.change(count, { target: { value: '99' } });
		fireEvent.change(getByLabelText('Title'), { target: { value: 'News' } });
		fireEvent.change(getByLabelText('Refresh, minutes'), { target: { value: '10' } });
		fireEvent.click(getByText('Save'));

		await waitFor(() =>
			expect(saveRssConfig).toHaveBeenCalledWith({
				url: 'https://example.com/feed.xml',
				count: 30, // clamped to the 1..30 range
				title: 'News',
				pollSeconds: 600 // 10 min × 60
			})
		);
		await waitFor(() => expect(rssReconnect).toHaveBeenCalled());
		const save = vi.mocked(saveRssConfig).mock.invocationCallOrder[0];
		const restart = vi.mocked(rssReconnect).mock.invocationCallOrder[0];

		expect(save).toBeLessThan(restart);

		expect(await waitFor(() => getByText('Saved'))).toBeTruthy();
	});
});
