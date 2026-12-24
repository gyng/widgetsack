import { describe, expect, it } from 'vitest';
import {
	MAX_READINGS,
	READINGS_META,
	addReading,
	moveReading,
	readingColumns,
	readingLabel,
	readingLevel,
	readingNumber,
	readingProblems,
	readingRange,
	readingRows,
	readingsAcross,
	readingsHeight,
	readingText,
	removeReading,
	toReadings,
	updateReading,
	type ReadingRow
} from './readings';
import { emptyRoot, leaf } from './layoutTree';
import { collectSensorRefs } from './sensorActivity';
import { systemHeight } from './systemMeta';
import type { SensorValue } from './telemetry';
import { configureWidget, createWidget } from './widget';

const scalar = (value: number): SensorValue => ({ kind: 'scalar', value });
const row = (rest: Partial<ReadingRow>): ReadingRow => ({ id: 'a', show: 'number', ...rest });

describe('rows from a file', () => {
	it.each([
		['text', 'must be an object'],
		[null, 'must be an object'],
		[{ show: 'pie', sensor: 'a' }, 'needs "show"'],
		[{ show: 'bar', sensor: 'a', colour: 'red' }, 'unknown key "colour"'],
		[{ show: 'bar', sensor: 5 }, '"sensor" must be text'],
		[{ show: 'bar', sensor: 'a', warn: '80' }, '"warn" must be a number'],
		[{ show: 'bar', sensor: 'a', id: '__proto__' }, '"id" must start with a letter'],
		[{ show: 'bar', sensor: 'a', format: 'roman' }, '"format" must be one of'],
		[{ show: 'bar', sensor: 'a', below: 1 }, '"below" must be'],
		[{ show: 'bar', sensor: 'a', color: 'url(https://example.com/x)' }, '"color" must be'],
		[{ show: 'bar', sensor: 'a', color: 'red; background: blue' }, '"color" must be'],
		[{ show: 'graph', formula: 'cpu.total / 2' }, 'cannot graph a formula'],
		[{ show: 'number' }, 'needs a "sensor" or a "formula"']
	])('explains %j', (raw, problem) => {
		expect(readingProblems([{ show: 'cores' }, raw])).toEqual([
			expect.stringMatching(new RegExp(`^reading 2 .*${problem.replace(/[()]/g, '\\$&')}`))
		]);
	});

	it('accepts good rows, and only so many', () => {
		const good = { show: 'bar', sensor: 'cpu.total', color: 'rgb(1 2 3 / 50%)', warn: 80 };
		expect(readingProblems([good, { show: 'threads' }])).toEqual([]);
		expect(readingProblems('cpu')).toEqual(['rows must be a list']);
		const many = Array.from({ length: MAX_READINGS + 1 }, () => good);
		expect(readingProblems(many)).toEqual(['at most 24 readings']);
		expect(readingRows(many)).toHaveLength(MAX_READINGS);
	});

	it('skips a damaged row and keeps the others, each under a name of its own', () => {
		const rows = readingRows([
			{ show: 'bar', sensor: 'a' },
			7,
			{ id: 'row1', show: 'bar', sensor: 'b' },
			{ id: 'row1', show: 'number', sensor: 'c' },
			{ id: 'new', show: 'number' } // still being filled in
		]);
		expect(rows.map(({ id, sensor }) => [id, sensor])).toEqual([
			['row2', 'a'],
			['row1', 'b'],
			['row3', 'c'],
			['new', undefined]
		]);
		expect(readingRows(undefined)).toEqual([]);
	});
});

