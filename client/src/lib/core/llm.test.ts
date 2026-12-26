import { describe, it, expect } from 'vitest';
import { emptyRoot, isContainer, isLeaf, isGroup, type MonitorLayout } from './layoutTree';
import {
	beforeTurn,
	chatRounds,
	modelInUse,
	applyAssistantOps,
	applyDelta,
	buildAssistantMessages,
	buildBriefingMessages,
	buildLayoutUserPrompt,
	buildTranslateMessages,
	buildLayoutSystemPrompt,
	describeLayout,
	emptyChat,
	formatReadings,
	parseAssistantReply,
	providerMeta,
	pushUser,
	sanitizeAssistantConfig,
	startTurn,
	toMessages,
	type AssistantOp
} from './llm';
import { container, group, leaf } from './layoutTree';
import { createWidget, registerMeta } from './widget';
import { listMetas, type WidgetMeta } from './widget';

const monitor = (): MonitorLayout => ({ root: emptyRoot(), floating: [] });

// A deterministic id generator for the pure applier (the editor passes a rand-based one).
function counter(): (type: string) => string {
	let n = 0;
	return (type: string) => `${type}-${++n}`;
}

describe('providers', () => {
	it('resolves known providers and falls back to openai', () => {
		expect(providerMeta('ollama').needsKey).toBe(false);
		expect(providerMeta('anthropic').needsKey).toBe(true);
		expect(providerMeta('nonsense').id).toBe('openai');
	});
});

describe('chat reducer (applyDelta)', () => {
	it('streams tokens into the matching turn and finalizes on done', () => {
		let s = startTurn(emptyChat(), 'r1');
		s = applyDelta(s, { requestId: 'r1', token: 'Hel', done: false });
		s = applyDelta(s, { requestId: 'r1', token: 'lo', done: false });
		expect(s.turns[0].content).toBe('Hello');
		expect(s.turns[0].streaming).toBe(true);
		s = applyDelta(s, { requestId: 'r1', token: '', done: true });
		expect(s.turns[0].streaming).toBe(false);
	});

	it('records an error frame and stops streaming', () => {
		let s = startTurn(emptyChat(), 'r1');
		s = applyDelta(s, { requestId: 'r1', token: '', done: true, error: 'bad key' });
		expect(s.turns[0].error).toBe('bad key');
		expect(s.turns[0].streaming).toBe(false);
	});

	it('seeds a turn for an unknown id rather than dropping the token', () => {
		const s = applyDelta(emptyChat(), { requestId: 'x', token: 'hi', done: false });
		expect(s.turns).toHaveLength(1);
		expect(s.turns[0].content).toBe('hi');
	});

	it('returns the SAME state for a no-op frame (duplicate done / done for unknown id)', () => {
		const base = applyDelta(startTurn(emptyChat(), 'r1'), {
			requestId: 'r1',
			token: 'hi',
			done: true
		});
		// a second terminal done for the now-finalized turn changes nothing → same reference (no re-render)
		expect(applyDelta(base, { requestId: 'r1', token: '', done: true })).toBe(base);
		// a done for an id we never opened is also a no-op
		expect(applyDelta(base, { requestId: 'ghost', token: '', done: true })).toBe(base);
	});

	it('seeds an unknown-id turn already in the error state when the first frame is an error', () => {
		// not done, unknown id, but carries an error → seed a non-streaming turn that records it.
		const s = applyDelta(emptyChat(), {
			requestId: 'z',
			token: '',
			done: false,
			error: 'rate limited'
		});
		expect(s.turns).toHaveLength(1);
		expect(s.turns[0].error).toBe('rate limited');
		expect(s.turns[0].streaming).toBe(false);
	});
});

describe('pushUser / toMessages', () => {
	it('appends a user turn', () => {
		const s = pushUser(emptyChat(), 'u1', 'hello there');
		expect(s.turns).toEqual([{ id: 'u1', role: 'user', content: 'hello there' }]);
	});

	it('flattens the transcript to ChatMessages, dropping empty + errored turns', () => {
		let s = pushUser(emptyChat(), 'u1', 'hi');
		s = startTurn(s, 'a1'); // empty streaming assistant turn → dropped (content.length 0)
		s = applyDelta(s, { requestId: 'a1', token: 'hey', done: true });
		s = startTurn(s, 'a2'); // a second turn we mark errored → dropped
		s = applyDelta(s, { requestId: 'a2', token: 'partial', done: true, error: 'boom' });
		expect(toMessages(s)).toEqual([
			{ role: 'user', content: 'hi' },
			{ role: 'assistant', content: 'hey' }
		]);
	});
});

