import { DEFAULT_MENU_BAR_LOOK } from '../core/menuBar';
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { container, emptyMonitorLayout, leaf, type Library } from '../core/layoutTree';
import { LAYOUT_FIELDS, MAX_OPS, NODE_FIELDS, OP_FIELDS } from '../core/studioOps';
import { createWidget } from '../core/widget';
import { createStudioTools, type StudioActions } from './studioTools';
import type { StudioSnapshot } from './verifyStudioSnapshot';

type Json = Record<string, unknown>;
const report = {
	ok: true,
	measured: true,
	checked: 1,
	issues: [],
	visualReviewRequired: true
} as const;

function setup(more: Partial<StudioSnapshot> = {}) {
	let snapshot: StudioSnapshot = {
		target: 'monitor:one',
		editable: true,
		unsaved: false,
		area: { x: 0, y: 0, w: 800, h: 600 },
		boxes: new Map(),
		monitors: [
			{ key: 'one', label: 'One', current: true },
			{ key: 'two', label: 'Two', current: false }
		],
		monitor: emptyMonitorLayout(),
		library: {
			version: 1,
			defs: [
				{ id: 'def', name: 'Mine', size: { w: 1, h: 1 }, child: leaf(createWidget('clock', 'c')) }
			]
		} as Library,
		...more
	};
	let theme = {
		theme: '',
		css: '',
		overrides: {} as Record<string, string>,
		userThemes: ['Night']
	};
	let n = 0;
	const studio = {
		read: vi.fn(() => snapshot),
		selected: vi.fn<StudioActions['selected']>(() => []),
		commit: vi.fn<StudioActions['commit']>((next) => {
			snapshot = {
				...snapshot,
				monitor: next.monitor,
				library: next.library ?? snapshot.library,
				unsaved: true
			};
			return true;
		}),
		verify: vi.fn<StudioActions['verify']>(async () => ({ ...report, issues: [] })),
		ready: vi.fn(async () => {}),
		catalog: vi.fn(() => ({
			types: ['clock', 'gauge'],
			sensorIds: ['cpu.total'],
			readSensor: () => null,
			userThemes: ['Night'],
			docs: async () => ''
		})),
		theme: vi.fn(() => theme),
		setTheme: vi.fn(async (name: string) => {
			theme = {
				...theme,
				theme: name,
				css: '/* @setting --scope-fade "Persistence" Off=0s | Long=2s */'
			};
		}),
		setTokens: vi.fn(
			(tokens: Record<string, string>) =>
				void (theme = { ...theme, overrides: { ...theme.overrides, ...tokens } })
		),
		saveTheme: vi.fn<StudioActions['saveTheme']>(async (name, css) => {
			theme = { ...theme, theme: name, css };
		}),
		readTheme: vi.fn(async () => 'b { color: red; }'),
		tryEffect: vi.fn<StudioActions['tryEffect']>(async () => ({
			msPerFrame: 1,
			changePerSecond: 0.1,
			drawn: true
		})),
		effectProblem: vi.fn<StudioActions['effectProblem']>(),
		effectHiddenByLayer: vi.fn(() => false),
		openMonitor: vi.fn(async () => {}),
		openWidget: vi.fn(),
		newWidget: vi.fn(async () => {}),
		closeWidget: vi.fn(),
		undo: vi.fn(() => true),
		redo: vi.fn(() => false),
		save: vi.fn(async () => true),
		inbox: vi.fn<StudioActions['inbox']>(async () => []),
		inboxRun: vi.fn<StudioActions['inboxRun']>(),
		allow: vi.fn<StudioActions['allow']>(async () => 'allowed'),
		logs: vi.fn<StudioActions['logs']>(async () => []),
		region: vi.fn<StudioActions['region']>(() => ({ x: 1, y: 2, w: 3, h: 4 })),
		menuBar: null as StudioActions['menuBar'],
		wallpapers: vi.fn(async () => ['lake.jpg']),
		layouts: {
			list: vi.fn(async () => ['Starter', 'Work']),
			load: vi.fn(async () => emptyMonitorLayout()),
			save: vi.fn(async () => {})
		},
		makeId: (type: string) => `${type}-${++n}`
	} satisfies StudioActions;
	const integrations = vi.fn(async () => ({ integrations: [] }));
	const tools = createStudioTools(studio, integrations as never);
	let request = 0;
	const call = (name: string, args?: unknown) =>
		tools.call(name, args, new AbortController().signal, `r${++request}`) as Promise<Json>;
	return { studio, tools, call, integrations };
}

