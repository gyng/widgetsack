import { expect, it } from 'vitest';
import {
	bySubject,
	relabel,
	sensorName,
	sensorNeeds,
	sensorSubject,
	sensorWords
} from './sensorNames';
import { KNOWN_SENSORS } from './sensors';

it('has a plain name for every built-in sensor', () => {
	expect(KNOWN_SENSORS.filter((id) => !sensorName(id))).toEqual([]);
	expect(sensorName('cpu.core.0')).toBe('CPU thread 1');
	expect(sensorName('cpu.core.11.freq')).toBe('CPU thread 12 speed');
	expect(sensorName('disk.c.free')).toBe('Disk C free space');
	expect(sensorName('disk.data.pct')).toBe('Disk data used');
	expect(sensorName('disk.c.other')).toBeUndefined();
	expect(sensorName('constructor')).toBeUndefined();
	expect(sensorName('widget.home_assistant')).toBe('home assistant');
	expect(sensorName('widget.ci.ms')).toBe('ci ms');
});

it('lists sensors by subject, common ones first', () => {
	const ids = [
		'my.thing',
		'ha.light.a',
		'net.up',
		'cpu.freq',
		'swap.used',
		'cpu.total',
		'mem.used'
	];
	expect(bySubject(ids, (id) => id)).toEqual([
		'cpu.total',
		'cpu.freq',
		'mem.used',
		'swap.used',
		'net.up',
		'ha.light.a',
		'my.thing'
	]);
	expect(sensorSubject('my.thing')).toBe('Other');
});

it('renames a widget with its sensor unless someone named it', () => {
	const from = { sensor: 'cpu.total', config: { label: 'CPU', unit: '%' } };
	const dial = { sensor: 'cpu.total', config: { label: 'CPU', unit: '%' } };
	expect(relabel(dial, 'mem.used', from)).toEqual({ label: 'Memory', unit: '%' });
	expect(relabel(dial, 'gpu.power', from)).toEqual({ label: 'GPU power', unit: 'W' });
	expect(relabel(dial, 'my.thing', from)).toEqual({ label: 'my.thing', unit: '' });
	const odd = { sensor: 'my.thing', config: { label: 'my.thing', unit: '' } };
	expect(relabel(odd, 'cpu.total', from)).toEqual({ label: 'CPU', unit: '%' });
	expect(relabel(dial, 'ha.a', from, (id) => `the ${id}`)).toMatchObject({ label: 'the ha.a' });
	expect(sensorWords('mem.free')).toContain('ram');
	expect(sensorWords('my.thing')).toBe('');
	expect(relabel(dial, 'cpu.total', from)).toEqual({});
	expect(relabel({ ...dial, config: { label: 'Mine', unit: 'pts' } }, 'mem.used', from)).toEqual(
		{}
	);
	const short = { sensor: 'mem.used', config: { label: 'MEM' } };
	expect(relabel(short, 'gpu.util', { sensor: 'mem.used', config: { label: 'MEM' } })).toEqual({
		label: 'GPU'
	});
	expect(relabel({ config: { label: 'Mine' } }, 'cpu.total')).toEqual({});
	expect(relabel({ sensor: 'my.thing' }, 'cpu.total')).toEqual({});
});

it('says what a sensor needs before it has a value', () => {
	expect(sensorNeeds('cpu.temp')).toContain('LibreHardwareMonitor');
	expect(sensorNeeds('sound.bpm')).toContain('something plays');
	expect(sensorNeeds('bluetooth.lowest')).toContain('Bluetooth');
	expect(sensorNeeds('cpu.total')).toBeUndefined();
});