describe('a long or changed conversation', () => {
	const turns = Array.from({ length: 61 }, (_, i) => ({
		id: `t${i}`,
		role: i % 2 ? ('assistant' as const) : ('user' as const),
		content: `${i}`
	}));

	it('sends the latest part, beginning with a question', () => {
		const sent = toMessages({ turns });
		expect(sent).toHaveLength(39);
		expect(sent[0]).toEqual({ role: 'user', content: '22' });
		expect(toMessages({ turns: [turns[1]] })).toHaveLength(1);
	});

	it('goes back to before a turn', () => {
		expect(beforeTurn({ turns }, 't2').turns.map((t) => t.id)).toEqual(['t0', 't1']);
		expect(beforeTurn({ turns }, 'gone').turns).toBe(turns);
	});

	it('puts each answer with its question', () => {
		const ids = chatRounds(turns.slice(1, 5)).map((round) => round.map((t) => t.id));
		expect(ids).toEqual([['t1'], ['t2', 't3'], ['t4']]);
	});
});

it('shows the model that is asked for where a saved one was only an old default', () => {
	const meta = providerMeta('openai');
	const used = (url: string, saved?: string) => modelInUse(meta, url, saved, meta.sampleModels);
	expect(used(meta.defaultBaseUrl, 'gpt-4o-mini')).toBe('gpt-6-luna');
	expect(used('http://localhost:1234', 'gpt-4o-mini')).toBe('gpt-4o-mini');
	expect(used(meta.defaultBaseUrl, 'gpt-6-sol')).toBe('gpt-6-sol');
	expect(used(meta.defaultBaseUrl)).toBe('gpt-6-luna');
	expect(modelInUse(meta, '', '', [])).toBe('');
});

describe('parseAssistantReply', () => {
	it('parses a bare ops object', () => {
		const r = parseAssistantReply('{"ops":[{"op":"clear"}],"summary":"cleared"}');
		expect(r?.ops).toEqual([{ op: 'clear' }]);
		expect(r?.summary).toBe('cleared');
	});

	it('tolerates markdown fences and surrounding prose', () => {
		const reply =
			'Sure!\n```json\n{ "ops": [ { "op": "addWidget", "widgetType": "gauge" } ], "summary": "added a gauge" }\n```\nDone.';
		const r = parseAssistantReply(reply);
		expect(r?.ops).toHaveLength(1);
		expect((r!.ops[0] as { widgetType: string }).widgetType).toBe('gauge');
	});

	it('drops ops with an unknown verb and returns the valid ones', () => {
		const r = parseAssistantReply('{"ops":[{"op":"nuke"},{"op":"clear"}]}');
		expect(r?.ops).toEqual([{ op: 'clear' }]);
	});

	it('skips a leading sibling object (reasoning envelope) and finds the ops object', () => {
		const reply =
			'{"thinking":"let me plan {nested}"}\n{"ops":[{"op":"clear"}],"summary":"cleared"}';
		const r = parseAssistantReply(reply);
		expect(r?.ops).toEqual([{ op: 'clear' }]);
		expect(r?.summary).toBe('cleared');
	});

	it('ignores braces inside string literals (escapes do not miscount depth)', () => {
		// The summary string contains an escaped quote and a brace; the brace-counter must not be
		// fooled into ending the object early.
		const r = parseAssistantReply('{"ops":[{"op":"clear"}],"summary":"a \\" and a } brace"}');
		expect(r?.ops).toEqual([{ op: 'clear' }]);
		expect(r?.summary).toBe('a " and a } brace');
	});

	it('returns null when the only brace opens an unbalanced (never-closed) object', () => {
		// No balanced candidate yields, and the whole-string fallback fails to parse → null.
		expect(parseAssistantReply('prefix {"ops":[{"op":"clear"}')).toBeNull();
	});

	it('skips a whole-string candidate that JSON-parses to a falsy value (null)', () => {
		// No `{` → jsonObjectCandidates yields nothing; the whole-string fallback parses to `null`,
		// which the `!parsed` guard rejects → null.
		expect(parseAssistantReply('null')).toBeNull();
	});
});

describe('briefing', () => {
	it('formats a readings snapshot and drops blanks', () => {
		expect(formatReadings({ 'cpu.total': 42, 'gpu.util': 7, 'net.adapter': '' })).toBe(
			'cpu.total=42, gpu.util=7'
		);
		expect(formatReadings({})).toBe('(no readings available)');
	});

	it('builds a system + user briefing message pair', () => {
		const m = buildBriefingMessages({ 'cpu.total': 90 });
		expect(m).toHaveLength(2);
		expect(m[0].role).toBe('system');
		expect(m[1].content).toContain('cpu.total=90');
	});

	it('builds an assistant message pair from a custom prompt + readings', () => {
		const m = buildAssistantMessages('Are we OK?', { 'cpu.total': 50 });
		expect(m[0].role).toBe('system');
		expect(m[1].content).toContain('Are we OK?');
		expect(m[1].content).toContain('cpu.total=50');
	});

	it('asks for the language of the app', () => {
		expect(buildAssistantMessages('Hi', {}, 'Deutsch')[0].content).toContain('Reply in Deutsch');
		expect(buildAssistantMessages('Hi', {})[0].content).not.toContain('Reply in');
	});

	it('falls back to a default instruction when the assistant prompt is blank', () => {
		const m = buildAssistantMessages('   ', { 'cpu.total': 50 });
		expect(m[1].content).toContain('Summarize my system status in one short sentence.');
	});

	it('builds translate messages targeting a language', () => {
		const m = buildTranslateMessages('hello', 'Spanish');
		expect(m[0].content).toContain('Spanish');
		expect(m[1].content).toBe('hello');
		// blank target falls back to English
		expect(buildTranslateMessages('hi', '  ')[0].content).toContain('English');
	});
});

