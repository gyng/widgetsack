import { expect, it } from 'vitest';
import type { Library } from './layoutTree';
import { launcherProblem } from './launcher';
import { readingProblems } from './readings';
import { describeWidget, studioCatalog, type CatalogContext } from './studioCatalog';
import { listTemplateGroups } from './templates';
import { getMeta, registerMeta } from './widget';

registerMeta({
	type: 'cat-dial',
	label: 'Dial',
	category: 'Meters',
	description: 'Show a dial. More words.',
	defaultConfig: { size: 3, hidden: true },
	defaultCss: 'color: red;',
	configFields: [
		{ key: 'size', label: 'size', kind: 'number', help: 'How big.', details: 'In cells.' },
		{ key: 'note', label: 'note', kind: 'text' }
	]
});
registerMeta({ type: 'cat-self', binds: 'none' });
registerMeta({ type: 'spacer', label: 'Spacer' });

const context = (more: Partial<CatalogContext> = {}): CatalogContext => ({
	types: ['cat-dial', 'cat-self', 'spacer', 'unregistered'],
	library: {
		version: 1,
		defs: [{ id: 'd', name: 'Dial board', size: { w: 1, h: 1 }, child: {} }]
	} as unknown as Library,
	sensorIds: ['cpu.total', 'cpu.freq', 'net.down'],
	readSensor: (id) => (id === 'cpu.total' ? { kind: 'scalar', value: 42 } : null),
	userThemes: ['Dial theme'],
	docs: async (topic) => `about ${topic}`,
	...more
});
const ask = (request: Parameters<typeof studioCatalog>[0], more?: Partial<CatalogContext>) =>
	studioCatalog(request, context(more)) as Promise<Record<string, never>>;

it('starts with one line for each thing to build with', async () => {
	const all = await ask({});
	expect(all.widgets).toEqual({
		Meters: { 'cat-dial': 'Show a dial.' },
		Other: { 'cat-self': '' }
	});
	expect(all).toMatchObject({ myWidgets: ['Dial board'], sensorGroups: ['cpu', 'net'] });
	expect((await ask({ query: ' ' }, { library: undefined })).myWidgets).toEqual([]);
});

it('describes the chosen widgets and templates in full', async () => {
	const { widgets } = await ask({ types: ['cat-dial', 'cat-self'] });
	expect(widgets).toMatchObject([
		{
			sensor: 'needs a scalar sensor',
			config: [{ key: 'size', default: 3, help: 'How big. In cells.' }, { key: 'note' }],
			otherConfig: { hidden: true },
			defaultCss: 'color: red;'
		},
		{ sensor: expect.stringContaining('its own data'), config: [] }
	]);
	const all = listTemplateGroups().flatMap((g) => g.templates);
	const { templates } = await ask({ templates: all.map((t) => t.id) });
	expect(templates).toHaveLength(all.length);
	await expect(ask({ types: ['cat-dail'] })).rejects.toThrow('Did you mean "cat-dial"');
	await expect(ask({ types: ['unregistered'] })).rejects.toThrow('no widget type');
	await expect(ask({ templates: ['nope'] })).rejects.toThrow('no template');
});

it('searches everything, and falls back to part of the words', async () => {
	expect(await ask({ query: 'dial' })).toMatchObject({
		widgets: { 'cat-dial': 'Show a dial.' },
		myWidgets: ['Dial board'],
		themes: [{ theme: 'Dial theme', group: 'yours' }]
	});
	const loose = await ask({ query: 'cpu temperature' }, { library: undefined });
	expect(loose.note).toContain('some of the words');
	expect(loose.sensors).toEqual({
		'cpu.total': expect.stringContaining('42'),
		'cpu.freq': 'no value yet'
	});
	const many = Array.from({ length: 45 }, (_, i) => `disk.${i}`);
	expect((await ask({ query: 'disk' }, { sensorIds: many })).more).toContain('5 more');
});

it('answers by topic', async () => {
	expect(Object.keys((await ask({ topic: 'sensors' })).sensors)).toHaveLength(3);
	expect((await ask({ topic: 'themes' })).themes).toContainEqual(
		expect.objectContaining({ theme: 'Dial theme' })
	);
	expect(await ask({ topic: 'theming' })).toEqual({ topic: 'theming', text: 'about theming' });
	expect(await ask({ topic: 'effects' })).toEqual({ topic: 'effects', text: 'about effects' });
	await expect(ask({ topic: 'weather' })).rejects.toThrow('Topics: sensors');
});

it('teaches the rows of a Readings widget with an example that is valid', () => {
	const { config } = describeWidget(getMeta('readings')!);
	const { rows } = config.find((f) => f.key === 'rows') as { rows: { example: unknown } };
	expect(readingProblems(rows.example)).toEqual([]);
});

it('teaches the items of an App Launcher the same way', () => {
	const { config } = describeWidget(getMeta('launcher')!);
	const { items } = config.find((f) => f.key === 'items') as { items: { example: unknown } };
	expect(launcherProblem(items.example)).toBeNull();
});

it('starts with the few widgets that most requests need, of those this computer has', async () => {
	registerMeta({ type: 'gauge' });
	const overview = await studioCatalog({}, context({ types: ['cat-dial', 'gauge'] }));
	expect(overview).toMatchObject({ core: { gauge: 'one value as a dial' } });
	expect(Object.keys((overview as { core: object }).core)).toEqual(['gauge']);
});

it('files widgets that something replaces under Legacy, and says what to use', async () => {
	registerMeta({ type: 'cat-old', category: 'Meters', replacedBy: 'cat-dial' });
	const { widgets } = (await studioCatalog({}, context({ types: ['cat-dial', 'cat-old'] }))) as {
		widgets: Record<string, Record<string, string>>;
	};
	expect(widgets).toEqual({
		Meters: { 'cat-dial': 'Show a dial.' },
		Legacy: { 'cat-old': 'Replaced by cat-dial; use that for new widgets.' }
	});
});

it('says that a list of devices is filled on the computer', () => {
	const sound = getMeta('tempo')!;
	expect(describeWidget(sound).config[0]).toMatchObject({
		key: 'device',
		options: expect.stringContaining('leave it out')
	});
});

it('says why a sensor has no value, and puts the closest match first', async () => {
	const sensorIds = ['net.down', 'cpu.total', 'cpu.temp'];
	const { sensors } = await ask({ query: 'show me the cpu temperature please' }, { sensorIds });
	expect(Object.keys(sensors)).toEqual(['cpu.temp', 'cpu.total']);
	expect(sensors['cpu.temp']).toContain('no value yet; needs LibreHardwareMonitor');
});
