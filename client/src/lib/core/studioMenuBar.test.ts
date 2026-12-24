import { describe, expect, it } from 'vitest';
import '../widgets/registry';
import type { MenuBarConfig } from './menuBar';
import { editMenuBar } from './studioMenuBar';

const now: MenuBarConfig = {
	enabled: true,
	items: [{ sensor: 'cpu.total', label: 'CPU' }],
	widgets: [{ type: 'clock', height: 40, config: {} }]
};

describe('editing the menu bar for an agent', () => {
	it('changes only the lists it is given', () => {
		expect(editMenuBar(now, {})).toEqual(now);
		expect(editMenuBar(now, { enabled: false })).toEqual({ ...now, enabled: false });
		expect(editMenuBar(now, { items: [{ sensor: 'mem.used' }] })).toEqual({
			...now,
			items: [{ sensor: 'mem.used', label: '' }]
		});
	});

	it('gives a widget its usual height, the one asked for, or the one its content needs', () => {
		const rows = ['cpu.total', 'mem.used', 'gpu.util'].map((sensor, i) => ({
			id: `r${i}`,
			sensor,
			show: 'bar'
		}));
		const { widgets } = editMenuBar(now, {
			widgets: [
				{ type: 'gauge', sensor: 'cpu.total' },
				{ type: 'gauge', sensor: 'cpu.total', height: 200 },
				{ type: 'readings', config: { rows }, height: 20 }
			]
		});
		expect(widgets[0]).toMatchObject({ type: 'gauge', sensor: 'cpu.total' });
		expect(widgets[0].height).toBeGreaterThan(16);
		expect(widgets[1].height).toBe(200);
		expect(widgets[2].height).toBeGreaterThan(60);
	});

	it.each([
		[{ item: [] }, /no field "item".*items/],
		[{ enabled: 'yes' }, /true or false/],
		[{ items: 'cpu' }, /"items" must be a list of at most 8/],
		[{ items: Array(9).fill({ sensor: 'cpu.total' }) }, /at most 8/],
		[{ items: [{ label: 3 }] }, /items\[0\]\.sensor.*\n.*label must be text/],
		[{ widgets: [{ type: 'command' }] }, /"command" does not fit the panel/],
		[{ widgets: [{ type: 'clock', sensor: 1, height: 5 }] }, /sensor id\n.*from 16 to 1000/],
		[{ widgets: [{ type: 'clock', config: { nonsense: 1 } }] }, /widgets\[0\]: .*nonsense/]
	])('refuses %j and says why', (request, why) => {
		expect(() => editMenuBar(now, request)).toThrow(why);
	});

	it('refuses a widget that would run a command', () => {
		const providers = [{ id: 'x', label: 'X', source: 'command', command: 'whoami' }];
		expect(() =>
			editMenuBar(now, { widgets: [{ type: 'aiusage', config: { providers } }] })
		).toThrow(/widgets\[0\]: .*shell-command/);
	});
});