it('reads the grid, and the cells each free widget takes', async () => {
	const rect = { x: 410, y: 24, w: 100, h: 100 };
	const { call } = setup({
		monitor: {
			...emptyMonitorLayout(),
			mode: 'grid' as const,
			grid: { cols: 4, gap: 24 },
			floating: [leaf({ ...createWidget('gauge', 'g'), rect })]
		}
	});
	expect(await call('studio_read')).toMatchObject({
		mode: 'grid',
		grid: { cols: 4, rows: 3, gap: 24 },
		floating: [{ id: 'g', cells: { col: 3, row: 1, w: 1, h: 1 } }]
	});
});

it('reads the open layout, or one node of it whole', async () => {
	const { call } = setup({
		monitor: { root: container('root', 'col', []), floating: [leaf(createWidget('clock', 'c'))] },
		library: undefined
	});
	expect(await call('studio_read')).toMatchObject({
		target: 'monitor:one',
		myWidgets: [],
		theme: 'hairline',
		layout: { id: 'root' },
		floating: [{ id: 'c' }],
		revision: 'r1'
	});
	expect(await call('studio_read', { id: 'c' })).toMatchObject({
		node: { id: 'c' },
		revision: 'r2'
	});
	await expect(call('studio_read', { id: 'zz' })).rejects.toThrow('no node "zz"');
});

it('says what the user has selected, when there is something', async () => {
	const { studio, call } = setup();
	expect(await call('studio_read')).not.toHaveProperty('selected');
	studio.selected.mockReturnValue(['c']);
	expect(await call('studio_read')).toMatchObject({ selected: ['c'] });
});

it('applies a batch once and answers with what to do next', async () => {
	const { call, studio } = setup();
	const { revision } = await call('studio_read');
	studio.verify.mockImplementationOnce(async () => ({
		...report,
		issues: ['gauge-1', 'other', 'root'].map((id) => ({
			id,
			code: 'overflow',
			message: '',
			severity: 'warning' as const
		}))
	}));
	const ops = [
		{ op: 'insert', node: { ref: 'g', type: 'gauge', sensor: 'cpu.totl' } },
		{ op: 'setLayout', id: '$g', layout: { margin: 2 } },
		{ op: 'setLayout', id: 'root', layout: { gap: 2 } }
	];
	const done = await call('studio_apply', { revision, ops });
	expect(done).toMatchObject({
		applied: 3,
		refs: { g: 'gauge-1' },
		measured: true,
		revision: 'r2'
	});
	expect(done.warnings).toEqual([expect.stringContaining('Did you mean "cpu.total"')]);
	expect((done.issues as Json[]).map((i) => i.id)).toEqual(['gauge-1', 'root']);
	await expect(call('studio_apply', { revision, ops })).rejects.toThrow('expired');
	await expect(call('studio_apply', { ops })).rejects.toThrow('missing');
	expect(studio.commit).toHaveBeenCalledOnce();
});