describe('buildLayoutSystemPrompt', () => {
	it('lists real widget types and the supplied sensors', () => {
		const prompt = buildLayoutSystemPrompt(listMetas(), ['cpu.total', 'gpu.util']);
		expect(prompt).toContain('gauge');
		expect(prompt).toContain('cpu.total');
		expect(prompt).toContain('gpu.util');
		// the op grammar is taught
		expect(prompt).toContain('addWidget');
	});

	it('filters out the spacer and exercises the meta-default fallbacks', () => {
		// A bare meta with no defaultConfig/binds/description/label exercises every `??` fallback:
		// binds defaults to 'scalar' ("takes a sensor"), no config string, falls back to the type as label.
		const metas: WidgetMeta[] = [
			{ type: 'spacer' }, // filtered out
			{ type: 'bare' }, // no binds → 'scalar' → "takes a sensor"; no cfg; label/desc → type
			{ type: 'selfsrc', binds: 'none', label: 'Self', description: 'a self-sourcing widget' }
		];
		const prompt = buildLayoutSystemPrompt(metas, []);
		expect(prompt).not.toContain('- spacer:');
		expect(prompt).toContain('- bare: bare takes a sensor.');
		expect(prompt).toContain('- selfsrc: a self-sourcing widget self-sourcing (no sensor).');
		// empty sensor list renders the placeholder
		expect(prompt).toContain('(none reported yet)');
	});

	it('uses the label when there is no description', () => {
		const prompt = buildLayoutSystemPrompt(
			[{ type: 'x', label: 'Labelled', defaultConfig: { color: 'red' } }],
			['cpu.total']
		);
		// label is used as the description fallback, and config keys are listed
		expect(prompt).toContain('- x: Labelled takes a sensor. config: color.');
	});
});

describe('buildLayoutUserPrompt', () => {
	it('renders an empty layout placeholder and the instruction', () => {
		const p = buildLayoutUserPrompt('add a clock', monitor());
		expect(p).toContain('Current layout:\n(empty)');
		expect(p).toContain('Request: add a clock');
	});

	it('lists each placed widget with its container and sensor', () => {
		const res = applyAssistantOps(
			monitor(),
			[{ op: 'addWidget', widgetType: 'gauge', sensor: 'cpu.total' }],
			counter()
		);
		const id = res.addedIds[0];
		const p = buildLayoutUserPrompt('tweak it', res.monitor);
		expect(p).toContain(`${id} (gauge, sensor=cpu.total) in`);
	});

	it('omits the sensor= clause for a self-sourcing (sensorless) widget', () => {
		const res = applyAssistantOps(monitor(), [{ op: 'addWidget', widgetType: 'clock' }], counter());
		const id = res.addedIds[0];
		const p = buildLayoutUserPrompt('go', res.monitor);
		// clock self-sources → no `sensor=` clause for that line
		expect(p).toContain(`${id} (clock) in`);
		expect(p).not.toContain(`${id} (clock, sensor=`);
	});
});

describe('describeLayout', () => {
	it('describes a group leaf as type "group" and walks floating nodes', () => {
		const clock = leaf(createWidget('clock', 'c1'));
		const g = leaf(group('g1', { w: 100, h: 100 }, clock));
		const floatingGauge = leaf(createWidget('gauge', 'f1'));
		const m: MonitorLayout = {
			root: container('root', 'col', [g]),
			floating: [floatingGauge]
		};
		const items = describeLayout(m);
		const grp = items.find((i) => i.id === 'g1');
		expect(grp?.type).toBe('group');
		expect(grp?.container).toBe('root');
		const flt = items.find((i) => i.id === 'f1');
		expect(flt?.container).toBe('floating');
	});
});

