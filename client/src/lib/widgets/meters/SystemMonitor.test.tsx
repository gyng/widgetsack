import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { SensorState } from '../../core/telemetry';
import SystemMonitor from './SystemMonitor';

vi.mock('./Cpu', () => ({ default: ({ per }: { per: string }) => <i>charts per {per}</i> }));

const reading = (value: number): SensorState => ({
	value: { kind: 'scalar', value },
	history: [value]
});
const sensors = { cpu: reading(41.6), memory: reading(55) };

it('shows each reading with a bar, and a dash for what the machine does not report', () => {
	const { container } = render(<SystemMonitor sensors={sensors} />);
	const rows = [...container.querySelectorAll('.np-system-row')].map((row) => row.textContent);
	expect(rows).toEqual(['CPU42%', 'Memory55%', 'GPU—']);
	expect(container.querySelectorAll('.np-bar')).toHaveLength(3);
	expect(screen.queryByText(/charts per/)).toBeNull();
});

it('draws history instead of bars, for readings with and without data', () => {
	const { container } = render(<SystemMonitor graphs showSwap showVram />);
	expect(container.querySelectorAll('.np-bar')).toHaveLength(0);
	expect(screen.getAllByRole('img', { name: 'history' })).toHaveLength(5);
});

it('adds a chart for each core or each thread', () => {
	const { rerender } = render(<SystemMonitor sensors={sensors} cpu="per core" />);
	expect(screen.getByText('charts per core')).toBeVisible();
	rerender(<SystemMonitor sensors={sensors} cpu="per thread" />);
	expect(screen.getByText('charts per thread')).toBeVisible();
});
