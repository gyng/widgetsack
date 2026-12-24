import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { SensorState } from '../../core/telemetry';
import { toReadings } from '../../core/readings';
import { createWidget } from '../../core/widget';
import Readings from './Readings';
import SystemMonitor from './SystemMonitor';

vi.mock('./Cpu', () => ({ default: ({ per }: { per: string }) => <i>charts per {per}</i> }));

const reading = (value: number): SensorState => ({
	value: { kind: 'scalar', value },
	history: [value]
});

it('draws each row its own way and marks the ones past a limit', () => {
	const { container } = render(
		<Readings
			rows={[
				{ id: 'cpu', show: 'bar', sensor: 'cpu.total', alert: 90 },
				{ id: 'cores', show: 'cores' },
				{ id: 'threads', show: 'threads' },
				{ id: 'down', show: 'graph', sensor: 'net.down' },
				{ id: 'free', show: 'bar', formula: '100 - mem.used', label: 'Free' },
				{ id: 'gone', show: 'number', sensor: 'nope', warn: 1 }
			]}
			sensors={{ cpu: reading(95), down: reading(2048) }}
			formulas={{ free: 45 }}
		/>
	);
	const part = (id: string) => container.querySelector(`[data-part=${id}]`)!;
	expect(part('cpu')).toHaveTextContent('CPU95%');
	expect(part('cpu')).toHaveAttribute('data-level', 'alert');
	expect(part('cpu').querySelector('[data-part=fill]')).toHaveStyle({ width: '95.0%' });
	expect(part('cores')).toHaveTextContent('charts per core');
	expect(part('threads')).toHaveTextContent('charts per thread');
	expect(part('down').querySelector('[role=img]')).not.toBeNull();
	expect(part('free')).toHaveTextContent('Free45');
	expect(part('gone')).toHaveTextContent('nope—');
	expect(part('gone')).not.toHaveAttribute('data-level');
});

it('shows a dash when there are no rows', () => {
	render(<Readings />);
	expect(screen.getByText('—')).toBeVisible();
});

it('keeps every class and part name a System monitor has, so its CSS still fits', () => {
	const widget = createWidget('system', 's');
	const sensors = { cpu: reading(1), memory: reading(2), gpu: reading(3) };
	const names = (node: React.ReactElement) =>
		[...render(node).container.querySelectorAll('*')].flatMap((el) => [
			...el.classList,
			`part ${el.getAttribute('data-part')}`
		]);
	const before = names(<SystemMonitor {...widget.config} sensors={sensors} />);
	const after = names(<Readings {...toReadings(widget)!.config} sensors={sensors} />);
	expect(before.filter((name) => !after.includes(name))).toEqual([]);
});

it('says when numbers share a line, and how many', () => {
	const rows = [{ id: 'a', show: 'number', sensor: 'a' }];
	const root = (across?: number) =>
		render(<Readings rows={rows} across={across} />).container.firstElementChild as HTMLElement;
	expect(root()).not.toHaveAttribute('data-across');
	expect(root(3)).toHaveAttribute('data-across');
	expect(root(3).style.getPropertyValue('--readings-across')).toBe('3');
});
