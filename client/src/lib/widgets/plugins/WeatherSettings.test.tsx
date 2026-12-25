import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, waitFor } from '@testing-library/react';

// Mock the weather Tauri command adapter so the panel runs without a backend. Each fn is a spy so we
// can assert call args + ordering (Save must save → restart). Open-Meteo is keyless, so
// there's no secret field — the form is just location + units + refresh.
vi.mock('./weather-commands', () => ({
	findPlaces: vi.fn(),
	weatherConfigStatus: vi.fn(() =>
		Promise.resolve({
			configured: true,
			latitude: 51.5072,
			longitude: -0.1276,
			unit: 'fahrenheit',
			pollSeconds: 1800
		})
	),
	saveWeatherConfig: vi.fn(() => Promise.resolve()),
	weatherConnect: vi.fn(() => Promise.resolve()),
	weatherReconnect: vi.fn(() => Promise.resolve())
}));

import WeatherSettings from './WeatherSettings';
import {
	findPlaces,
	saveWeatherConfig,
	weatherConfigStatus,
	weatherConnect,
	weatherReconnect
} from './weather-commands';
import { renderWithHub } from '../testHub';

const renderPanel = () => renderWithHub(<WeatherSettings />);

beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(weatherConfigStatus).mockResolvedValue({
		configured: true,
		latitude: 51.5072,
		longitude: -0.1276,
		unit: 'fahrenheit',
		pollSeconds: 1800
	});
});

describe('WeatherSettings', () => {
	it('prefills the form from weather_config_status and starts the live feed', async () => {
		const { container, getByLabelText } = renderPanel();
		const lat = container.querySelector('input[placeholder="51.5072"]') as HTMLInputElement;
		const lon = container.querySelector('input[placeholder="-0.1276"]') as HTMLInputElement;
		await waitFor(() => expect(lat.value).toBe('51.5072'));
		expect(lon.value).toBe('-0.1276');
		// Units mirror the loaded config; poll seconds are shown as minutes (1800s → 30min).
		expect(getByLabelText('Units')).toHaveTextContent('Fahrenheit');
		const poll = container.querySelector('input[type="number"]') as HTMLInputElement;
		expect(poll.value).toBe('30');
		// The studio panel kicks the poll task so the badge has a live status to read.
		expect(weatherConnect).toHaveBeenCalled();
	});

	it('shows blank coordinates and the default refresh when unconfigured', async () => {
		vi.mocked(weatherConfigStatus).mockResolvedValue({
			configured: false,
			latitude: 0,
			longitude: 0,
			unit: 'celsius',
			pollSeconds: 900
		});
		const { container } = renderPanel();
		await act(async () => {});
		// Falsy lat/lon (0) round-trip to empty fields; default unit + 900s → 15min.
		const lat = container.querySelector('input[placeholder="51.5072"]') as HTMLInputElement;
		expect(lat.value).toBe('');
		const poll = container.querySelector('input[type="number"]') as HTMLInputElement;
		await waitFor(() => expect(poll.value).toBe('15'));
	});

	it('fills in the coordinates of a place found by name', async () => {
		const { getByRole, getByLabelText, findByRole, findByText, queryByText } = renderPanel();
		await waitFor(() => expect(getByLabelText('Latitude')).toHaveValue('51.5072'));
		const place = getByRole('textbox', { name: 'Place' });
		const find = async (query: string) => {
			fireEvent.change(place, { target: { value: query } });
			await act(async () => fireEvent.submit(place.closest('form')!));
		};
		await find('  ');
		expect(findPlaces).not.toHaveBeenCalled();

		vi.mocked(findPlaces).mockRejectedValueOnce('offline');
		await find('Berlin');
		expect(await findByText(/offline/)).toBeTruthy();
		vi.mocked(findPlaces).mockResolvedValueOnce([]);
		await find('Berlni');
		expect(await findByText(/No place found/)).toBeTruthy();
		expect(queryByText(/offline/)).toBeNull();

		let answer!: (places: Awaited<ReturnType<typeof findPlaces>>) => void;
		vi.mocked(findPlaces).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		await find('Berlin');
		expect(getByRole('button', { name: 'Finding…' })).toBeDisabled();
		await act(async () =>
			answer([{ name: 'Berlin', area: 'Germany', latitude: 52.52, longitude: 13.41 }])
		);
		fireEvent.click(await findByRole('button', { name: /Berlin/ }));
		expect(place).toHaveValue('Berlin, Germany');
		expect(getByLabelText('Latitude')).toHaveValue('52.52');
		expect(getByLabelText('Longitude')).toHaveValue('13.41');
	});

	it('flags an out-of-range latitude and disables Save', async () => {
		const { container, getByRole } = renderPanel();
		const lat = container.querySelector('input[placeholder="51.5072"]') as HTMLInputElement;
		await waitFor(() => expect(lat.value).toBe('51.5072'));
		fireEvent.change(lat, { target: { value: '999' } });
		expect(lat.getAttribute('aria-invalid')).toBe('true');
		const save = getByRole('button', { name: 'Save' });
		expect(save.hasAttribute('disabled')).toBe(true);
		// A bad value must not reach the backend.
		fireEvent.click(save);
		expect(saveWeatherConfig).not.toHaveBeenCalled();
	});

	it('flags an out-of-range longitude', async () => {
		const { container } = renderPanel();
		const lon = container.querySelector('input[placeholder="-0.1276"]') as HTMLInputElement;
		await waitFor(() => expect(lon.value).toBe('-0.1276'));
		fireEvent.change(lon, { target: { value: '-500' } });
		expect(lon.getAttribute('aria-invalid')).toBe('true');
	});

	it('saves the parsed numeric config (minutes → seconds) then restarts the task in order', async () => {
		const { container, getByLabelText, getByRole } = renderPanel();
		const lat = container.querySelector('input[placeholder="51.5072"]') as HTMLInputElement;
		await waitFor(() => expect(lat.value).toBe('51.5072'));
		fireEvent.click(getByLabelText('Units'));
		fireEvent.click(getByRole('option', { name: /Celsius/ }));
		const poll = container.querySelector('input[type="number"]') as HTMLInputElement;
		fireEvent.change(poll, { target: { value: '20' } });

		fireEvent.click(getByRole('button', { name: 'Save' }));

		await waitFor(() =>
			expect(saveWeatherConfig).toHaveBeenCalledWith({
				latitude: 51.5072,
				longitude: -0.1276,
				unit: 'celsius',
				pollSeconds: 1200 // 20 minutes
			})
		);
		await waitFor(() => expect(weatherReconnect).toHaveBeenCalled());
		// Restart order: save → restart (the running task holds the old config).
		const save = vi.mocked(saveWeatherConfig).mock.invocationCallOrder[0];
		const restart = vi.mocked(weatherReconnect).mock.invocationCallOrder[0];

		expect(save).toBeLessThan(restart);
	});

	it('falls back to celsius + a 15-minute poll when the saved status has neither', async () => {
		vi.mocked(weatherConfigStatus).mockResolvedValue({
			configured: false,
			latitude: 0,
			longitude: 0,
			unit: '', // unset → the || 'celsius' fallback
			pollSeconds: 0 // unset → the || 900 fallback → 15 minutes
		});
		const { container, getByLabelText } = renderPanel();
		await waitFor(() => expect(weatherConfigStatus).toHaveBeenCalled());
		const poll = container.querySelector('input[type="number"]') as HTMLInputElement;
		await waitFor(() => expect(poll.value).toBe('15'));
		expect(getByLabelText('Units')).toHaveTextContent('Celsius');
	});
});
