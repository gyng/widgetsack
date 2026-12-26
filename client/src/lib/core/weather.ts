// Pure WMO weather-code → label + icon mapping for the Weather widget. No React/DOM, unit-tested.
// Codes are the WMO 4677 set Open-Meteo returns in `weather_code`; `isDay` swaps the clear/partly
// glyphs to their night form. An unknown code falls back to a neutral placeholder.
import { localeDayNames } from './format';
import { t } from './i18n';

export type WeatherInfo = { label: string; icon: string };

export function weatherInfo(code: number, isDay = true): WeatherInfo {
	const night = !isDay;
	switch (code) {
		case 0:
			return { label: 'Clear', icon: night ? 'moon' : 'sun' };
		case 1:
			return { label: 'Mainly clear', icon: night ? 'moon' : 'weather' };
		case 2:
			return { label: 'Partly cloudy', icon: night ? 'cloud' : 'weather' };
		case 3:
			return { label: 'Overcast', icon: 'cloud' };
		case 45:
		case 48:
			return { label: 'Fog', icon: 'fog' };
		case 51:
		case 53:
		case 55:
			return { label: 'Drizzle', icon: 'rain' };
		case 56:
		case 57:
			return { label: 'Freezing drizzle', icon: 'rain' };
		case 61:
		case 63:
		case 65:
			return { label: 'Rain', icon: 'rain' };
		case 66:
		case 67:
			return { label: 'Freezing rain', icon: 'rain' };
		case 71:
		case 73:
		case 75:
			return { label: 'Snow', icon: 'snow' };
		case 77:
			return { label: 'Snow grains', icon: 'snow' };
		case 80:
		case 81:
		case 82:
			return { label: 'Rain showers', icon: 'rain' };
		case 85:
		case 86:
			return { label: 'Snow showers', icon: 'snow' };
		case 95:
			return { label: 'Thunderstorm', icon: 'storm' };
		case 96:
		case 99:
			return { label: 'Thunderstorm + hail', icon: 'rain' };
		default:
			return { label: '—', icon: 'help' };
	}
}

/** Column label for a forecast day: "Today" for offset 0, else the 3-letter weekday computed from
 * `baseMs` (passed in, so the helper stays pure + testable). */
export function forecastDayLabel(offsetDays: number, baseMs: number): string {
	if (offsetDays <= 0) return t('Today');
	return localeDayNames()[new Date(baseMs + offsetDays * 86_400_000).getDay()];
}

export type ForecastCell = { code: number | null; high: number | null; low: number | null };
export type ForecastDay = ForecastCell & { label: string; info: WeatherInfo };

/** The local calendar day, as a day number. */
function localDay(ms: number): number {
	const d = new Date(ms);
	return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
}

/** Decorate raw per-day cells with a column label + day-icon. Index 0 is the day they were fetched
 * (`fetchedMs`), so days that have passed since are left out until the next fetch. Pure (clock in).
 * Forecast icons use the day glyph — a daily summary has no night variant. */
export function labelForecast(
	cells: ForecastCell[],
	baseMs: number,
	fetchedMs = baseMs
): ForecastDay[] {
	const passed = Math.max(0, localDay(baseMs) - localDay(fetchedMs));
	return cells.slice(passed).map((c, i) => ({
		...c,
		label: forecastDayLabel(i, baseMs),
		info: c.code == null ? { label: '—', icon: 'help' } : weatherInfo(c.code, true)
	}));
}