describe('applyAssistantOps', () => {
	it('adds a sensor-bound widget into the root', () => {
		const ops: AssistantOp[] = [
			{ op: 'addWidget', widgetType: 'gauge', sensor: 'cpu.total', config: { label: 'CPU' } }
		];
		const res = applyAssistantOps(monitor(), ops, counter());
		expect(res.applied).toBe(1);
		expect(res.errors).toHaveLength(0);
		const items = describeLayout(res.monitor);
		expect(items).toHaveLength(1);
		expect(items[0].type).toBe('gauge');
		expect(items[0].sensor).toBe('cpu.total');
		// the config override landed
		const leafNode = res.monitor.root.children[0];
		expect(isLeaf(leafNode) && !isGroup(leafNode.unit) && leafNode.unit.config.label).toBe('CPU');
	});

	it('rejects a sensor on a self-sourcing widget but still places it', () => {
		const res = applyAssistantOps(
			monitor(),
			[{ op: 'addWidget', widgetType: 'clock', sensor: 'cpu.total' }],
			counter()
		);
		expect(res.applied).toBe(1);
		expect(res.errors.join(' ')).toMatch(/self-sourcing/);
		expect(describeLayout(res.monitor)[0].sensor).toBeUndefined();
	});

	it('setSensor enforces the self-sourcing gate too (a clock cannot be given a sensor)', () => {
		let res = applyAssistantOps(monitor(), [{ op: 'addWidget', widgetType: 'clock' }], counter());
		const id = res.addedIds[0];
		res = applyAssistantOps(res.monitor, [{ op: 'setSensor', id, sensor: 'cpu.total' }], counter());
		expect(res.applied).toBe(0);
		expect(res.errors.join(' ')).toMatch(/self-sourcing/);
		expect(describeLayout(res.monitor)[0].sensor).toBeUndefined();
	});

	it('setSensor rebinds a sensor-bound widget', () => {
		let res = applyAssistantOps(
			monitor(),
			[{ op: 'addWidget', widgetType: 'gauge', sensor: 'cpu.total' }],
			counter()
		);
		const id = res.addedIds[0];
		res = applyAssistantOps(res.monitor, [{ op: 'setSensor', id, sensor: 'gpu.util' }], counter());
		expect(res.applied).toBe(1);
		expect(describeLayout(res.monitor)[0].sensor).toBe('gpu.util');
	});

	it('a sensor-bound widget added with no sensor keeps its type default (intentional)', () => {
		// addWidget gauge with no `sensor` inherits the meta default (cpu.total) — a useful starting
		// point the user can rebind, rather than an unbound placeholder. Pinned so it can't drift silently.
		const res = applyAssistantOps(monitor(), [{ op: 'addWidget', widgetType: 'gauge' }], counter());
		expect(describeLayout(res.monitor)[0].sensor).toBe('cpu.total');
	});

	it("defaults a meta with no explicit binds to 'scalar' (sensor is accepted)", () => {
		// Every built-in meta declares binds; register a synthetic one with binds undefined to drive
		// the `meta.binds ?? 'scalar'` fallback in addWidget — the sensor must then be accepted.
		registerMeta({ type: 'no-binds-test', label: 'NoBinds' });
		let res = applyAssistantOps(
			monitor(),
			[{ op: 'addWidget', widgetType: 'no-binds-test', sensor: 'cpu.total' }],
			counter()
		);
		expect(res.applied).toBe(1);
		expect(res.errors).toHaveLength(0);
		expect(describeLayout(res.monitor)[0].sensor).toBe('cpu.total');

		// setSensor on the same leaf drives leafBinds' `?? 'scalar'` fallback (meta.binds undefined),
		// which the SENSOR_BINDS gate then accepts.
		const id = res.addedIds[0];
		res = applyAssistantOps(res.monitor, [{ op: 'setSensor', id, sensor: 'gpu.util' }], counter());
		expect(res.applied).toBe(1);
		expect(describeLayout(res.monitor)[0].sensor).toBe('gpu.util');
	});

	it('reports an unknown widget type without aborting the batch', () => {
		const res = applyAssistantOps(
			monitor(),
			[
				{ op: 'addWidget', widgetType: 'definitely-not-real' },
				{ op: 'addWidget', widgetType: 'clock' }
			],
			counter()
		);
		expect(res.applied).toBe(1); // only the clock
		expect(res.errors.join(' ')).toMatch(/unknown widget type/);
		expect(describeLayout(res.monitor)).toHaveLength(1);
	});

	it('removes, reconfigures, and clears', () => {
		let res = applyAssistantOps(
			monitor(),
			[{ op: 'addWidget', widgetType: 'gauge', sensor: 'cpu.total' }],
			counter()
		);
		const id = res.addedIds[0];
		res = applyAssistantOps(
			res.monitor,
			[{ op: 'setConfig', id, config: { max: 200 } }],
			counter()
		);
		const node = res.monitor.root.children[0];
		expect(isLeaf(node) && !isGroup(node.unit) && node.unit.config.max).toBe(200);

		res = applyAssistantOps(res.monitor, [{ op: 'removeWidget', id }], counter());
		expect(describeLayout(res.monitor)).toHaveLength(0);

		// clear is a no-op-safe reset
		const cleared = applyAssistantOps(res.monitor, [{ op: 'clear' }], counter());
		expect(isContainer(cleared.monitor.root)).toBe(true);
		expect(cleared.monitor.root.children).toHaveLength(0);
	});

	it('nests into a created container', () => {
		let res = applyAssistantOps(monitor(), [{ op: 'addContainer', kind: 'row' }], counter());
		const containerId = res.addedIds[0];
		res = applyAssistantOps(
			res.monitor,
			[{ op: 'addWidget', widgetType: 'clock', parent: containerId }],
			counter()
		);
		const item = describeLayout(res.monitor).find((i) => i.type === 'clock');
		expect(item?.container).toBe(containerId);
	});

	it('does not mutate the input monitor', () => {
		const m = monitor();
		const before = JSON.stringify(m);
		applyAssistantOps(m, [{ op: 'addWidget', widgetType: 'clock' }], counter());
		expect(JSON.stringify(m)).toBe(before);
	});

	it('validates proposed config against the widget meta on addWidget AND setConfig', () => {
		let res = applyAssistantOps(
			monitor(),
			[
				{
					op: 'addWidget',
					widgetType: 'gauge',
					// JSON.parse (what a model reply goes through) yields an OWN `__proto__` key
					config: JSON.parse('{"label":"CPU","max":"lots","bogus":1,"__proto__":{"polluted":true}}')
				}
			],
			counter()
		);
		const cfgOf = (r: typeof res): Record<string, unknown> =>
			(
				(r.monitor.root.children[0] as ReturnType<typeof leaf>).unit as {
					config: Record<string, unknown>;
				}
			).config;
		expect(cfgOf(res).label).toBe('CPU');
		expect(cfgOf(res).max).not.toBe('lots'); // wrong type → rejected (default kept)
		expect('bogus' in cfgOf(res)).toBe(false); // unknown key → dropped
		expect(({} as Record<string, unknown>).polluted).toBeUndefined();
		expect(res.errors.join(' ')).toMatch(/"max" must be a number/);
		expect(res.errors.join(' ')).toMatch(/unknown config key "bogus"/);
		expect(res.errors.join(' ')).toMatch(/refused config key "__proto__"/);

		const id = res.addedIds[0];
		res = applyAssistantOps(
			res.monitor,
			[{ op: 'setConfig', id, config: { max: 200, min: null, nope: 'x' } }],
			counter()
		);
		expect(res.applied).toBe(1);
		expect(cfgOf(res).max).toBe(200);
		expect(cfgOf(res).min).not.toBeNull();
		expect('nope' in cfgOf(res)).toBe(false);
	});

	it('refuses to switch an iframe sandbox off (addWidget and setConfig)', () => {
		let res = applyAssistantOps(
			monitor(),
			[
				{
					op: 'addWidget',
					widgetType: 'iframe',
					config: { url: 'https://a.example', sandbox: false }
				}
			],
			counter()
		);
		// The agent may not add an embedded page at all; the sandbox refusal is still reported.
		expect(res.monitor.root.children).toEqual([]);
		expect(res.errors.join(' ')).toMatch(/refused sandbox: false/);
		expect(res.errors.join(' ')).toMatch(/refused iframe/);
		// A user-placed iframe can't be reconfigured by the agent either.
		const placed: MonitorLayout = {
			root: container('root', 'col', [
				leaf({ ...createWidget('iframe', 'web'), config: { url: 'https://a.example' } })
			]),
			floating: []
		};
		res = applyAssistantOps(
			placed,
			[{ op: 'setConfig', id: 'web', config: { sandbox: false, interact: true } }],
			counter()
		);
		expect(res.applied).toBe(0);
		expect(res.monitor.root.children[0]).toBe(placed.root.children[0]);
	});
});

