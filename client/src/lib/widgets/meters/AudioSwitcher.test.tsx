import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import AudioSwitcher from './AudioSwitcher';

afterEach(cleanup);
const devices = [
	{ id: 'a', name: 'Speakers' },
	{ id: 'b', name: 'Headphones' }
];

describe('AudioSwitcher meter', () => {
	it('marks the active device and floats it first', () => {
		const { container } = render(
			<AudioSwitcher devices={devices} currentId="b" onPick={() => undefined} />
		);
		const rows = container.querySelectorAll('.as-row');
		expect(rows).toHaveLength(2);
		expect(rows[0].getAttribute('data-active')).toBe('true');
		expect(rows[0].querySelector('.as-name')?.textContent).toBe('Headphones');
	});

	it('calls onPick with the device id on click', () => {
		const onPick = vi.fn();
		const { container } = render(<AudioSwitcher devices={devices} currentId="a" onPick={onPick} />);
		const headphones = [...container.querySelectorAll('.as-row')].find((r) =>
			r.textContent?.includes('Headphones')
		);
		fireEvent.click(headphones as Element);
		expect(onPick).toHaveBeenCalledWith('b');
	});

	it('marks the busy device while a switch is in flight', () => {
		const { container } = render(
			<AudioSwitcher devices={devices} currentId="a" busyId="b" onPick={() => undefined} />
		);
		const busy = [...container.querySelectorAll('.as-row')].find(
			(r) => r.getAttribute('data-busy') === 'true'
		);
		expect(busy?.textContent).toContain('Headphones');
		expect(
			[...container.querySelectorAll<HTMLButtonElement>('.as-row')].every((row) => row.disabled)
		).toBe(true);
	});

	it('exposes the active row as a pressed toggle', () => {
		const { container } = render(
			<AudioSwitcher devices={devices} currentId="a" onPick={() => undefined} />
		);
		const rows = [...container.querySelectorAll('.as-row')];
		expect(
			rows.find((row) => row.textContent?.includes('Speakers'))?.getAttribute('aria-pressed')
		).toBe('true');
		expect(
			rows.find((row) => row.textContent?.includes('Headphones'))?.getAttribute('aria-pressed')
		).toBe('false');
	});

	it('says so with no devices', () => {
		const { container } = render(
			<AudioSwitcher devices={[]} currentId={null} onPick={() => undefined} />
		);
		expect(container.querySelector('.as-empty')?.textContent).toBe('No output device found');
	});

	it('applies a per-instance color as the --as-accent CSS variable', () => {
		const { container } = render(
			<AudioSwitcher devices={devices} currentId="a" onPick={() => undefined} color="rgb(9,1,2)" />
		);
		const root = container.querySelector('.np-audioswitch') as HTMLElement;
		expect(root.style.getPropertyValue('--as-accent')).toBe('rgb(9,1,2)');
	});
});