it('changes nothing when any edit fails, and keeps the revision for a retry', async () => {
	const { call, studio } = setup();
	const { revision } = await call('studio_read');
	const bad = [{ op: 'clear' }, { op: 'remove', id: 'zz' }];
	await expect(call('studio_apply', { revision, ops: bad })).rejects.toThrow('Nothing was changed');
	expect(studio.commit).not.toHaveBeenCalled();
	studio.commit.mockReturnValueOnce(false);
	const ops = [{ op: 'clear' }];
	await expect(call('studio_apply', { revision, ops })).rejects.toThrow('layout changed');
	expect(await call('studio_apply', { revision, ops })).toMatchObject({ applied: 1 });
});

it('reports an applied edit as applied even when it cannot be measured', async () => {
	const { call, studio } = setup();
	const { revision } = await call('studio_read');
	studio.verify.mockRejectedValueOnce(new Error('Target changed'));
	const done = await call('studio_apply', { revision, ops: [{ op: 'clear' }] });
	expect(done).toMatchObject({ applied: 1 });
	expect(String(done.warnings)).toContain('Not measured: Error: Target changed');
});

it('refuses to edit a preview, and forgets old and cancelled revisions', async () => {
	const preview = setup({ editable: false });
	const ops = [{ op: 'clear' }];
	const { revision } = await preview.call('studio_read');
	await expect(preview.call('studio_apply', { revision, ops })).rejects.toThrow('preview');
	const { call, tools } = setup();
	for (let i = 0; i < 17; i++) await call('studio_read');
	await expect(call('studio_apply', { revision: 'r1', ops })).rejects.toThrow('expired');
	tools.forget('r17');
	await expect(call('studio_apply', { revision: 'r17', ops })).rejects.toThrow('expired');
});

it('answers about the new theme even when the editor is slow to show it', async () => {
	const { call, studio } = setup();
	const old = studio.theme();
	studio.theme
		.mockReturnValueOnce(old) // the request is read
		.mockReturnValueOnce(old) // two late renders
		.mockReturnValueOnce(old);
	const effect = { source: 'vec4 overlay(vec2 uv, vec2 p) { return vec4(0); }' };
	expect(await call('studio_theme', { name: 'Haze', effect })).toMatchObject({ theme: 'Haze' });
});

it('says so when the editor never shows the new theme', async () => {
	const { call, studio } = setup();
	studio.setTheme.mockResolvedValueOnce(undefined);
	vi.useFakeTimers();
	try {
		const answer = expect(call('studio_theme', { theme: 'Night' })).rejects.toThrow('did not show');
		await vi.runAllTimersAsync();
		await answer;
	} finally {
		vi.useRealTimers();
	}
});

it('tries an effect before it saves the theme with it', async () => {
	const { call, studio } = setup();
	const source = 'vec4 overlay(vec2 uv, vec2 p) { return vec4(0); }';
	const effect = { source, sensors: ['cpu.total'] };
	studio.tryEffect.mockResolvedValueOnce({ errors: [{ line: 2, message: 'syntax error' }] });
	await expect(call('studio_theme', { name: 'Haze', effect })).rejects.toThrow(
		/not saved[^]*line 2: syntax error/
	);
	expect(studio.saveTheme).not.toHaveBeenCalled();

	const done = await call('studio_theme', { name: 'Haze', effect });
	expect(done).toMatchObject({ effectResult: { msPerFrame: 1, warnings: [] }, effect: undefined });
	const [name, css] = studio.saveTheme.mock.calls[0];
	expect(name).toBe('Haze');
	studio.theme.mockReturnValue({ theme: 'Haze', css, overrides: {}, userThemes: ['Haze'] });
	expect(await call('studio_theme')).toMatchObject({ effect });
	expect(await call('studio_theme')).not.toHaveProperty('notOnDesktop');
	studio.effectHiddenByLayer.mockReturnValue(true);
	expect(await call('studio_theme')).toMatchObject({
		notOnDesktop: expect.stringContaining('Widget layer')
	});
	studio.effectProblem.mockReturnValue('It is too slow.');
	expect(await call('studio_theme')).toMatchObject({ effectIsOff: 'It is too slow.' });
});