describe('sanitizeAssistantConfig', () => {
	it('takes the rows of a Readings widget, or says which one is wrong', () => {
		const rows = (value: unknown) => sanitizeAssistantConfig('readings', { rows: value });
		expect(rows([{ show: 'bar', sensor: 'cpu.total' }])).toEqual({
			config: { rows: [{ id: 'row1', show: 'bar', sensor: 'cpu.total' }] },
			errors: []
		});
		const bad = rows([{ show: 'cores' }, { show: 'dial', sensor: 'x' }, { show: 'number' }]);
		expect(bad.config).toEqual({});
		expect(bad.errors).toEqual([
			expect.stringMatching(/reading 2 needs "show".*reading 3 needs a "sensor"/)
		]);
	});

	it('takes the items of a launcher, or says what they need', () => {
		const items = (value: unknown) => sanitizeAssistantConfig('launcher', { items: value });
		expect(items([{ name: 'Files', target: 'explorer' }])).toEqual({
			config: { items: [{ id: 'item', name: 'Files', target: 'explorer' }] },
			errors: []
		});
		expect(items(['explorer'])).toEqual({
			config: {},
			errors: [expect.stringContaining('"target"')]
		});
	});

	it('takes a place with its position only', () => {
		registerMeta({
			type: 'placed',
			label: 'Placed',
			binds: 'none',
			defaultSize: { w: 1, h: 1 },
			defaultConfig: {},
			configFields: [{ key: 'place', label: 'place', kind: 'place' }]
		});
		const place = (value: string) => sanitizeAssistantConfig('placed', { place: value });
		for (const good of ['', '51.51,-0.13 London'])
			expect(place(good)).toEqual({ config: { place: good }, errors: [] });
		expect(place('London').errors).toEqual([expect.stringContaining('51.51,-0.13 London')]);
	});

	it('takes an icon as SVG code or an image, and nothing else', () => {
		const icon = (iconOn: unknown) => sanitizeAssistantConfig('keepawake', { iconOn });
		for (const good of ['<svg/>', 'data:image/png;base64,AA', ''])
			expect(icon(good)).toEqual({ config: { iconOn: good }, errors: [] });
		for (const bad of [3, 'https://example.com/a.png']) {
			expect(icon(bad).config).toEqual({});
			expect(icon(bad).errors).toEqual([expect.stringContaining('SVG code')]);
		}
	});

	it('drops non-object config and reports an unknown widget type', () => {
		expect(sanitizeAssistantConfig('gauge', null)).toEqual({ config: {}, errors: [] });
		expect(sanitizeAssistantConfig('gauge', [1])).toEqual({ config: {}, errors: [] });
		expect(sanitizeAssistantConfig('gauge', 'x')).toEqual({ config: {}, errors: [] });
		expect(sanitizeAssistantConfig('no-such-type', { a: 1 }).errors).toEqual([
			'unknown widget type "no-such-type"'
		]);
	});

	it('checks each declared field kind (number / toggle / text-ish / macro)', () => {
		// gauge: label (text), min/max (number); iframe: scroll (toggle); button: actions (macro)
		expect(sanitizeAssistantConfig('gauge', { label: 5 }).errors[0]).toMatch(
			/"label" must be a text/
		);
		expect(sanitizeAssistantConfig('gauge', { min: Number.NaN }).errors[0]).toMatch(
			/must be a number/
		);
		expect(sanitizeAssistantConfig('iframe', { scroll: 'yes' }).errors[0]).toMatch(
			/must be a toggle/
		);
		expect(sanitizeAssistantConfig('button', { actions: 'go' }).errors[0]).toMatch(
			/must be a macro/
		);
		registerMeta({
			type: 'bounded-test',
			configFields: [
				{ key: 'size', label: 'size', kind: 'number', min: 1, max: 9 },
				{ key: 'mode', label: 'mode', kind: 'select', options: ['arc', 'bar'] },
				{ key: 'output', label: 'output', kind: 'select', options: [], catalog: 'audioOutputs' }
			]
		});
		expect(
			sanitizeAssistantConfig('bounded-test', { size: 12, mode: 'zig', output: 'Speakers' })
		).toEqual({
			config: { output: 'Speakers' },
			errors: [
				'"bounded-test": config "size" must be a number from 1 to 9',
				'"bounded-test": config "mode" must be one of "arc", "bar"'
			]
		});
		const ok = sanitizeAssistantConfig('button', {
			label: 'Lights',
			actions: [{ domain: 'light', service: 'toggle' }, 'junk']
		});
		expect(ok.errors).toEqual([]);
		expect(ok.config).toEqual({
			label: 'Lights',
			actions: [{ domain: 'light', service: 'toggle' }]
		});
	});

	it('accepts primitive keys that exist only in defaultConfig (same primitive type), rejects others', () => {
		// A synthetic meta with a defaultConfig but no configFields: only same-typed primitives pass.
		registerMeta({
			type: 'defaults-only-test',
			label: 'D',
			defaultConfig: { n: 1, s: 'a', b: true, o: { nested: 1 }, z: null }
		});
		const r = sanitizeAssistantConfig('defaults-only-test', {
			n: 2,
			s: 'b',
			b: false,
			o: { nested: 2 },
			z: 'x',
			n2: 3
		});
		expect(r.config).toEqual({ n: 2, s: 'b', b: false });
		expect(r.errors).toEqual([
			'"defaults-only-test": config "o" must be a object',
			'"defaults-only-test": config "z" must be a object',
			'"defaults-only-test": dropped unknown config key "n2". Did you mean "n" or "s" or "b"? Keys: n, s, b, o, z'
		]);
		expect(sanitizeAssistantConfig('defaults-only-test', { n: 'nope' }).errors[0]).toMatch(
			/"n" must be a number/
		);
		// a meta with neither configFields nor defaultConfig drops everything
		registerMeta({ type: 'bare-meta-test', label: 'B' });
		expect(sanitizeAssistantConfig('bare-meta-test', { a: 1 }).config).toEqual({});
	});
});

