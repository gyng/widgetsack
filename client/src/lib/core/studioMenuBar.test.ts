import { describe, expect, it } from 'vitest';
import '../widgets/registry';
import { DEFAULT_MENU_BAR_LOOK, type MenuBarConfig } from './menuBar';
import { editMenuBar } from './studioMenuBar';

const now: MenuBarConfig = {
	enabled: true,
	items: [{ sensor: 'cpu.total', label: 'CPU' }],
	widgets: [{ type: 'clock', height: 40, config: {} }],
	look: DEFAULT_MENU_BAR_LOOK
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

	it('changes the look, one field at a time', () => {
		const look = (request: object, from = now) =>
			editMenuBar(from, { look: request }, undefined, ['Mine']).look;
		expect(look({ size: 12, weight: 'bold', separator: ' · ' })).toEqual({
			...DEFAULT_MENU_BAR_LOOK,
			size: 12,
			weight: 'bold',
			separator: ' · '
		});
		expect(look({ size: 0, theme: 'mine' })).toEqual({ ...DEFAULT_MENU_BAR_LOOK, theme: 'Mine' });
		expect(look({ theme: 'Nord' }).theme).toBe('builtin:nord');
		// A new image is the icon, unless another was asked for.
		expect(look({ image: '<svg/>' }).icon).toBe('custom');
		expect(look({ image: 'data:image/png;base64,AA', icon: 'none' }).icon).toBe('none');
	});

	it.each([
		[3, /"look" must be an object/],
		[{ colour: 'red' }, /no field "colour"/],
		[
			{ icon: 'gage', font: 'x', weight: 'x' },
			/icon "gage".*gauge(.|\n)*look.font(.|\n)*look.weight/
		],
		[{ icon: 'custom' }, /needs look.image/],
		[{ image: 'https://example.com/a.png' }, /must be SVG code or a data/],
		[{ image: 1 }, /must be SVG code/],
		[{ size: 40, width: 'wide' }, /size must be from 8 to 16\n.*width must be from 240/],
		[{ tint: 'yes', separator: 'far too long' }, /tint must be true or false\n.*at most 5/],
		[{ separator: 1 }, /separator must be text/],
		[{ theme: 'nrod' }, /There is no theme "nrod"/]
	])('refuses the look %j and says why', (look, why) => {
		expect(() => editMenuBar(now, { look })).toThrow(why);
	});

	it('refuses a widget that would run a command', () => {
		const providers = [{ id: 'x', label: 'X', source: 'command', command: 'whoami' }];
		expect(() =>
			editMenuBar(now, { widgets: [{ type: 'aiusage', config: { providers } }] })
		).toThrow(/widgets\[0\]: .*shell-command/);
	});
});
