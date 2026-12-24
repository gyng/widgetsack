import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import TopProcess from './TopProcess';
import type { SensorState } from '../../core/telemetry';

afterEach(cleanup);
const scalar = (v: number): SensorState => ({ value: { kind: 'scalar', value: v }, history: [] });
const txt = (v: string): SensorState => ({ value: { kind: 'text', value: v }, history: [] });

describe('TopProcess meter', () => {
	it('shows the CPU metric: name + percent + default label', () => {
		const { container } = render(
			<TopProcess by="cpu" sensors={{ name: txt('chrome.exe'), value: scalar(23) }} />
		);
		expect(container.querySelector('.tp-label')?.textContent).toBe('Top CPU');
		expect(container.querySelector('.tp-name')?.textContent).toBe('chrome.exe');
		expect(container.querySelector('.tp-value')?.textContent).toBe('23%');
		expect(container.querySelector('.tp-icon')?.querySelector('[data-icon="bolt"]')).toBeTruthy();
	});

	it('renders dashes with no data', () => {
		const { container } = render(<TopProcess sensors={{}} />);
		expect(container.querySelector('.tp-name')?.textContent).toBe('—');
		expect(container.querySelector('.tp-value')?.textContent).toBe('—');
	});

	it('applies a per-instance color as the --tp-accent CSS variable', () => {
		const { container } = render(<TopProcess sensors={{}} color="rgb(3,3,3)" />);
		const root = container.querySelector('.np-topproc') as HTMLElement;
		expect(root.style.getPropertyValue('--tp-accent')).toBe('rgb(3,3,3)');
	});
});