describe('what a row says', () => {
	it.each([
		[{ sensor: 'cpu.total' }, scalar(41.6), '42%'],
		[{ sensor: 'gpu.temp' }, scalar(61), '61°'],
		[{ sensor: 'gpu.power' }, scalar(181.6), '182 W'],
		[{ sensor: 'cpu.core.3.freq' }, scalar(3200), '3200 MHz'],
		[{ sensor: 'gpu.temp', unit: '°C' }, scalar(61), '61°C'],
		[{ sensor: 'net.down', format: 'rate-short' }, scalar(2048), '2K/s'],
		[{ sensor: 'mqtt.shed' }, { kind: 'text', value: '21.46' }, '21.5'],
		[{ sensor: 'battery.state' }, { kind: 'text', value: 'charging' }, 'charging'],
		[{ sensor: 'ha.lamp' }, { kind: 'json', value: { state: 'on' } }, 'on'],
		[{ formula: '1 / 3' }, 1 / 3, '0.3'],
		[{ formula: "'a / b'" }, 'a / b', 'a / b'],
		[{ formula: '0 / 0' }, NaN, '—'],
		[{ sensor: 'x' }, { kind: 'text', value: '' }, '—'],
		[{ sensor: 'x' }, null, '—'],
		[{ sensor: 'x' }, undefined, '—']
	] as [Partial<ReadingRow>, SensorValue | number | string | null | undefined, string][])(
		'%j with %j',
		(rest, value, text) => {
			expect(readingText(row(rest), value)).toBe(text);
		}
	);

	it('names a row after its sensor unless it has a label', () => {
		expect(readingLabel(row({ sensor: 'mem.used' }))).toBe('Memory');
		expect(readingLabel(row({ sensor: 'mem.used', label: '' }))).toBe('');
		expect(readingLabel(row({ show: 'cores', sensor: 'mem.used' }))).toBe('');
		expect(readingLabel(row({ formula: '1' }))).toBe('');
	});

	it('warns at a limit from either side, and never without a reading', () => {
		const high = row({ warn: 80, alert: 90 });
		expect([79, 80, 90].map((n) => readingLevel(high, n))).toEqual([undefined, 'warn', 'alert']);
		const low = row({ warn: 20, below: true });
		expect([20, 21].map((n) => readingLevel(low, n))).toEqual(['warn', undefined]);
		expect(readingLevel(low, readingNumber(null))).toBeUndefined();
	});

	it('scales percentages from 0 to 100 and other readings to fit', () => {
		expect(readingRange(row({ show: 'graph', sensor: 'cpu.total' }))).toEqual({ min: 0, max: 100 });
		expect(readingRange(row({ show: 'graph', sensor: 'net.down' }))).toEqual({
			min: null,
			max: null
		});
		const power = row({ show: 'bar', sensor: 'gpu.power' });
		expect(readingRange(power, [50, 200])).toEqual({ min: 0, max: 200 });
		expect(readingRange(power)).toEqual({ min: 0, max: 1 });
		expect(readingRange({ ...power, max: 300 }, [50])).toEqual({ min: 0, max: 300 });
		expect(readingRange(row({ show: 'bar', formula: '5' }))).toEqual({ min: 0, max: 100 });
	});

	it('lines graphs up, with more room for longer readings', () => {
		const cpu = row({ show: 'graph', sensor: 'cpu.total' });
		expect(readingColumns([cpu])).toEqual({ label: 4, value: 3 });
		const wide = readingColumns([
			cpu,
			row({ show: 'graph', sensor: 'net.down', label: 'Download speed' })
		]);
		expect(wide.label).toBe(8);
		expect(wide.value).toBeGreaterThan(3);
	});
});

describe('editing', () => {
	const rows = readingRows([
		{ id: 'a', show: 'graph', sensor: 'net.down' },
		{ id: 'b', show: 'bar', sensor: 'mem.used' },
		{ id: 'c', show: 'number', sensor: 'host.uptime' }
	]);
	const ids = (list: ReadingRow[]) => list.map(({ id }) => id).join('');

	it('adds a sensor the way it is best shown', () => {
		const added = ['cpu.total', 'net.up', 'host.uptime'].reduce(addReading, [] as ReadingRow[]);
		expect(added.map(({ id, show }) => [id, show])).toEqual([
			['row1', 'bar'],
			['row2', 'graph'],
			['row3', 'number']
		]);
	});

	it('moves, removes and changes rows', () => {
		expect(ids(moveReading(rows, 'a', 1))).toBe('bac');
		expect(ids(moveReading(rows, 'a', 99))).toBe('bca');
		expect(moveReading(rows, 'z', 0)).toBe(rows);
		expect(ids(removeReading(rows, 'b'))).toBe('ac');
		const [first, second] = updateReading(rows, 'a', { warn: 5, sensor: undefined });
		expect(first).toEqual({ id: 'a', show: 'graph', warn: 5 });
		expect(second).toBe(rows[1]);
	});

	it('shows a bar when a graphed row becomes a formula', () => {
		expect(updateReading(rows, 'a', { formula: 'net.down * 8' })[0].show).toBe('bar');
	});
});

