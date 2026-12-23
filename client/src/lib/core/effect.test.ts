import { describe, expect, it } from 'vitest';
import {
	alwaysMoves,
	EFFECT_NAMES,
	effectErrors,
	effectErrorText,
	effectProblems,
	effectProgram,
	joinEffect,
	MAX_SENSORS,
	MAX_SOURCE,
	readEffect,
	sensorShare,
	sensorUniform,
	splitEffect,
	writeEffect
} from './effect';
import { EFFECT_EXAMPLE, EFFECT_STARTER, effectGuideMarkdown } from './effectDocs';
import { FROSTED_GLASS, LIQUID_GLASS, STATIC_GLASS } from './glassEffects';
import { cssProblem } from './studioOps';

const look = (body: string) => `vec3 look(vec2 uv, vec2 p, vec3 bg) {\n${body}\nreturn bg;\n}`;
const messages = (source: string) => effectProblems(source).map((e) => `${e.line} ${e.message}`);

describe('in a stylesheet', () => {
	const base = ':root { --np-accent: red; }\na { color: blue; }';
	const effect = { source: EFFECT_EXAMPLE, still: true, sensors: ['cpu.total', 'mem.used'] };

	it('survives a round trip, and is legal CSS', () => {
		const css = writeEffect(base, effect);
		expect(readEffect(css)).toMatchObject(effect);
		expect(cssProblem(css)).toBeNull();
		expect(writeEffect(css, null)).toBe(base);
	});
	it('can be edited apart from the rest', () => {
		const css = writeEffect(base, { ...effect, merged: true });
		const parts = splitEffect(css);
		expect(parts.source).toBe(EFFECT_EXAMPLE);
		expect(parts.css).not.toContain('@effect');
		expect(parts.css).toContain('--np-effect-areas: merged');
		expect(joinEffect(parts.css, parts.source)).toBe(css);
		expect(joinEffect('a {}', null)).toBe('a {}');
		expect(joinEffect(css, 'other')).toBe(css); // pasted in with the stylesheet
		expect(splitEffect(joinEffect('a {}', 'x */ y')).source).toBe('x * / y');
	});
	it('is replaced, not added to', () => {
		const next = writeEffect(writeEffect(base, effect), { source: look('') });
		expect(next.match(/@effect/g)).toHaveLength(1);
		expect(readEffect(next)).toMatchObject({ source: look(''), still: false, sensors: [] });
	});
	it('is only there with a complete block and the custom shader', () => {
		const css = writeEffect('', effect);
		expect(readEffect(base)).toBeNull();
		expect(readEffect(css.replace('@end', ''))).toBeNull();
		expect(readEffect(':root { --np-shader: custom; }')).toBeNull();
		expect(readEffect(`${css}:root { --np-shader: scope; }`)).toBeNull();
	});
	it('hands on settings that are numbers, with later values winning', () => {
		const css = writeEffect(
			`/*
@setting --fx-depth "Depth" Low=0.3 | High=1
@setting --fx-warm "Warm" No=0 | Yes=1
@setting --fx-tint "Tint" Red=red | Blue=blue
@setting --np-gap "Gap" Small=2px | Large=8px
*/
:root { --fx-depth: 0.3; --fx-tint: red; }`,
			effect
		);
		const read = readEffect(css)!;
		expect(read.values).toEqual({ fx_depth: 0.3, fx_warm: 0 });
		const deeper = readEffect(`${css}\n:root { --fx-depth: 1; }`)!;
		expect(deeper.values.fx_depth).toBe(1);
		expect(deeper.hash).toBe(read.hash); // same program, other numbers
		expect(readEffect(writeEffect('', { source: look('') }))!.hash).not.toBe(read.hash);
	});
	it('says which themes never rest', () => {
		expect(alwaysMoves(writeEffect('', effect))).toBe(false);
		expect(alwaysMoves(writeEffect('', { ...effect, still: false }))).toBe(true);
		expect(alwaysMoves(':root { --np-shader: overdrive; }')).toBe(true);
		expect(alwaysMoves(':root { --np-shader: scope; }')).toBe(false);
	});
	it('takes a limited number of sensors', () => {
		const sensors = Array.from({ length: 12 }, (_, i) => `cpu.core.${i}`);
		expect(readEffect(writeEffect('', { ...effect, sensors }))!.sensors).toHaveLength(MAX_SENSORS);
		expect(
			readEffect(`${writeEffect('', effect)}`.replace(/ --np-effect-sensors:[^;]*;/, ''))!.sensors
		).toEqual([]);
	});
});

