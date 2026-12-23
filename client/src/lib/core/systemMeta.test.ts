import { expect, it } from 'vitest';
import { CHART_HEIGHT, SYSTEM_META, systemHeight, systemRows } from './systemMeta';
import { configureWidget, createWidget, getMeta } from './widget';

const names = (config: Record<string, unknown>) => systemRows(config).map((row) => row.label);

it('shows CPU, memory and GPU, and swap and VRAM on request', () => {
	expect(names({})).toEqual(['CPU', 'Memory', 'GPU']);
	expect(systemHeight({ graphs: true })).toBeLessThan(systemHeight({}));
	expect(names({ showSwap: true, showVram: true, showGpu: false })).toEqual([
		'CPU',
		'Memory',
		'Swap',
		'VRAM'
	]);
	expect(SYSTEM_META.sensors!({ showGpu: false })).toEqual({
		cpu: 'cpu.total',
		memory: 'mem.used'
	});
});

it('offers chart settings only while there are charts', () => {
	const shown = (config: Record<string, unknown>) =>
		SYSTEM_META.configFields!.filter((f) => f.showWhen?.(config)).map((f) => f.key);
	expect(shown({ cpu: 'total' })).toEqual([]);
	expect(shown({ graphs: true })).toEqual(['smooth', 'seconds']);
	expect(shown({ cpu: 'per core' })).toEqual(['smooth', 'seconds', 'cols']);
});

it('lets the CPU widget choose cores or threads only while it draws charts', () => {
	const per = getMeta('cpu')!.configFields!.find((field) => field.key === 'per')!;
	expect([per.showWhen!({ mode: 'cores' }), per.showWhen!({ mode: 'combined' })]).toEqual([
		true,
		false
	]);
});

it('adds a row of charts each time the cores wrap', () => {
	const machine = (id: string) => ({
		kind: 'scalar' as const,
		value: id === 'cpu.cores.physical' ? 12 : 24
	});
	const height = (cpu: string, cols?: number) => systemHeight({ cpu, cols }, machine);
	const row = height('per thread') - height('per core'); // three rows of 8 against two
	expect(row).toBe(CHART_HEIGHT + 8);
	expect(height('per core') - systemHeight({ cpu: 'per core' })).toBe(row);
	expect(height('per core', 12)).toBe(systemHeight({ cpu: 'per core' }));
});

it('makes room for what a setting adds, and gives it back', () => {
	const widget = createWidget('system', 'a');
	const cores = configureWidget(widget, { ...widget.config, cpu: 'per thread' });
	expect(cores.rect.h - widget.rect.h).toBe(
		systemHeight({ cpu: 'per thread' }) - systemHeight({ cpu: 'total' })
	);
	expect(configureWidget(cores, widget.config)).toEqual(widget);
	// A widget without a height of its own keeps its box.
	const text = createWidget('text', 'b');
	expect(configureWidget(text, { label: 'x' }).rect).toBe(text.rect);
});