describe('applyAssistantOps — misc', () => {
	it('falls back to the root for an unknown parent container (with an error note)', () => {
		const res = applyAssistantOps(
			monitor(),
			[{ op: 'addWidget', widgetType: 'clock', parent: 'no-such-container' }],
			counter()
		);
		expect(res.applied).toBe(1);
		expect(res.errors.join(' ')).toMatch(/unknown container "no-such-container"/);
		// landed on root anyway
		expect(describeLayout(res.monitor)[0].container).toBe(res.monitor.root.id);
	});

	it('rejects a parent id that resolves to a widget leaf (not a container) → root', () => {
		let res = applyAssistantOps(monitor(), [{ op: 'addWidget', widgetType: 'clock' }], counter());
		const leafId = res.addedIds[0];
		res = applyAssistantOps(
			res.monitor,
			[{ op: 'addWidget', widgetType: 'gauge', parent: leafId }],
			counter()
		);
		expect(res.errors.join(' ')).toMatch(/unknown container/);
		expect(describeLayout(res.monitor).find((i) => i.type === 'gauge')?.container).toBe(
			res.monitor.root.id
		);
	});

	it('creates a grid container with its grid defaults', () => {
		const res = applyAssistantOps(monitor(), [{ op: 'addContainer', kind: 'grid' }], counter());
		expect(res.applied).toBe(1);
		const node = res.monitor.root.children[0];
		expect(isContainer(node) && node.kind).toBe('grid');
		expect(isContainer(node) && node.cols).toBe(2);
		expect(isContainer(node) && node.rows).toBe(2);
	});

	it('reports removeWidget on a missing id without aborting', () => {
		const res = applyAssistantOps(monitor(), [{ op: 'removeWidget', id: 'ghost' }], counter());
		expect(res.applied).toBe(0);
		expect(res.errors.join(' ')).toMatch(/cannot remove "ghost" — not found/);
	});

	it('reports setConfig on a non-widget (a container) without aborting', () => {
		let res = applyAssistantOps(monitor(), [{ op: 'addContainer', kind: 'row' }], counter());
		const containerId = res.addedIds[0];
		res = applyAssistantOps(
			res.monitor,
			[{ op: 'setConfig', id: containerId, config: { x: 1 } }],
			counter()
		);
		expect(res.applied).toBe(0);
		expect(res.errors.join(' ')).toMatch(/cannot configure ".*" — not a widget/);
	});

	it('reports setSensor on a non-widget (a container) — leafBinds returns null', () => {
		let res = applyAssistantOps(monitor(), [{ op: 'addContainer', kind: 'row' }], counter());
		const containerId = res.addedIds[0];
		res = applyAssistantOps(
			res.monitor,
			[{ op: 'setSensor', id: containerId, sensor: 'cpu.total' }],
			counter()
		);
		expect(res.applied).toBe(0);
		expect(res.errors.join(' ')).toMatch(/cannot set sensor on ".*" — not a widget/);
	});
});

