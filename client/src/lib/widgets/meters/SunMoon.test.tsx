import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import SunMoon from './SunMoon';
import type { SensorState } from '../../core/telemetry';

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

const tx = (v: string): SensorState => ({ value: { kind: 'text', value: v }, history: [] });

describe('SunMoon meter', () => {
	it('shows sunrise/sunset HH:mm from the weather sensors', () => {
		const { container } = render(
			<SunMoon sensors={{ rise: tx('2026-06-14T05:12'), set: tx('2026-06-14T21:30') }} />
		);
		const times = [...container.querySelectorAll('.sm-time')].map((e) => e.textContent);
		expect(times).toEqual(['05:12', '21:30']);
	});

	it('renders the moon phase for the current date', () => {
		vi.useFakeTimers();
		// A reference full moon ~ half a synodic month after 2000-01-06 18:14 UTC.
		vi.setSystemTime(new Date(Date.UTC(2000, 0, 6, 18, 14) + 14.77 * 86_400_000));
		const { container } = render(<SunMoon sensors={{}} />);
		expect(container.querySelector('.sm-moon-name')?.textContent).toBe('Full');
		expect(container.querySelector('.sm-moon-illum')?.textContent).toContain('100% lit');
	});

	it('says what to set up before weather arrives', () => {
		const { container } = render(<SunMoon sensors={{}} />);
		const times = [...container.querySelectorAll('.sm-time')].map((e) => e.textContent);
		expect(times).toEqual(['Set your location in Plugins → Weather, or a place in the settings.']);
	});

	it('applies the accent color as a CSS variable when set', () => {
		const { container } = render(<SunMoon sensors={{}} color="#abc123" />);
		const root = container.querySelector('.np-sunmoon') as HTMLElement;
		expect(root.style.getPropertyValue('--sm-accent')).toBe('#abc123');
	});

	it('omits the sun and moon sections when disabled', () => {
		const { container } = render(<SunMoon sensors={{}} showSun={false} showMoon={false} />);
		expect(container.querySelector('[data-part="sun"]')).toBeNull();
		expect(container.querySelector('[data-part="moon"]')).toBeNull();
	});

	it('re-renders the moon phase on the slow minute tick', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(Date.UTC(2000, 0, 6, 18, 14)));
		const { container } = render(<SunMoon sensors={{}} />);
		const before = container.querySelector('.sm-moon-illum')?.textContent;
		vi.setSystemTime(new Date(Date.UTC(2000, 0, 6, 18, 14) + 14.77 * 86_400_000));
		act(() => {
			vi.advanceTimersByTime(60_000);
		});
		const after = container.querySelector('.sm-moon-illum')?.textContent;
		expect(after).not.toBe(before);
	});
});

it('marks the missing one of sunrise and sunset, and says when the day has neither', () => {
	const times = (sensors: Record<string, SensorState>) => {
		const { container } = render(<SunMoon sensors={sensors} />);
		return [...container.querySelectorAll('.sm-time')].map((e) => e.textContent);
	};
	expect(times({ rise: tx('2026-06-14T05:12') })).toEqual(['05:12', '—']);
	expect(times({ set: tx('2026-06-14T21:30') })).toEqual(['—', '21:30']);
	expect(times({ status: tx('connected') })).toEqual(['No sunrise or sunset today']);
});