it('changes the theme, its options and settings, or saves a stylesheet', async () => {
	const { call, studio } = setup();
	expect(await call('studio_theme')).toMatchObject({ theme: 'hairline' });
	expect(studio.setTokens).not.toHaveBeenCalled();
	const settings = { Persistence: 'Long' };
	expect(await call('studio_theme', { theme: 'vectorscope', settings })).toMatchObject({
		theme: 'vectorscope'
	});
	expect(studio.setTokens).toHaveBeenLastCalledWith({ '--scope-fade': '2s' });
	studio.setTheme.mockClear();
	await expect(call('studio_theme', { theme: 'nord', options: { font: 'x' } })).rejects.toThrow(
		'font'
	);
	expect(studio.setTheme).not.toHaveBeenCalled();
	// Checked before anything changes, whichever theme the settings belong to.
	const wrong = { Persistance: 'Long' };
	await expect(call('studio_theme', { theme: 'Night', settings: wrong })).rejects.toThrow(
		'no setting'
	);
	await expect(call('studio_theme', { theme: 'default', settings: wrong })).rejects.toThrow(
		'no setting'
	);
	await expect(
		call('studio_theme', { css: 'a { color: red; }', name: 'Dusk', settings: wrong })
	).rejects.toThrow('no setting');
	expect(studio.setTheme).not.toHaveBeenCalled();
	expect(studio.saveTheme).not.toHaveBeenCalled();
	// The shape belongs to the pixel font, in whichever order they are asked for.
	await call('studio_theme', { options: { shape: '20', font: 'pixel' } });
	expect(studio.theme().overrides).toMatchObject({ '--np-font-shape': '20' });
	await call('studio_theme', { css: 'a { color: red; }', name: 'Dusk' });
	expect(studio.saveTheme).toHaveBeenCalledWith('Dusk', 'a { color: red; }');
});

it('opens a monitor, a saved widget or a new one', async () => {
	const { call, studio } = setup();
	await call('studio_open', { create: 'New', size: { w: 10, h: 20 } });
	expect(studio.newWidget).toHaveBeenCalledWith('New', { w: 10, h: 20 });
	await expect(call('studio_open', { create: 'New', size: { w: 0, h: 1 } })).rejects.toThrow(
		'size'
	);
	await call('studio_open', { widget: 'Mine' });
	expect(studio.openWidget).toHaveBeenCalledWith('def');
	await expect(call('studio_open', { widget: 'Mina' })).rejects.toThrow('Did you mean "Mine"');
	expect(await call('studio_open')).toMatchObject({ target: 'monitor:one' });
	await call('studio_open', { monitor: 'one' });
	expect(studio.openMonitor).not.toHaveBeenCalled();
	await call('studio_open', { monitor: 'two' });
	expect(studio.openMonitor).toHaveBeenCalledWith('two');
	await expect(call('studio_open', { monitor: 'six' })).rejects.toThrow('Monitors: one, two');
	const dirty = setup({ unsaved: true, library: undefined });
	await dirty.call('studio_open', { monitor: 'two' }); // the changes to the first are kept
	expect(dirty.studio.openMonitor).toHaveBeenCalledWith('two');
	await expect(dirty.call('studio_open', { widget: 'Mine' })).rejects.toThrow('My widgets has no');
});

it('undoes, redoes and saves', async () => {
	const { call, studio } = setup();
	expect(await call('studio_history', { action: 'undo' })).toMatchObject({ done: 'undo' });
	await expect(call('studio_history', { action: 'redo' })).rejects.toThrow('nothing to redo');
	expect(await call('studio_history', { action: 'save' })).toEqual({
		done: 'save',
		unsaved: false,
		revision: 'r3'
	});
	studio.save.mockResolvedValueOnce(false);
	await expect(call('studio_history', { action: 'save' })).rejects.toThrow('could not save');
	await expect(call('studio_history')).rejects.toThrow('undo, redo or save');
});

