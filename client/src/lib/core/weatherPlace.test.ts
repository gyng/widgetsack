import { describe, expect, it } from 'vitest';
import { parsePlace, placeText, weatherIds, weatherSetup } from './weatherPlace';

describe('the place of a weather widget', () => {
	it('reads a position with or without a name', () => {
		expect(parsePlace('51.51,-0.13 London')).toEqual({
			latitude: 51.51,
			longitude: -0.13,
			name: 'London'
		});
		expect(parsePlace(' 1 , 103.8 ')).toEqual({ latitude: 1, longitude: 103.8, name: '' });
		for (const bad of ['London', '91,0', '0,181', '', undefined, 5])
			expect(parsePlace(bad)).toBeNull();
	});

	it('writes what it reads', () => {
		const text = placeText({ latitude: 35.6895, longitude: 139.69171, name: 'Tokyo' });
		expect(text).toBe('35.69,139.69 Tokyo');
		expect(placeText(parsePlace(text)!)).toBe(text);
		expect(placeText({ latitude: 1, longitude: 2, name: '' })).toBe('1.00,2.00');
	});

	it('gives a widget the readings of its own place', () => {
		const ids = { temp: 'weather.temp', aqi: 'weather.air.aqi' };
		expect(weatherIds(ids)).toBe(ids);
		expect(weatherIds(ids, { place: ' ' })).toBe(ids);
		expect(weatherIds(ids, { place: '51.51,-0.13 London' })).toEqual({
			temp: 'weather.at.5151_-13.temp',
			aqi: 'weather.at.5151_-13.air.aqi'
		});
		// Never the weather of somewhere else.
		expect(weatherIds(ids, { place: 'London' }).temp).toBe('weather.at.unknown.temp');
	});

	it('says what to set up', () => {
		expect(weatherSetup('London')).toEqual({ setup: 'Choose the place again in the settings.' });
		expect(weatherSetup('')).toEqual({ setup: 'Set your location', plugin: 'weather' });
		expect(weatherSetup('1,2')).toEqual({ setup: 'Set your location', plugin: 'weather' });
	});
});
