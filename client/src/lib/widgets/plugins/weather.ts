// The Weather plugin: a server-side Open-Meteo source (widgetsack/src/weather.rs), a settings panel
// (location + units), and a Weather widget. Calling `registerWeatherPlugin()` (via plugins/index.ts)
// registers the source + the settings panel + the `weather` widget type. Conditions also bind as
// `weather.*` sensors on the built-in Text / Gauge meters.

import { registerPlugin } from '../plugin';
import { settingsPane } from '../settingsPane';
import { weatherSource } from './weather-source';
import { weatherIds } from '../../core/weatherPlace';
import type { ConfigField } from '../../core/widget';
import Weather from '../meters/Weather';
import SunMoon from '../meters/SunMoon';
import AirQuality from '../meters/AirQuality';
import { asMeter } from '../registry';

const placeField: ConfigField = {
	key: 'place',
	label: 'place',
	kind: 'place',
	default: '',
	group: 'Data',
	help: 'show another place, written "latitude,longitude name", e.g. "51.51,-0.13 London" (blank = your location in Plugins → Weather)'
};

export const registerWeatherPlugin = (): void =>
	registerPlugin({
		id: 'weather',
		name: 'Weather',
		description: 'The weather where you are, from open-meteo.com. It needs no account.',
		sources: [weatherSource],
		setup: 'Set location',
		settings: settingsPane(() => import('./WeatherSettings')),
		statusSensor: 'weather.status',
		widgets: [
			{
				meta: {
					// Multi-sensor (binds:'none'): the `sensors` map binds the fixed weather.* ids; WidgetHost
					// passes the meter a props-only `sensors` snapshot.
					type: 'weather',
					category: 'Weather and news',
					binds: 'none',
					sensors: (config) => {
						// The forecast strip subscribes weather.day.N.* for the configured days (backend ≤7).
						const map: Record<string, string> = {
							status: 'weather.status', // loading / error vs. "no location" in the empty state
							temp: 'weather.temp',
							apparent: 'weather.apparent',
							humidity: 'weather.humidity',
							wind: 'weather.wind',
							code: 'weather.code',
							is_day: 'weather.is_day',
							high: 'weather.high',
							low: 'weather.low',
							unit: 'weather.unit'
						};
						const days = Math.max(0, Math.min(7, Math.floor(Number(config?.forecastDays ?? 0))));
						for (let i = 0; i < days; i++) {
							map[`d${i}high`] = `weather.day.${i}.high`;
							map[`d${i}low`] = `weather.day.${i}.low`;
							map[`d${i}code`] = `weather.day.${i}.code`;
						}
						return weatherIds(map, config);
					},
					label: 'Weather',
					description:
						'The weather where you are, or in another place: now, today’s high and low, and a forecast.',
					defaultSize: { w: 220, h: 160 },
					defaultConfig: { showHiLo: true, showDetail: true, forecastDays: 5 },
					configFields: [
						placeField,
						{
							key: 'showHiLo',
							label: 'today high / low',
							kind: 'toggle',
							group: 'Appearance',
							help: 'show today’s high / low beside the temperature'
						},
						{
							key: 'showDetail',
							label: 'feels-like / humidity / wind',
							kind: 'toggle',
							group: 'Appearance',
							help: 'show the feels-like temperature, humidity and wind line'
						},
						{
							key: 'forecastDays',
							label: 'forecast days',
							kind: 'number',
							min: 0,
							max: 7,
							step: 1,
							group: 'Data',
							help: 'how many days of forecast to show below (0 = off; up to 7)'
						},
						{
							key: 'color',
							label: 'accent',
							kind: 'color',
							group: 'Appearance',
							help: 'temperature / icon color (blank = theme accent)'
						}
					]
				},
				component: asMeter(Weather)
			},
			{
				// Sun & Moon: sunrise/sunset from the weather source + a wall-clock moon phase. binds:'none',
				// multi-sensor — the sensors map binds weather.sun.{rise,set}; the moon needs no backend.
				meta: {
					type: 'sunmoon',
					category: 'Extras',
					binds: 'none',
					sensors: (config) =>
						weatherIds(
							{
								status: 'weather.status',
								rise: 'weather.sun.rise',
								set: 'weather.sun.set'
							},
							config
						),
					label: 'Sun & Moon',
					description:
						'Show sunrise and sunset for your location or another place. Show the current moon phase and illumination.',
					defaultSize: { w: 210, h: 64 },
					defaultConfig: { showSun: true, showMoon: true },
					configFields: [
						placeField,
						{
							key: 'showSun',
							label: 'sunrise / sunset',
							kind: 'toggle',
							group: 'Appearance',
							help: 'show today’s sunrise + sunset times'
						},
						{
							key: 'showMoon',
							label: 'moon phase',
							kind: 'toggle',
							group: 'Appearance',
							help: 'show the current moon phase + illumination'
						},
						{
							key: 'color',
							label: 'accent',
							kind: 'color',
							group: 'Appearance',
							help: 'sun / moon icon color (blank = theme accent)'
						}
					]
				},
				component: asMeter(SunMoon)
			},
			{
				// Air Quality: European AQI + PM2.5 (separate Open-Meteo air-quality endpoint) and the UV
				// index (from the forecast current). binds:'none', multi-sensor.
				meta: {
					type: 'airquality',
					category: 'Weather and news',
					binds: 'none',
					sensors: (config) =>
						weatherIds(
							{
								status: 'weather.status',
								aqi: 'weather.air.aqi',
								pm25: 'weather.air.pm25',
								uv: 'weather.uv'
							},
							config
						),
					label: 'Air Quality',
					description:
						'Show the European Air Quality Index, PM2.5, and UV index for your location or another place.',
					defaultSize: { w: 190, h: 86 },
					defaultConfig: { showPm: true, showUv: true },
					configFields: [
						placeField,
						{
							key: 'showPm',
							label: 'PM2.5',
							kind: 'toggle',
							group: 'Appearance',
							help: 'show the PM2.5 reading'
						},
						{
							key: 'showUv',
							label: 'UV index',
							kind: 'toggle',
							group: 'Appearance',
							help: 'show the UV index'
						},
						{
							key: 'color',
							label: 'accent',
							kind: 'color',
							group: 'Appearance',
							help: 'AQI band color override (blank = color-coded by band)'
						}
					]
				},
				component: asMeter(AirQuality)
			}
		]
	});