it('finds what to capture, measures, searches and passes integrations on', async () => {
	const { call, studio, integrations } = setup();
	expect(await call('studio_region', { id: 'c' })).toEqual({ x: 1, y: 2, w: 3, h: 4 });
	studio.region.mockReturnValue(null);
	await expect(call('studio_region')).rejects.toThrow('The canvas');
	expect(await call('studio_verify')).toMatchObject({ ok: true });
	expect(await call('studio_catalog', { topic: 'sensors' })).toHaveProperty('sensors');
	await call('studio_integrations', {});
	expect(integrations).toHaveBeenCalledOnce();
	await expect(call('shell')).rejects.toThrow('Unknown studio tool');
});

it('edits the menu bar where there is one', async () => {
	const { call, studio } = setup();
	await expect(call('studio_menu_bar')).rejects.toThrow('macOS only');
	let config = {
		enabled: true,
		items: [{ sensor: 'cpu.total', label: 'CPU' }],
		widgets: [],
		look: DEFAULT_MENU_BAR_LOOK
	};
	const save = vi.fn(async (next) => (config = next));
	studio.menuBar = {
		read: async () => config,
		save,
		image: async () => ({ image: 'data:image/png;base64,AA', tint: true })
	};
	expect(await call('studio_menu_bar', {})).toEqual(config);
	expect(save).not.toHaveBeenCalled();
	expect(
		await call('studio_menu_bar', { items: [{ sensor: 'cpu.totl' }, { sensor: 'cpu.total' }] })
	).toMatchObject({
		items: [{ sensor: 'cpu.totl' }, { sensor: 'cpu.total' }],
		warnings: [expect.stringMatching(/cpu\.totl.*cpu\.total/)]
	});
	await expect(call('studio_menu_bar', { items: 3 })).rejects.toThrow('Nothing was changed');
	expect(save).toHaveBeenCalledOnce();

	// An agent draws the icon as text, and is told that it is set rather than sent the pixels.
	expect(await call('studio_menu_bar', { look: { image: '<svg/>' } })).toMatchObject({
		look: { icon: 'custom', image: 'set', tint: true }
	});
	expect(config.look.image).toBe('data:image/png;base64,AA');
	// Sent back as it was read, the image stays; empty, it goes.
	const { look } = (await call('studio_menu_bar', {})) as typeof config;
	await call('studio_menu_bar', { look: { ...look, separator: '|' } });
	expect(config.look).toMatchObject({ image: 'data:image/png;base64,AA', separator: '|' });
	await call('studio_menu_bar', { look: { icon: 'cat', image: '' } });
	expect(config.look.image).toBe('');
	await call('studio_menu_bar', { look: { image: '<svg/>', tint: false } });
	expect(config.look.tint).toBe(false);

	// A widget's own icon is drawn too, unless it is a picture already.
	const png = 'data:image/png;base64,BB';
	await call('studio_menu_bar', {
		widgets: [{ type: 'keepawake', config: { trayIcon: true, iconOn: '<svg/>', iconOff: png } }]
	});
	expect(config.widgets).toMatchObject([
		{ config: { iconOn: 'data:image/png;base64,AA', iconOff: png } }
	]);
});

it('publishes exactly the edits Studio accepts', () => {
	const { tools } = JSON.parse(readFileSync('../widgetsack/src/mcp/tools.json', 'utf8')) as {
		tools: { name: string; inputSchema: { properties: Record<string, Json> } }[];
	};
	const ops = tools.find((t) => t.name === 'studio_apply')!.inputSchema.properties
		.ops as unknown as {
		maxItems: number;
		items: { properties: Record<string, { enum?: string[]; properties?: Json }> };
	};
	const { properties } = ops.items;
	const sorted = (names: Iterable<string>) => [...new Set(names)].sort();
	expect(ops.maxItems).toBe(MAX_OPS);
	expect(sorted(properties.op.enum!)).toEqual(sorted(Object.keys(OP_FIELDS)));
	const fields = Object.values(OP_FIELDS).flatMap((all) => all.flatMap((f) => Object.keys(f)));
	expect(sorted(Object.keys(properties))).toEqual(sorted(['op', ...fields]));
	expect(sorted(Object.keys(properties.node.properties!))).toEqual(sorted(NODE_FIELDS));
	expect(sorted(Object.keys(properties.layout.properties!))).toEqual(sorted(LAYOUT_FIELDS));
});

