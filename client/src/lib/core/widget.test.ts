import { describe, expect, it } from 'vitest';
import {
	BUILTIN_METAS,
	configCompleteness,
	createWidget,
	exprFieldsOf,
	fieldGroups,
	fieldsMissingHelp,
	fieldVisible,
	getMeta,
	listMetas,
	registerMeta
} from './widget';
import type { ConfigField } from './widget';

describe('createWidget (registry-driven)', () => {
	it('builds a sensor-bound gauge with the built-in defaults', () => {
		const w = createWidget('gauge', 'g1');
		expect(w).toMatchObject({ id: 'g1', type: 'gauge', sensor: 'cpu.total' });
		expect(w.config).toMatchObject({ unit: '%', max: 100 });
		expect(w.rect).toMatchObject({ x: 24, y: 24, w: 110, h: 110 });
	});

	it('builds an interactive button', () => {
		const w = createWidget('button', 'b1');
		expect(w.type).toBe('button');
		expect(w.interactive).toBe(true);
	});

	it('falls back to a generic widget for unknown types', () => {
		const w = createWidget('mystery', 'm1');
		expect(w).toMatchObject({ id: 'm1', type: 'mystery', config: {} });
		expect(w.rect.w).toBeGreaterThan(0);
		expect(w.sensor).toBeUndefined();
	});
});

describe('meta registry', () => {
	it('lists the built-ins with labels + bind kinds', () => {
		const types = listMetas().map((m) => m.type);
		expect(types).toEqual([
			'command',
			'gauge',
			'bar',
			'sparkline',
			'text',
			'clock',
			'calendar',
			'analogclock',
			'worldclock',
			'button',
			'cpu',
			'vectordisplay',
			'system',
			'readings',
			'launcher',
			'lyrics',
			'battery',
			'gpu',
			'disks',
			'bluetooth',
			'topproc',
			'procwatch',
			'netconn',
			'ping',
			'wifi',
			'spectrum',
			'tempo',
			'pitch',
			'levels',
			'iframe',
			'zone',
			'audioswitch',
			'recyclebin',
			'volume',
			'keepawake',
			'image',
			'note',
			'spacer',
			'countdown',
			'timer',
			'brightness',
			'monitorswitch',
			'alerts',
			'servicehealth',
			'audiomixer',
			'checklist',
			'history',
			'aiusage',
			'customhtml'
		]);
		expect(getMeta('gauge')).toMatchObject({ label: 'Gauge', binds: 'scalar' });
		expect(getMeta('sparkline')?.binds).toBe('series');
		expect(getMeta('clock')?.binds).toBe('none');
		expect(getMeta('calendar')).toMatchObject({ label: 'Calendar', binds: 'none' });
		expect(getMeta('analogclock')).toMatchObject({ label: 'Analog Clock', binds: 'none' });
		expect(getMeta('cpu')?.binds).toBe('none');
		expect(getMeta('spectrum')).toMatchObject({ label: 'Spectrum', binds: 'none' });
		expect(getMeta('iframe')).toMatchObject({
			label: 'Web Frame',
			binds: 'none',
			interactive: true
		});
		expect(getMeta('spacer')).toMatchObject({ label: 'Spacer', binds: 'none' });
	});

	it('seeds defaultCss into the instance when the meta declares it', () => {
		registerMeta({
			type: 'demo.styled',
			label: 'Styled',
			defaultSize: { w: 40, h: 40 },
			defaultCss: '.x { color: red; }'
		});
		const w = createWidget('demo.styled', 's1');
		expect(w.css).toBe('.x { color: red; }');
	});
});

