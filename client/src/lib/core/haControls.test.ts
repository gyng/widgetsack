import { describe, expect, it } from 'vitest';
import {
	brightnessToPct,
	climateNextHvacMode,
	climateNudge,
	climateSetFanMode,
	climateSetHvacMode,
	climateSetTemperature,
	climateUsesRange,
	coverSetPosition,
	entityDomain,
	fanSetPercentage,
	inputNumberSetValue,
	inputSelectOption,
	inputTextSetValue,
	mediaVolumeSet,
	lightBrightnessPct,
	lightColorTempKelvin,
	lightRgb,
	lightSupports
} from './haControls';

describe('haControls — light', () => {
	it('reads capabilities from supported_color_modes', () => {
		expect(lightSupports({ supported_color_modes: ['onoff'] }, 'brightness')).toBe(false);
		expect(lightSupports({ supported_color_modes: ['brightness'] }, 'brightness')).toBe(true);
		expect(lightSupports({ supported_color_modes: ['color_temp'] }, 'color_temp')).toBe(true);
		expect(lightSupports({ supported_color_modes: ['color_temp'] }, 'rgb')).toBe(false);
		expect(lightSupports({ supported_color_modes: ['rgbw'] }, 'rgb')).toBe(true);
	});

	it('converts brightness 0..255 to a percentage', () => {
		expect(brightnessToPct(undefined)).toBe(0);
		expect(brightnessToPct(0)).toBe(0);
		expect(brightnessToPct(255)).toBe(100);
		expect(brightnessToPct(128)).toBe(50);
	});

	it('builds turn_on with a clamped brightness_pct', () => {
		expect(lightBrightnessPct(50)).toEqual({ service: 'turn_on', data: { brightness_pct: 50 } });
		expect(lightBrightnessPct(150).data.brightness_pct).toBe(100);
		expect(lightBrightnessPct(-5).data.brightness_pct).toBe(0);
	});

	it('clamps color_temp_kelvin to the device range', () => {
		const attrs = { min_color_temp_kelvin: 2200, max_color_temp_kelvin: 4000 };
		expect(lightColorTempKelvin(3000, attrs).data.color_temp_kelvin).toBe(3000);
		expect(lightColorTempKelvin(9000, attrs).data.color_temp_kelvin).toBe(4000);
		expect(lightColorTempKelvin(1000, attrs).data.color_temp_kelvin).toBe(2200);
	});

	it('defaults the kelvin range to 2000..6500 when the device reports none', () => {
		expect(lightColorTempKelvin(10000, {}).data.color_temp_kelvin).toBe(6500);
		expect(lightColorTempKelvin(500, {}).data.color_temp_kelvin).toBe(2000);
	});

	it('treats a light with no supported_color_modes as capability-less', () => {
		expect(lightSupports({}, 'brightness')).toBe(false);
		expect(lightSupports({}, 'color_temp')).toBe(false);
		expect(lightSupports({}, 'rgb')).toBe(false);
	});

	it('clamps rgb components to 0..255', () => {
		expect(lightRgb(300, -10, 128).data.rgb_color).toEqual([255, 0, 128]);
	});
});