it('keeps a block as a saved widget, and names both sides of an overlap', async () => {
	const { call, studio } = setup();
	const { revision } = await call('studio_read');
	studio.verify.mockResolvedValueOnce({
		...report,
		issues: [
			{ id: 'old', other: 'clock-1', severity: 'warning', code: 'overlap', message: 'Covers' },
			{ id: 'old', other: 'far', severity: 'warning', code: 'overlap', message: 'Covers' }
		]
	});
	const done = await call('studio_apply', {
		revision,
		ops: [{ op: 'insert', node: { type: 'clock', ref: 'c' }, at: 'top right' }]
	});
	expect(done.issues).toMatchObject([{ other: 'clock-1' }]);
	const saved = await call('studio_apply', {
		revision: done.revision,
		ops: [{ op: 'saveWidget', id: 'clock-1', name: 'Server' }]
	});
	expect(saved.addedIds).toHaveLength(1);
	expect((await call('studio_read')).myWidgets).toMatchObject([
		{ name: 'Mine' },
		{ name: 'Server' }
	]);
});

it('puts only the user’s own files behind the widgets', async () => {
	const { call } = setup();
	const set = async (src: string, kind = 'image') =>
		call('studio_apply', {
			revision: (await call('studio_read')).revision,
			ops: [{ op: 'setBackground', background: { kind, src } }]
		});
	await expect(set('lak.jpg')).rejects.toThrow('has no "lak.jpg". Did you mean "lake.jpg"?');
	await set('lake.jpg');
	expect((await call('studio_read')).background).toEqual({ kind: 'image', src: 'lake.jpg' });
	await set('#101418', 'color');
	expect((await call('studio_read')).background).toMatchObject({ kind: 'color' });
	const none = setup();
	none.studio.wallpapers.mockResolvedValue([]);
	await expect(
		none.call('studio_apply', {
			revision: (await none.call('studio_read')).revision,
			ops: [{ op: 'setBackground', background: { kind: 'image', src: 'a.png' } }]
		})
	).rejects.toThrow('Files: none');
});

it('lists, loads and saves layouts, overwriting one only when told to', async () => {
	const { call, studio } = setup();
	expect(await call('studio_layouts')).toEqual({ layouts: ['Starter', 'Work'] });
	expect(await call('studio_layouts', { action: 'load', name: 'Work' })).toMatchObject({
		loaded: 'Work',
		unsaved: true
	});
	const save = (more: object) => call('studio_layouts', { action: 'save', ...more });
	await expect(save({ name: 'work' })).rejects.toThrow('"replace": true');
	expect(await save({ name: 'work', replace: true })).toEqual({ saved: 'work' });
	expect(studio.layouts.save).toHaveBeenLastCalledWith('work', expect.anything(), true);
	await save({ name: ' New ' });
	expect(studio.layouts.save).toHaveBeenLastCalledWith('New', expect.anything(), false);

	await expect(save({ name: 'Built-in: Starter', replace: true })).rejects.toThrow('comes with');
	await expect(save({})).rejects.toThrow('"name" is missing');
	await expect(call('studio_layouts', { action: 'drop' })).rejects.toThrow('list, load or save');
	await expect(call('studio_layouts', { action: 'load', name: 'Wrk' })).rejects.toThrow('"Work"');
	await expect(call('studio_layouts', { action: 'load', name: 'Zzzzzz' })).rejects.toThrow(
		'Layouts: Starter, Work.'
	);
	studio.commit.mockReturnValueOnce(false);
	await expect(call('studio_layouts', { action: 'load', name: 'Work' })).rejects.toThrow('changed');
	const inside = setup({ docksOnly: true });
	await expect(inside.call('studio_layouts', { action: 'load', name: 'Work' })).rejects.toThrow(
		'studio_open {}'
	);
});