describe('meta.sensors (config → named sensor ids)', () => {
	const sensorsOf = (type: string, config: Record<string, unknown> = {}) => {
		const fn = getMeta(type)?.sensors;
		expect(fn).toBeTypeOf('function');
		return fn!(config);
	};

	it('battery binds the fixed battery.* family', () => {
		expect(sensorsOf('battery')).toEqual({
			percent: 'battery.percent',
			state: 'battery.state',
			time: 'battery.time'
		});
	});

	it('gpu binds the fixed gpu.* family', () => {
		expect(sensorsOf('gpu')).toEqual({
			util: 'gpu.util',
			name: 'gpu.name',
			temp: 'gpu.temp',
			vramUsed: 'gpu.vram.used',
			vramTotal: 'gpu.vram.total',
			power: 'gpu.power',
			clock: 'gpu.clock.core',
			fan: 'gpu.fan'
		});
	});

	it('wifi binds the fixed net.wifi.* family', () => {
		expect(sensorsOf('wifi')).toEqual({
			ssid: 'net.wifi.ssid',
			signal: 'net.wifi.signal',
			rssi: 'net.wifi.rssi',
			rx: 'net.wifi.rx',
			tx: 'net.wifi.tx',
			band: 'net.wifi.band',
			channel: 'net.wifi.channel',
			phy: 'net.wifi.phy'
		});
	});

	it('recyclebin binds the fixed recyclebin.* family', () => {
		expect(sensorsOf('recyclebin')).toEqual({
			items: 'recyclebin.items',
			bytes: 'recyclebin.bytes'
		});
	});

	it('topproc derives proc.<by>.top.* from config.by (default cpu)', () => {
		expect(sensorsOf('topproc')).toEqual({
			name: 'proc.cpu.top.name',
			value: 'proc.cpu.top.pct'
		});
		expect(sensorsOf('topproc', { by: 'mem' })).toEqual({
			name: 'proc.mem.top.name',
			value: 'proc.mem.top.bytes'
		});
	});

	it('procwatch derives proc.watch.<name>.* from config.name (default chrome.exe)', () => {
		expect(sensorsOf('procwatch')).toEqual({
			running: 'proc.watch.chrome.exe.running',
			cpu: 'proc.watch.chrome.exe.cpu',
			mem: 'proc.watch.chrome.exe.mem',
			count: 'proc.watch.chrome.exe.count'
		});
		expect(sensorsOf('procwatch', { name: 'obs64.exe' }).running).toBe(
			'proc.watch.obs64.exe.running'
		);
	});

	it('ping derives net.ping.<host>.* from config.host (default 1.1.1.1)', () => {
		expect(sensorsOf('ping')).toEqual({ ms: 'net.ping.1.1.1.1.ms', up: 'net.ping.1.1.1.1.up' });
		expect(sensorsOf('ping', { host: 'cloudflare.com' })).toEqual({
			ms: 'net.ping.cloudflare.com.ms',
			up: 'net.ping.cloudflare.com.up'
		});
	});
});

describe('exprFieldsOf', () => {
	it('returns [] for an undefined meta', () => {
		expect(exprFieldsOf(undefined)).toEqual([]);
	});

	it('returns [] for a meta with no formula fields', () => {
		expect(exprFieldsOf(getMeta('clock'))).toEqual([]);
	});

	it('extracts expr fields and defaults target to the key', () => {
		// gauge has value (text→number, no target → key), minExpr (target:'min'), maxExpr (target:'max')
		expect(exprFieldsOf(getMeta('gauge'))).toEqual([
			{ key: 'value', result: 'number', target: 'value' },
			{ key: 'minExpr', result: 'number', target: 'min' },
			{ key: 'maxExpr', result: 'number', target: 'max' }
		]);
	});
});

describe('configCompleteness (UI-driven config guard)', () => {
	it('every built-in widget exposes a config field for each default-config key', () => {
		// No built-in config should be reachable only via the raw-JSON escape hatch.
		for (const meta of BUILTIN_METAS) {
			expect({ type: meta.type, missing: configCompleteness(meta) }).toEqual({
				type: meta.type,
				missing: []
			});
		}
	});

	it('reports default-config keys that have no field', () => {
		expect(
			configCompleteness({
				type: 't',
				defaultConfig: { a: 1, b: 2 },
				configFields: [{ key: 'a', label: 'a', kind: 'number' }]
			})
		).toEqual(['b']);
	});
});