describe('haControls — climate', () => {
	it('detects single-setpoint vs range', () => {
		expect(climateUsesRange({ temperature: 21 })).toBe(false);
		expect(climateUsesRange({ target_temp_high: 24, target_temp_low: 18 })).toBe(true);
		// Only one side of the range set still counts as a range setpoint.
		expect(climateUsesRange({ target_temp_low: 18 })).toBe(true);
	});

	it('builds set_temperature clamped to min/max', () => {
		const attrs = { min_temp: 10, max_temp: 30 };
		expect(climateSetTemperature(21, attrs).data.temperature).toBe(21);
		expect(climateSetTemperature(99, attrs).data.temperature).toBe(30);
		expect(climateSetTemperature(0, attrs).data.temperature).toBe(10);
	});

	it('defaults min/max to 7..35 when the entity reports no range', () => {
		expect(climateSetTemperature(21, {}).data.temperature).toBe(21);
		expect(climateSetTemperature(99, {}).data.temperature).toBe(35);
		expect(climateSetTemperature(0, {}).data.temperature).toBe(7);
	});

	it('nudges the setpoint by ± one step from the current target', () => {
		const attrs = { temperature: 21, target_temp_step: 0.5, min_temp: 7, max_temp: 35 };
		expect(climateNudge(attrs, 1).data.temperature).toBe(21.5);
		expect(climateNudge(attrs, -1).data.temperature).toBe(20.5);
		// Clamped at the max.
		expect(climateNudge({ temperature: 35, max_temp: 35 }, 1).data.temperature).toBe(35);
	});

	it('nudges from current_temperature when temperature is unset, or 20 when neither is set', () => {
		expect(climateNudge({ current_temperature: 18 }, 1).data.temperature).toBe(18.5);
		expect(climateNudge({}, 1).data.temperature).toBe(20.5);
	});

	it('builds set_hvac_mode', () => {
		expect(climateSetHvacMode('heat')).toEqual({
			service: 'set_hvac_mode',
			data: { hvac_mode: 'heat' }
		});
	});

	it('cycles to the next hvac mode, wrapping', () => {
		const attrs = { hvac_modes: ['off', 'cool', 'heat'] };
		expect(climateNextHvacMode(attrs, 'off')).toBe('cool');
		expect(climateNextHvacMode(attrs, 'heat')).toBe('off');
		// Unknown current / empty list → unchanged.
		expect(climateNextHvacMode(attrs, 'dry')).toBe('off');
		expect(climateNextHvacMode({}, 'cool')).toBe('cool');
	});

	it('builds set_fan_mode (A/C fan speed)', () => {
		expect(climateSetFanMode('high')).toEqual({
			service: 'set_fan_mode',
			data: { fan_mode: 'high' }
		});
	});
});

describe('haControls — fan / cover / input helpers', () => {
	it('builds fan.set_percentage clamped + rounded', () => {
		expect(fanSetPercentage(40)).toEqual({ service: 'set_percentage', data: { percentage: 40 } });
		expect(fanSetPercentage(140).data.percentage).toBe(100);
		expect(fanSetPercentage(-5).data.percentage).toBe(0);
	});

	it('builds cover.set_cover_position clamped + rounded', () => {
		expect(coverSetPosition(75)).toEqual({
			service: 'set_cover_position',
			data: { position: 75 }
		});
		expect(coverSetPosition(120).data.position).toBe(100);
	});

	it('builds input_number.set_value clamped to min/max', () => {
		const attrs = { min: 5, max: 30 };
		expect(inputNumberSetValue(20, attrs).data.value).toBe(20);
		expect(inputNumberSetValue(99, attrs).data.value).toBe(30);
		expect(inputNumberSetValue(0, attrs).data.value).toBe(5);
	});

	it('defaults input_number min/max to 0..100 when the helper reports none', () => {
		expect(inputNumberSetValue(50, {}).data.value).toBe(50);
		expect(inputNumberSetValue(150, {}).data.value).toBe(100);
		expect(inputNumberSetValue(-10, {}).data.value).toBe(0);
		// Fine steps are kept; only floating-point noise goes.
		expect(inputNumberSetValue(0.25, { step: 0.05 }).data.value).toBe(0.25);
		expect(inputNumberSetValue(0.1 + 0.2, { step: 0.01 }).data.value).toBe(0.3);
	});

	it('builds input_select.select_option + input_text.set_value', () => {
		expect(inputSelectOption('Home')).toEqual({
			service: 'select_option',
			data: { option: 'Home' }
		});
		expect(inputTextSetValue('hi')).toEqual({ service: 'set_value', data: { value: 'hi' } });
	});

	it('reads the domain from an entity_id', () => {
		expect(entityDomain('input_number.x')).toBe('input_number');
		expect(entityDomain('light.kitchen')).toBe('light');
		expect(entityDomain(undefined)).toBe('');
	});

	it('builds media_player.volume_set from a 0..100 percentage', () => {
		expect(mediaVolumeSet(40)).toEqual({ service: 'volume_set', data: { volume_level: 0.4 } });
		expect(mediaVolumeSet(150).data.volume_level).toBe(1);
		expect(mediaVolumeSet(-5).data.volume_level).toBe(0);
	});
});
