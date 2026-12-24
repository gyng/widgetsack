// The System monitor widget: what it shows, and how tall that is.
import type { ReadSensor, WidgetMeta } from './widget';

export type SystemRow = { key: string; label: string; sensor: string };

/** The readings to show, in order. */
export function systemRows(config: Record<string, unknown>): SystemRow[] {
	const rows: (SystemRow | false)[] = [
		{ key: 'cpu', label: 'CPU', sensor: 'cpu.total' },
		{ key: 'memory', label: 'Memory', sensor: 'mem.used' },
		config.showSwap === true && { key: 'swap', label: 'Swap', sensor: 'swap.used' },
		config.showGpu !== false && { key: 'gpu', label: 'GPU', sensor: 'gpu.util' },
		config.showVram === true && { key: 'vram', label: 'VRAM', sensor: 'gpu.vram' }
	];
	return rows.filter((row) => row !== false);
}

export const showsCores = (config: Record<string, unknown>): boolean =>
	config.cpu === 'per core' || config.cpu === 'per thread';

const defaultConfig = {
	cpu: 'total',
	graphs: false,
	showSwap: false,
	showGpu: true,
	showVram: false,
	smooth: false,
	seconds: 30,
	cols: 8
};

// Mirrors SystemMonitor.css at the default text size.
const ROW = { bars: 26, graphs: 20 };
const GAP = { bars: 12, graphs: 8 };
/** A row of core charts is as tall as the other history graphs. */
export const CHART_HEIGHT = 14;
const CHART_GAP = 8;

/** How tall the core charts are; they wrap onto more rows on CPUs with many cores. */
export function coresHeight(per: 'core' | 'thread', perRow: unknown, read?: ReadSensor): number {
	const count = read?.(per === 'core' ? 'cpu.cores.physical' : 'cpu.cores.logical')?.value;
	const cols = Number(perRow) || defaultConfig.cols;
	const rows = typeof count === 'number' ? Math.ceil(count / cols) : 1;
	return rows * CHART_HEIGHT + (rows - 1) * CHART_GAP;
}

export const systemHeight = (config: Record<string, unknown>, read?: ReadSensor): number => {
	const style = config.graphs === true ? 'graphs' : 'bars';
	const rows = systemRows(config).length;
	return (
		rows * ROW[style] +
		(rows - 1) * GAP[style] +
		(showsCores(config)
			? coresHeight(config.cpu === 'per core' ? 'core' : 'thread', config.cols, read) + GAP[style]
			: 0)
	);
};

const history = (config: Record<string, unknown>) => config.graphs === true || showsCores(config);

export const SYSTEM_META: WidgetMeta = {
	type: 'system',
	label: 'System monitor',
	category: 'Meters',
	description:
		'Show CPU, memory, swap, GPU and VRAM use together, with optional history graphs and a chart for each CPU core or thread. Readings replaces this widget.',
	replacedBy: 'readings',
	binds: 'none',
	sensors: (config) =>
		Object.fromEntries(systemRows(config).map(({ key, sensor }) => [key, sensor])),
	defaultSize: { w: 240, h: systemHeight(defaultConfig) },
	defaultConfig,
	fitHeight: systemHeight,
	configFields: [
		{
			key: 'cpu',
			label: 'CPU view',
			kind: 'select',
			options: ['total', 'per core', 'per thread'],
			group: 'Data',
			help: 'Add a chart for each physical core, or for each thread. They are the same on CPUs with one thread per core.'
		},
		{
			key: 'graphs',
			label: 'History graphs',
			kind: 'toggle',
			group: 'Data',
			help: 'Show recent history beside each reading instead of a bar.'
		},
		{ key: 'showSwap', label: 'Swap', kind: 'toggle', group: 'Data', help: 'Show swap use.' },
		{ key: 'showGpu', label: 'GPU', kind: 'toggle', group: 'Data', help: 'Show GPU load.' },
		{
			key: 'showVram',
			label: 'VRAM',
			kind: 'toggle',
			group: 'Data',
			help: 'Show graphics memory use. NVIDIA only.'
		},
		{
			key: 'smooth',
			label: 'Smooth charts',
			kind: 'toggle',
			group: 'Appearance',
			showWhen: history,
			help: 'Scroll charts smoothly between samples; respects reduced motion.'
		},
		{
			key: 'seconds',
			label: 'History (s)',
			kind: 'number',
			min: 5,
			step: 5,
			group: 'Appearance',
			showWhen: history,
			help: 'Seconds of history to show.'
		},
		{
			key: 'cols',
			label: 'Charts per row',
			kind: 'number',
			min: 1,
			group: 'Appearance',
			showWhen: showsCores,
			help: 'How many core charts to put side by side.'
		}
	]
};
