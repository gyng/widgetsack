import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, render, cleanup } from '@testing-library/react';
import Weather from './Weather';
import type { SensorState } from '../../core/telemetry';

afterEach(cleanup);
const scalar = (v: number): SensorState => ({ value: { kind: 'scalar', value: v }, history: [] });
const txt = (v: string): SensorState => ({ value: { kind: 'text', value: v }, history: [] });

describe('Weather meter', () => {
	it('shows temperature (with unit), condition, high/low, and detail', () => {
		const { container } = render(
			<Weather
				sensors={{
					temp: scalar(12),
					code: scalar(3), // overcast
					is_day: scalar(1),
					high: scalar(15),
					low: scalar(8),
					humidity: scalar(80),
					wind: scalar(14),
					apparent: scalar(10),
					unit: txt('C')
				}}
			/>
		);
		expect(container.querySelector('.wx-temp-val')?.textContent).toBe('12°C');
		expect(container.querySelector('.wx-cond')?.textContent).toBe('Overcast');
		expect(container.querySelector('.wx-hi')?.textContent).toBe('↑ 15°');
		expect(container.querySelector('.wx-lo')?.textContent).toBe('↓ 8°');
		expect(container.querySelector('.wx-detail')?.textContent).toContain('14 km/h');
		expect(container.querySelector('.wx-detail')?.textContent).toContain('feels 10°');
	});

	it('uses mph for fahrenheit and the night glyph', () => {
		const { container } = render(
			<Weather
				sensors={{
					temp: scalar(70),
					code: scalar(0),
					is_day: scalar(0),
					wind: scalar(9),
					unit: txt('F')
				}}
			/>
		);
		expect(container.querySelector('.wx-temp-val')?.textContent).toBe('70°F');
		expect(container.querySelector('.wx-icon')?.querySelector('[data-icon="moon"]')).toBeTruthy(); // clear, night
		expect(container.querySelector('.wx-detail')?.textContent).toContain('9 mph');
	});

	it('with no data and no status it tells the user to set a location (not a row of dashes)', () => {
		const { container, getByRole } = render(<Weather sensors={{}} />);
		expect(getByRole('status').textContent).toBe(
			'Set your location in Plugins → Weather, or a place in the settings.'
		);
		expect(container.querySelector('.wx-temp-val')).toBeNull();
	});

	it('with a status but no reading yet it says loading / unavailable instead', () => {
		const { getByRole, rerender } = render(<Weather sensors={{ status: txt('connecting') }} />);
		expect(getByRole('status').textContent).toBe('Loading weather…');
		rerender(<Weather sensors={{ status: txt('error') }} />);
		expect(getByRole('status').textContent).toMatch(/Weather unavailable/);
	});

	it('a reading with only a condition code (no temperature yet) still renders the main block', () => {
		const { container } = render(<Weather sensors={{ code: scalar(0), is_day: scalar(1) }} />);
		expect(container.querySelector('.wx-temp-val')?.textContent).toBe('—');
		expect(container.querySelector('.wx-cond')?.textContent).toBe('Clear');
	});

	it('moves the day names on at midnight', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2027, 0, 1, 23, 59, 30)); // a Friday
		const day = {
			d0high: { ...scalar(1), historyTs: [Date.now()] },
			d1high: scalar(2),
			d2high: scalar(3)
		};
		const { container } = render(
			<Weather forecastDays={3} sensors={{ temp: scalar(1), ...day }} />
		);
		const names = () => [...container.querySelectorAll('.wx-day-label')].map((n) => n.textContent);
		expect(names()).toEqual(['Today', 'Sat', 'Sun']);
		act(() => void vi.advanceTimersByTime(60_000));
		// Friday's column is gone, and Saturday's numbers are now today's.
		expect(names()).toEqual(['Today', 'Sun']);
		expect(container.querySelector('.wx-day')?.textContent).toContain('2°');
		cleanup();
		vi.useRealTimers();
	});

	it('renders a forecast column per day from the day.N sensors', () => {
		const { container } = render(
			<Weather
				forecastDays={3}
				sensors={{
					temp: scalar(12),
					code: scalar(3),
					unit: txt('C'),
					d0high: scalar(15),
					d0low: scalar(8),
					d0code: scalar(0),
					d1high: scalar(17),
					d1low: scalar(9),
					d1code: scalar(61),
					d2high: scalar(12),
					d2low: scalar(5),
					d2code: scalar(2)
				}}
			/>
		);
		const cols = container.querySelectorAll('.wx-day');
		expect(cols).toHaveLength(3);
		expect(cols[0].querySelector('.wx-day-label')?.textContent).toBe('Today');
		expect(cols[0].querySelector('.wx-day-hi')?.textContent).toBe('15°');
		expect(cols[0].querySelector('.wx-day-icon')?.querySelector('[data-icon="sun"]')).toBeTruthy(); // code 0 = clear (day)
	});

	it('omits the forecast strip when forecastDays is 0 (default)', () => {
		const { container } = render(<Weather sensors={{ temp: scalar(12), code: scalar(3) }} />);
		expect(container.querySelector('.wx-forecast')).toBeNull();
	});

	it('dashes a missing high or low while still showing the other', () => {
		const { container } = render(
			<Weather sensors={{ temp: scalar(12), code: scalar(3), high: scalar(15) }} />
		);
		expect(container.querySelector('.wx-hi')?.textContent).toBe('↑ 15°');
		expect(container.querySelector('.wx-lo')?.textContent).toBe('↓ —');
	});

	it('defaults to daytime icons when is_day is not reported', () => {
		const { container } = render(<Weather sensors={{ temp: scalar(12), code: scalar(0) }} />);
		expect(container.querySelector('.wx-icon')?.querySelector('[data-icon="sun"]')).toBeTruthy();
	});

	it('applies a per-instance color as the --wx-accent CSS variable', () => {
		const { container } = render(<Weather sensors={{}} color="rgb(2,4,6)" />);
		const root = container.querySelector('.np-weather') as HTMLElement;
		expect(root.style.getPropertyValue('--wx-accent')).toBe('rgb(2,4,6)');
	});

	it('clamps forecastDays outside 0..7 (negative and > 7)', () => {
		const negative = render(
			<Weather
				forecastDays={-2}
				sensors={{ temp: scalar(12), code: scalar(3), d0high: scalar(5) }}
			/>
		);
		expect(negative.container.querySelector('.wx-forecast')).toBeNull();
		negative.unmount();

		const clamped = render(
			<Weather
				forecastDays={10}
				sensors={{
					temp: scalar(12),
					code: scalar(3),
					d0high: scalar(5),
					d1high: scalar(6),
					d2high: scalar(7),
					d3high: scalar(8),
					d4high: scalar(9),
					d5high: scalar(10),
					d6high: scalar(11)
				}}
			/>
		);
		expect(clamped.container.querySelectorAll('.wx-day')).toHaveLength(7); // clamped to 7, not 10
	});

	it('drops forecast days with no data at all, keeping only days that have some', () => {
		const { container } = render(
			<Weather
				forecastDays={3}
				sensors={{ temp: scalar(12), code: scalar(3), d0high: scalar(5) }}
				// d1* / d2* deliberately absent → those cells are all-null and filtered out
			/>
		);
		expect(container.querySelectorAll('.wx-day')).toHaveLength(1);
	});
});

it('names the place it shows when it is not your own', () => {
	const { container, rerender } = render(<Weather place="51.51,-0.13 London" />);
	const place = () => container.querySelector('[data-part="place"]')?.textContent;
	expect(place()).toBe('London');
	rerender(<Weather place="London" />);
	expect(place()).toBeUndefined();
	expect(container.querySelector('.wx-empty')?.textContent).toContain('Choose the place again');
});