describe('what is refused before compiling', () => {
	it('passes the glass themes', () => {
		for (const source of [STATIC_GLASS, FROSTED_GLASS, LIQUID_GLASS])
			expect(messages(source)).toEqual([]);
	});
	it('accepts the example and ordinary loops', () => {
		expect(messages(EFFECT_EXAMPLE)).toEqual([]);
		expect(messages(EFFECT_STARTER)).toEqual([]);
		expect(
			messages(
				look(`for (int y = -1; y <= 1; y++) for (int x = 3; x > 0; x -= 2) { float x2 = float(x); }
for (int i = 0; i < 8; ++i) { for (int j = 0; j < 8; j++) { bg.x += float(i == j); } }
for (int i = 0; i < 0; i++) { }`)
			)
		).toEqual([]);
	});
	it('names the line of each problem', () => {
		expect(messages('/* x */\nvec3 look(')[0]).toMatch(/^1 use \/\/ comments/);
		expect(messages(look('#define A 1'))).toEqual([expect.stringMatching(/^2 no preprocessor/)]);
		expect(messages(look('// ok # \\ while\n\\'))).toEqual([expect.stringMatching(/^3 no \\/)]);
		const two = messages(look('for (;;) {}\nwhile (true) {}'));
		expect(two.map((message) => message[0])).toEqual(['2', '3']); // in the order of the source
		expect(messages(look('while (true) {}'))).toEqual([expect.stringMatching(/^2 no while/)]);
		expect(messages(`void f(inout int i) {}\n${look('')}`)[0]).toMatch(/^1 an int parameter/);
		expect(messages('void f() {}')).toEqual([expect.stringMatching(/^1 define one of/)]);
		expect(messages(`${look('')}\nvec4 overlay(vec2 uv, vec2 p) {}`)).toHaveLength(1);
		expect(messages(' '.repeat(MAX_SOURCE + 1))).toEqual([expect.stringContaining('longer')]);
	});
	it.each([
		'for (;;) {}',
		'for (int i = 0; i < N; i++) {}',
		'for (int i = 0; j < 4; i++) {}',
		'for (int i = 0; i < 4; j++) {}',
		'for (int i = 0; i < 4; i--) {}',
		'for (int i = 4; i > 0; i++) {}',
		'for (int i = 0; i < 4; i += 0) {}',
		'for (float i = 0.0; i < 4.0; i++) {}',
		'for (int i = 0; i < 4; i++) x += 1.0;'
	])('wants a loop it can count: %s', (loop) => {
		expect(messages(look(loop))).toEqual([expect.stringMatching(/^2 write loops as/)]);
	});
	it('caps loops, alone and inside each other', () => {
		expect(messages(look('for (int i = 0; i < 999; i++) {}'))[0]).toContain('999 rounds');
		const nested = (by: string) => `for (int i = 0; i < 64; i++) ${by}`;
		expect(messages(look(nested('for (int j = 0; j < 64; j++) {}')))[0]).toContain('inside each');
		expect(messages(look(`${nested('{}')}\n${nested('{}')}`))).toEqual([]);
	});
	it('keeps the counter out of reach', () => {
		for (const change of ['i--', '--i', 'i = 0', 'i -= 1'])
			expect(messages(look(`for (int i = 0; i < 4; i++) {\n${change};\n}`))).toEqual([
				expect.stringMatching(/^3 the loop counter i/)
			]);
		expect(messages(look('for (int i = 0; i < 4; i++) { v.i = 1.0;'))).toEqual([]); // compiler's turn
		const unclosed = 'vec3 look(vec2 uv, vec2 p, vec3 bg) {\nfor (int i = 0; i < 4; i++) {\ni--;';
		expect(messages(unclosed)).toEqual([expect.stringMatching(/^3 the loop counter i/)]);
		expect(
			messages(look('for (int i = 0; i < 4; i++) for (int j = 0; j < 2; j++) 1;'))
		).toHaveLength(1);
	});
});

describe('the program', () => {
	const program = (source: string, css = '') =>
		effectProgram(readEffect(writeEffect(css, { source, sensors: ['cpu.total', 'cpu/total'] }))!);

	it('declares each sensor once, and numbers lines from the author’s first', () => {
		const text = program(EFFECT_EXAMPLE);
		expect(text.match(/uniform float s_cpu_total;/g)).toHaveLength(1);
		expect(text).toContain(`#line 1\n${EFFECT_EXAMPLE}`);
		expect(text).toContain('look(uv, p, bg)');
		expect(program('vec4 overlay(vec2 uv, vec2 p) { return vec4(0); }')).toContain(
			'overlay(uv, p)'
		);
		expect(sensorUniform('disk.C:._used')).toBe('s_disk_C_used');
	});
	it('reports compiler errors by line, also those after the end', () => {
		const log =
			"ERROR: 0:3: 'foo' : undeclared identifier\nERROR: 0:100004: '}' : syntax error\n\0";
		const errors = effectErrors(log, 'a\nb\nc\nd');
		expect(errors[1].line).toBe(4);
		expect(effectErrorText(errors)).toContain("line 3: 'foo' : undeclared identifier\nline 4: '}'");
		expect(effectErrors('', 'a')).toEqual([{ line: 1, message: 'no details' }]);
		expect(effectErrors('lost', 'a')[0].message).toBe('lost');
	});
	it('is documented in full', () => {
		const guide = effectGuideMarkdown();
		expect(EFFECT_NAMES).toHaveLength(19);
		for (const name of EFFECT_NAMES) expect(guide, name).toMatch(new RegExp(`\`\\w+ ${name}\\b`));
	});
});

it('turns readings into 0..1', () => {
	const state = (value: number, history: number[] = []) => ({
		value: { kind: 'scalar' as const, value },
		history
	});
	expect(sensorShare('cpu.total', state(40))).toBe(0.4);
	expect(sensorShare('net.down', state(50, [10, 200]))).toBe(0.25);
	expect(sensorShare('net.down', state(0))).toBe(0);
	expect(sensorShare('cpu.total', { value: null, history: [] })).toBeNull();
});
