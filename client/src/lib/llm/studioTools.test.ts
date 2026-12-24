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
		commit: vi.fn<StudioActions['commit']>((next) => {
			snapshot = { ...snapshot, monitor: next.monitor, unsaved: true };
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
		region: vi.fn<StudioActions['region']>(() => ({ x: 1, y: 2, w: 3, h: 4 })),
		menuBar: null as StudioActions['menuBar'],
		makeId: (type: string) => `${type}-${++n}`
	} satisfies StudioActions;
	const integrations = vi.fn(async () => ({ integrations: [] }));
	const tools = createStudioTools(studio, integrations as never);
	let request = 0;
	const call = (name: string, args?: unknown) =>
		tools.call(name, args, new AbortController().signal, `r${++request}`) as Promise<Json>;
	return { studio, tools, call, integrations };
}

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
	await expect(dirty.call('studio_open', { monitor: 'two' })).rejects.toThrow('unsaved');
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