it('has no mode or cells to report inside an open widget', async () => {
	const read = await setup({ docksOnly: true }).call('studio_read');
	expect(read).not.toHaveProperty('mode');
	expect(read).not.toHaveProperty('grid');
});

it('reads what waits in the Inbox, and the log when asked', async () => {
	const { studio, call } = setup();
	studio.inbox.mockResolvedValue([
		{ kind: 'claude', id: 'claude' },
		{ kind: 'update', id: 'update:9', version: '9' }
	]);
	studio.logs.mockResolvedValue(
		['info', 'warn', 'error', 'error'].map((level, i) => ({
			ts_ms: i,
			level: level as 'info',
			target: i === 3 ? 'ha' : 'sensors',
			message: `line ${i}`
		}))
	);
	const waiting = {
		needsApproval: [{ id: 'claude', title: 'Claude usage' }],
		messages: [{ id: 'update:9', title: 'Version 9 is available' }]
	};
	expect(await call('studio_inbox')).toMatchObject(waiting);
	expect(studio.logs).not.toHaveBeenCalled();
	studio.inboxRun.mockReturnValueOnce({ busy: true, error: '' });
	expect((await call('studio_inbox')).needsApproval).toMatchObject([{ running: true }]);
	studio.inboxRun.mockReturnValueOnce({ busy: false, error: 'refused' });
	expect((await call('studio_inbox')).needsApproval).toMatchObject([{ failed: 'refused' }]);
	const lines = async (log: object) =>
		((await call('studio_inbox', { log })).log as string[]).map((line) => line.slice(-6));
	expect(await call('studio_inbox', { log: {} })).toMatchObject(waiting);
	expect(await lines({})).toEqual(['line 1', 'line 2', 'line 3']);
	expect(await lines({ level: 'info', limit: 2 })).toEqual(['line 2', 'line 3']);
	expect(await lines({ source: 'ha' })).toEqual(['line 3']);
	for (const [log, problem] of [
		[null, '"log" must be'],
		['all', '"log" must be'],
		[{ level: 'loud' }, '"level" must be'],
		[{ source: 3 }, '"source" must be'],
		[{ limit: 0 }, '"limit" must be'],
		[{ limit: 201 }, '"limit" must be'],
		[{ limit: 1.5 }, '"limit" must be']
	] as const)
		await expect(call('studio_inbox', { log })).rejects.toThrow(problem);
});

it('allows only what waits for approval, and passes a refusal on', async () => {
	const { studio, call } = setup();
	const claude = { kind: 'claude', id: 'claude' } as const;
	studio.inbox.mockResolvedValue([
		claude,
		{ kind: 'package', id: 'package:moon', packageId: 'moon', name: 'Moon', parts: ['network'] },
		{ kind: 'update', id: 'update:9', version: '9' }
	]);
	expect(await call('studio_allow', { id: 'claude' })).toEqual({
		id: 'claude',
		state: 'allowed'
	});
	expect(studio.allow).toHaveBeenCalledExactlyOnceWith(claude, expect.any(AbortSignal));
	for (const id of ['update:9', 'gone', undefined])
		await expect(call('studio_allow', { id })).rejects.toThrow('Nothing with that id');
	await expect(call('studio_allow', { id: 'package:moon' })).rejects.toThrow(
		'Only the user can review'
	);
	expect(studio.allow).toHaveBeenCalledOnce();
	studio.allow.mockRejectedValueOnce(new Error('Only the user can allow this'));
	await expect(call('studio_allow', { id: 'claude' })).rejects.toThrow('Only the user');
});