describe('the widget', () => {
	it('reads only what its rows show', () => {
		const config = {
			rows: [
				{ id: 'cpu', show: 'bar', sensor: 'cpu.total' },
				{ id: 'free', show: 'number', formula: 'mem.total - mem.used.bytes', sensor: 'gpu.util' },
				{ id: 'cores', show: 'cores', sensor: 'gpu.temp', formula: 'gpu.fan' }
			]
		};
		expect(READINGS_META.sensors!(config)).toEqual({ cpu: 'cpu.total' });
		const unit = { ...createWidget('readings', 'r'), config };
		const layout = { root: emptyRoot(), floating: [leaf(unit)] };
		const refs = collectSensorRefs([{ key: 'default', layout }]);
		expect(Object.fromEntries([...refs].map(([id, [ref]]) => [id, ref.via]))).toEqual({
			'cpu.total': 'bound',
			'mem.total': 'formula',
			'mem.used.bytes': 'formula'
		});
	});

	it('grows with its rows', () => {
		const widget = createWidget('readings', 'r');
		const rows = addReading(readingRows(widget.config.rows), 'cpu.freq');
		const taller = configureWidget(widget, { ...widget.config, rows });
		expect(taller.rect.h - widget.rect.h).toBe(18 + 12);
		expect(readingsHeight({ rows: [] })).toBe(0);
	});

	it('fits as many numbers on a line as asked, and gives everything else its own', () => {
		const n = { show: 'number', sensor: 'a' };
		const height = (rows: unknown[], across: unknown) => readingsHeight({ rows, across });
		expect(height([n, n, n, n], 3)).toBe(2 * 18 + 8);
		expect(height([n, { show: 'graph', sensor: 'a' }, n, n], 3)).toBe(18 + 20 + 18 + 2 * 8);
		expect(height([n, n], 'two')).toBe(2 * 18 + 8);
		expect(readingsAcross(99)).toBe(6);
	});

	it('offers chart settings only while there are charts', () => {
		const shown = (show: string) =>
			READINGS_META.configFields!.filter((f) =>
				f.showWhen?.({ rows: [{ show, sensor: 'net.up' }] })
			).map((f) => f.key);
		expect([shown('number'), shown('graph'), shown('threads')]).toEqual([
			['across'],
			['smooth', 'seconds'],
			['smooth', 'seconds', 'cols']
		]);
	});
});

describe('turning a System monitor into rows', () => {
	it.each([
		{},
		{ graphs: true, showSwap: true },
		{ cpu: 'per core', cols: 4 },
		{ cpu: 'per thread', graphs: true, showGpu: false, showVram: true }
	])('keeps the size and order of %j', (config) => {
		const read = () => scalar(12);
		const system = createWidget('system', 's');
		const widget = { ...system, css: '.x {}', config: { ...system.config, ...config } };
		const readings = toReadings(widget)!;
		expect(readings).toMatchObject({ id: 's', type: 'readings', css: '.x {}', rect: widget.rect });
		expect(readingsHeight(readings.config, read)).toBe(systemHeight(widget.config, read));
		expect(readingProblems(readings.config.rows)).toEqual([]);
	});

	it('puts the core charts under the CPU, and leaves other widgets alone', () => {
		const widget = { ...createWidget('system', 's'), config: { cpu: 'per core' } };
		const { config } = toReadings(widget)!;
		expect((config.rows as ReadingRow[]).map(({ id }) => id)).toEqual([
			'cpu',
			'cores',
			'memory',
			'gpu'
		]);
		expect(config).toMatchObject({ smooth: false, seconds: 30, cols: 8 });
		expect(toReadings(createWidget('gauge', 'g'))).toBeNull();
	});
});