describe('applyAssistantOps — floating widgets', () => {
	const withFloating = (): MonitorLayout => ({
		root: container('root', 'col', [leaf(createWidget('clock', 'flow'))]),
		floating: [leaf(createWidget('gauge', 'float')), leaf(createWidget('clock', 'float-clock'))]
	});

	it('reconfigures, rebinds, and removes the floating widgets describeLayout lists', () => {
		const original = withFloating();
		let res = applyAssistantOps(
			original,
			[
				{ op: 'setConfig', id: 'float', config: { max: 200 } },
				{ op: 'setSensor', id: 'float', sensor: 'gpu.util' },
				{ op: 'setSensor', id: 'float-clock', sensor: 'gpu.util' }
			],
			counter()
		);
		expect(res.applied).toBe(2);
		expect(res.errors.join(' ')).toMatch(/"float-clock" is self-sourcing/);
		expect(res.monitor.floating[0].unit).toMatchObject({
			config: { max: 200 },
			sensor: 'gpu.util'
		});
		expect(original.floating[0].unit).not.toHaveProperty('sensor', 'gpu.util');
		res = applyAssistantOps(res.monitor, [{ op: 'removeWidget', id: 'float' }], counter());
		expect(res.applied).toBe(1);
		expect(res.monitor.floating.map((n) => n.id)).toEqual(['float-clock']);
		expect(res.monitor.root.children).toHaveLength(1);
	});

	it('clear removes floating widgets too', () => {
		const res = applyAssistantOps(withFloating(), [{ op: 'clear' }], counter());
		expect(describeLayout(res.monitor)).toEqual([]);
	});
});