describe('field metadata: showWhen / group / help', () => {
	const fields: ConfigField[] = [
		{ key: 'a', label: 'a', kind: 'text', group: 'Appearance', help: 'a' },
		{ key: 'b', label: 'b', kind: 'text', help: 'b' }, // ungrouped → joins the first group
		{ key: 'c', label: 'c', kind: 'toggle', group: 'Data', help: 'c' },
		{
			key: 'd',
			label: 'd',
			kind: 'number',
			group: 'Behaviour',
			help: 'd',
			showWhen: (cfg) => cfg.c === true
		}
	];

	it('asks for tray pictures only while Keep awake has its own icon', () => {
		const icon = getMeta('keepawake')!.configFields!.find((f) => f.key === 'iconOn')!;
		expect(fieldVisible(icon, { trayIcon: false })).toBe(false);
		expect(fieldVisible(icon, { trayIcon: true })).toBe(true);
	});

	it('fieldVisible honours showWhen and defaults to visible', () => {
		expect(fieldVisible(fields[0], {})).toBe(true);
		expect(fieldVisible(fields[3], {})).toBe(false);
		expect(fieldVisible(fields[3], { c: true })).toBe(true);
	});

	it('fieldGroups buckets visible fields in Data → Appearance → Behaviour order', () => {
		expect(fieldGroups(fields, { c: true })).toEqual([
			{ group: 'Data', fields: [fields[2]] },
			{ group: 'Appearance', fields: [fields[0], fields[1]] },
			{ group: 'Behaviour', fields: [fields[3]] }
		]);
	});

	it('fieldGroups puts an all-ungrouped schema under Data', () => {
		const plain: ConfigField[] = [{ key: 'x', label: 'x', kind: 'text' }];
		expect(fieldGroups(plain)).toEqual([{ group: 'Data', fields: plain }]);
		expect(fieldGroups([])).toEqual([]);
	});

	it('fieldsMissingHelp lists type.key for every field with blank or absent help', () => {
		expect(
			fieldsMissingHelp([
				{ type: 't', configFields: [{ key: 'ok', label: 'ok', kind: 'text', help: 'x' }] },
				{
					type: 'u',
					configFields: [
						{ key: 'none', label: 'n', kind: 'text' },
						{ key: 'blank', label: 'b', kind: 'toggle', help: '  ' }
					]
				},
				{ type: 'v' }
			])
		).toEqual(['u.none', 'u.blank']);
	});

	it('monitorswitch: the volume device only shows for the system volume target', () => {
		const ms = getMeta('monitorswitch')!;
		const dev = ms.configFields!.find((f) => f.key === 'volumeDevice')!;
		expect(fieldVisible(dev, {})).toBe(false);
		expect(fieldVisible(dev, { volumeTarget: 'monitor' })).toBe(false);
		expect(fieldVisible(dev, { volumeTarget: 'system' })).toBe(true);
		// The long explanation moved behind `details`; the inline help is one short sentence.
		const target = ms.configFields!.find((f) => f.key === 'volumeTarget')!;
		expect(target.details).toBeTruthy();
		expect(target.help!.length).toBeLessThan(120);
	});
});

it('gives a world clock one row for each city, and at least one', () => {
	const height = (places?: string) => getMeta('worldclock')!.fitHeight!({ places });
	expect(height('Paris, Tokyo; Lima\n')).toBe(72);
	expect(height()).toBe(24);
});

it('asks for the pace of a slideshow only when there is one', () => {
	const { configFields } = getMeta('image')!;
	const shown = (config: Record<string, unknown>) =>
		configFields!.filter((field) => fieldVisible(field, config)).map((field) => field.key);
	expect(shown({})).not.toContain('every');
	expect(shown({ slideshow: true })).toEqual(expect.arrayContaining(['every', 'shuffle']));
});

it('reads the Bluetooth batteries as one list', () => {
	expect(getMeta('bluetooth')!.sensors!({})).toEqual({ devices: 'bluetooth.devices' });
});

it('offers peak caps only where there are bars', () => {
	const caps = getMeta('spectrum')!.configFields!.find((field) => field.key === 'peaks')!;
	const modes = [undefined, 'mirror', 'ring'];
	expect(modes.map((mode) => fieldVisible(caps, { mode }))).toEqual([true, true, false]);
});

it('tells an agent which city it does not know', () => {
	const places = getMeta('worldclock')!.configFields!.find((field) => field.key === 'places')!;
	expect(places.needs!('London, Asia/Tokyo')).toBeNull();
	expect(places.needs!('London, Atlantis')).toContain('for Atlantis, use a zone');
});