describe('agent-added capability units', () => {
	it.each([
		['iframe', {}],
		['iframe', { url: 'https://example.com' }],
		['command', {}],
		['image', { src: 'https://tracker.example/p.png' }],
		['image', { src: '//tracker.example/p.png' }],
		['servicehealth', { url: 'http://192.168.1.2:8123/health' }]
	])('refuses to add a %s unit with %j', (widgetType, config) => {
		const res = applyAssistantOps(monitor(), [{ op: 'addWidget', widgetType, config }], counter());
		expect(res.applied).toBe(0);
		expect(res.addedIds).toEqual([]);
		expect(res.monitor.root.children).toEqual([]);
		expect(res.errors.join(' ')).toMatch(/refused/);
	});

	it('still adds local images and unconfigured service checks', () => {
		const res = applyAssistantOps(
			monitor(),
			[
				{ op: 'addWidget', widgetType: 'image', config: { src: 'sunset.png' } },
				{ op: 'addWidget', widgetType: 'image', config: { src: 'data:image/png;base64,AA' } },
				{ op: 'addWidget', widgetType: 'servicehealth' }
			],
			counter()
		);
		expect(res.errors).toEqual([]);
		expect(res.applied).toBe(3);
	});

	it('refuses a setConfig that points an existing unit outside the app, keeping its config', () => {
		const original: MonitorLayout = {
			root: container('root', 'col', [leaf(createWidget('image', 'pic'))]),
			floating: [leaf(createWidget('servicehealth', 'svc'))]
		};
		const res = applyAssistantOps(
			original,
			[
				{ op: 'setConfig', id: 'pic', config: { src: 'https:evil.example/x.png' } },
				{ op: 'setConfig', id: 'svc', config: { url: 'https://example.com' } },
				{ op: 'setConfig', id: 'pic', config: { src: 'local.png', alt: 'ok' } }
			],
			counter()
		);
		expect(res.applied).toBe(1);
		expect(res.errors).toHaveLength(2);
		expect(res.errors.join(' ')).toMatch(/remote-image/);
		expect(res.errors.join(' ')).toMatch(/service-check/);
		expect(res.monitor.root.children[0]).toMatchObject({
			unit: { config: { src: 'local.png', alt: 'ok' } }
		});
		expect(res.monitor.floating[0]).toMatchObject({ unit: { config: { url: '' } } });
	});

	it('lets the agent change harmless keys on a user-placed capability unit, not add new threats', () => {
		const placed: MonitorLayout = {
			root: container('root', 'col', [
				leaf({ ...createWidget('iframe', 'web'), config: { url: 'https://a.example' } }),
				leaf({ ...createWidget('image', 'pic'), config: { src: 'https://cdn.example/p.png' } })
			]),
			floating: []
		};
		const res = applyAssistantOps(
			placed,
			[
				{ op: 'setConfig', id: 'web', config: { scroll: true } },
				{ op: 'setConfig', id: 'pic', config: { alt: 'sunset' } },
				// A different page, or a capability the user never enabled, is still refused.
				{ op: 'setConfig', id: 'web', config: { url: 'https://b.example' } },
				{ op: 'setConfig', id: 'web', config: { interact: true } }
			],
			counter()
		);
		expect(res.applied).toBe(2);
		expect(res.errors).toHaveLength(2);
		expect(res.errors.join(' ')).toMatch(/iframe \(https:\/\/b\.example/);
		expect(res.errors.join(' ')).toMatch(/iframe-interactive/);
		expect(res.monitor.root.children[0]).toMatchObject({
			unit: { config: { url: 'https://a.example', scroll: true } }
		});
		expect(res.monitor.root.children[1]).toMatchObject({
			unit: { config: { src: 'https://cdn.example/p.png', alt: 'sunset' } }
		});
	});

	it('accepts an edit that makes a user-placed iframe safer', () => {
		const placed: MonitorLayout = {
			root: container('root', 'col', [
				leaf({
					...createWidget('iframe', 'web'),
					config: { url: 'https://a.example', interact: true }
				})
			]),
			floating: []
		};
		const res = applyAssistantOps(
			placed,
			[{ op: 'setConfig', id: 'web', config: { interact: false } }],
			counter()
		);
		expect(res.errors).toEqual([]);
		expect(res.applied).toBe(1);
	});

	it('refuses an edit past the truncated part of a long user-placed URL', () => {
		const long = `https://a.example/${'x'.repeat(100)}`;
		const placed: MonitorLayout = {
			root: container('root', 'col', [
				leaf({ ...createWidget('iframe', 'web'), config: { url: long } })
			]),
			floating: []
		};
		const res = applyAssistantOps(
			placed,
			[{ op: 'setConfig', id: 'web', config: { url: `${long}?steal=1` } }],
			counter()
		);
		expect(res.applied).toBe(0);
		expect(res.errors).toHaveLength(1);
	});
});
