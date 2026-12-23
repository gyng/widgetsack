// A theme's own GPU effect: a small GLSL program drawn behind the widgets. It travels inside the theme's
// CSS as one comment block, so saving, sharing and deleting a theme covers it. An effect may come from an
// agent or from someone else's sack: it can only draw, and the checks here keep it from looping without
// end. What it costs is measured while it runs (effectGuard.ts). Pure; the WebGL is in widgets/shader/.
import { MAX_BOXES } from './effectScene';
import { guessSensorFormat } from './format';
import type { SensorState } from './telemetry';
import { themeSettings } from './themeSettings';
import { parseTokens } from './tokens';
import { shaderOf } from './traceScene';

export type Effect = {
	/** The author's GLSL, without the uniforms and helpers that are put before it. */
	source: string;
	/** Draw only when something changes. */
	still: boolean;
	/** Neighbouring widgets count as one box. */
	merged: boolean;
	/** Sensor ids that reach the program as `s_…`, 0..1. */
	sensors: string[];
	/** The theme's own `--fx-…` settings that are numbers, by uniform name. */
	values: Record<string, number>;
	/** Changes when the program has to be compiled again. */
	hash: string;
};
export type EffectError = { line: number; message: string };

export const MAX_SOURCE = 16_384;
export const MAX_SENSORS = 8;
const MAX_VALUES = 16;
/** Rounds of one loop, and of loops inside each other. */
const MAX_ROUNDS = 128;
const MAX_NESTED = 1024;

// --- in the stylesheet -----------------------------------------------------------------------------

// The source can't hold a `*/`, so the comment always ends where the block does.
const BLOCK = /\n?\/\*[ \t]*@effect[ \t]*\r?\n((?:(?!\*\/)[\s\S])*?)\r?\n?[ \t]*@end[ \t]*\*\/\n?/g;
const OPTIONS = /\n?:root \{ --np-shader: custom;[^{}]*\}/;
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const list = (value: string | undefined) =>
	(value ?? '')
		.split(',')
		.map((item) => item.trim())
		.filter(Boolean);

/** `cpu.core.0` → `s_cpu_core_0`. GLSL reserves names with two underscores in a row. */
const uniform = (prefix: string, id: string) => `${prefix}_${id}`.replace(/[^A-Za-z0-9]+/g, '_');
export const sensorUniform = (id: string): string => uniform('s', id);

/** An effect's code apart from the stylesheet it lives in, so each can be edited on its own. */
export function splitEffect(css: string): { css: string; source: string | null } {
	const source = [...css.matchAll(BLOCK)].at(-1)?.[1] ?? null;
	return { css: css.replace(BLOCK, ''), source };
}
/** The reverse. A block pasted into the stylesheet wins; a comment end in the source can't end the block. */
export function joinEffect(css: string, source: string | null): string {
	if (source === null || splitEffect(css).source !== null) return css;
	return `${css}\n/* @effect\n${source.replaceAll('*/', '* /')}\n@end */\n`;
}

/** The effect a theme draws, or null. The last block and the last value of each option count, as in CSS. */
export function readEffect(css: string): Effect | null {
	const tokens = parseTokens(withoutComments(css));
	const { source } = splitEffect(css);
	if (shaderOf(css) !== 'custom' || !source?.trim()) return null;
	const sensors = [...new Set(list(tokens['--np-effect-sensors']))]
		.filter((id) => id !== 'none')
		.slice(0, MAX_SENSORS);
	const values: Record<string, number> = {};
	for (const { key, value } of themeSettings(css)) {
		const number = parseFloat(tokens[key] ?? value);
		if (/^--fx-[a-z]/i.test(key) && Number.isFinite(number))
			values[uniform('fx', key.slice(5))] = number;
	}
	const kept = Object.fromEntries(Object.entries(values).slice(0, MAX_VALUES));
	return {
		source,
		still: tokens['--np-effect'] === 'still',
		merged: tokens['--np-effect-areas'] === 'merged',
		sensors,
		values: kept,
		hash: hash([source, ...sensors, ...Object.keys(kept)].join('\n'))
	};
}

/** The stylesheet with this effect in place of the one it has; null only takes that one out. */
export function writeEffect(
	css: string,
	effect: { source: string; still?: boolean; merged?: boolean; sensors?: string[] } | null
): string {
	const rest = splitEffect(css).css.replace(OPTIONS, '').trimEnd();
	if (!effect) return rest;
	const options = [
		'--np-shader: custom;',
		`--np-effect: ${effect.still ? 'still' : 'moving'};`,
		`--np-effect-areas: ${effect.merged ? 'merged' : 'each'};`,
		`--np-effect-sensors: ${effect.sensors?.join(', ') || 'none'};`
	];
	return joinEffect(`${rest}\n:root { ${options.join(' ')} }`, effect.source.trim());
}

/** Whether a theme keeps drawing when nothing changes, and so uses power all the time. */
export const alwaysMoves = (css: string): boolean =>
	shaderOf(css) === 'overdrive' || readEffect(css)?.still === false;

/** cyrb53: short, stable, and enough to tell one program from another. */
function hash(text: string): string {
	let [a, b] = [0xdeadbeef, 0x41c6ce57];
	for (let i = 0; i < text.length; i++) {
		const c = text.charCodeAt(i);
		a = Math.imul(a ^ c, 2654435761);
		b = Math.imul(b ^ c, 1597334677);
	}
	a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
	b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
	return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

// --- what is refused before compiling --------------------------------------------------------------

const LOOK = /\bvec3\s+look\s*\(/;
const OVERLAY = /\bvec4\s+overlay\s*\(/;
const LOOP =
	/for\s*\(\s*int\s+(\w+)\s*=\s*(-?\d+)\s*;\s*(\w+)\s*(<=?|>=?)\s*(-?\d+)\s*;\s*(?:(\w+)\s*(\+\+|--)|(\+\+|--)\s*(\w+)|(\w+)\s*([+-])=\s*(\d+))\s*\)\s*(?=\{|for\b)/y;

/** Everything wrong with a source that the compiler would accept or not explain. Lines are the author's. */
export function effectProblems(source: string): EffectError[] {
	const found: EffectError[] = [];
	if (source.length > MAX_SOURCE)
		return [{ line: 1, message: `the source is longer than ${MAX_SOURCE} characters` }];
	const lineOf = (at: number) => source.slice(0, at).split('\n').length;
	const say = (at: number, message: string) => found.push({ line: lineOf(at), message });

	const block = source.search(/\/\*|\*\//);
	if (block >= 0) say(block, 'use // comments; /* and */ would end the block in the theme');
	// Same length as the source, so positions stay the author's.
	const code = source.replace(/\/\/[^\n]*/g, (comment) => ' '.repeat(comment.length));
	for (const [pattern, message] of [
		[/#/g, 'no preprocessor lines; use const instead of #define'],
		[/\\/g, 'no \\ in code'],
		[/\b(?:while|do)\b/g, 'no while loops; use for (int i = 0; i < 8; i++) { … }'],
		[
			/\b(?:in)?out\s+(?:(?:low|medium|high)p\s+)?int\b/g,
			'an int parameter can’t be out or inout, because it could change a loop counter'
		]
	] as const)
		for (const match of code.matchAll(pattern)) say(match.index, message);
	if (LOOK.test(code) === OVERLAY.test(code))
		say(0, 'define one of: vec3 look(vec2 uv, vec2 p, vec3 bg) or vec4 overlay(vec2 uv, vec2 p)');
	loops(code, say);
	return found.sort((a, b) => a.line - b.line);
}

function loops(code: string, say: (at: number, message: string) => void) {
	const open: { end: number; rounds: number }[] = [];
	/** Where the body that starts at `at` ends: a block, or another loop with one. */
	const bodyEnd = (at: number): number => {
		if (code[at] !== '{') {
			LOOP.lastIndex = at;
			return LOOP.test(code) ? bodyEnd(LOOP.lastIndex) : code.length;
		}
		for (let i = at, depth = 0; i < code.length; i++) {
			if (code[i] === '{') depth++;
			else if (code[i] === '}' && --depth === 0) return i;
		}
		return code.length;
	};
	for (const { index } of code.matchAll(/\bfor\b/g)) {
		LOOP.lastIndex = index;
		const match = LOOP.exec(code);
		const [, name, from, tested, compare, to, a, sign1, sign2, b, c, sign3, by = '1'] = match ?? [];
		const step = Number(by) * ((sign1 ?? sign2 ?? sign3)?.startsWith('-') ? -1 : 1);
		const upward = compare?.startsWith('<');
		if (!match || tested !== name || (a ?? b ?? c) !== name || step === 0 || step > 0 !== upward) {
			say(index, 'write loops as for (int i = 0; i < 8; i++) { … } with plain numbers and braces');
			continue;
		}
		const start = LOOP.lastIndex;
		const end = bodyEnd(start);
		const span = (Number(to) - Number(from)) / step + (compare.endsWith('=') ? 1 : 0);
		const rounds = Math.max(1, Math.ceil(span));
		while (open.length && open.at(-1)!.end < index) open.pop();
		open.push({ end, rounds });
		if (rounds > MAX_ROUNDS) say(index, `${rounds} rounds; a loop may run ${MAX_ROUNDS} times`);
		else if (open.reduce((n, loop) => n * loop.rounds, 1) > MAX_NESTED)
			say(index, `loops inside each other may run ${MAX_NESTED} times in all`);
		const changed = new RegExp(
			`(?<![.\\w])${name}\\s*(?:=(?!=)|\\+\\+|--|<<=|>>=|[-+*/%&|^]=)|(?:\\+\\+|--)\\s*${name}\\b`
		).exec(code.slice(start, end).replace(NESTED_HEADER, blank));
		if (changed) say(start + changed.index, `the loop counter ${name} is changed inside its loop`);
	}
}
/** Loop headers in a body, which may use their own counter as they like. */
const NESTED_HEADER = /\bfor\s*\([^)]*\)/g;
const blank = (text: string) => ' '.repeat(text.length);

// --- the whole program -----------------------------------------------------------------------------

/** Declared before the author's source. The guide (effectDocs.ts) explains each name; a test compares. */
export const EFFECT_UNIFORMS = `uniform vec2 size;
uniform float unit;
uniform float time;
uniform float hour;
uniform float light;
uniform float hasWallpaper;
uniform vec2 pointer;
uniform vec4 widgets[${MAX_BOXES}];
uniform float widgetRoom[${MAX_BOXES}];
uniform int widgetCount;
uniform float corner;`;
export const EFFECT_HELPERS = `float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y); }
float fbm(vec2 p) { float a = 0.5, sum = 0.0; for (int i = 0; i < 5; i++) { sum += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return sum; }
vec3 wallpaper(vec2 uv) { return textureLod(wallpaperMap, uv, 0.0).rgb; }
vec3 wallpaper(vec2 uv, float radius) { return textureLod(wallpaperMap, uv, log2(max(radius * float(textureSize(wallpaperMap, 0).y) / size.y, 1.0))).rgb; }
vec3 blur(vec2 uv, float radius) { vec3 sum = vec3(0); for (int i = 0; i < 10; i++) { float a = float(i) * 2.4; sum += wallpaper(uv + vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / 10.0) * radius / size, radius * 0.4); } return sum / 10.0; }
float roundedBox(vec2 px, vec4 box, float radius) { float r = min(radius, min(box.z, box.w)); vec2 q = abs(px - box.xy) - box.zw + r; return length(max(q, 0.0)) - r + min(max(q.x, q.y), 0.0); }
float cover = 0.0;
float widgetDistance(vec2 px) { float d = 1e5; for (int i = 0; i < widgetCount; i++) d = min(d, roundedBox(px, widgets[i], corner)); return d; }`;

const DISPLAY =
	'vec3 toDisplay(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }';
// `look` goes out as the least opaque layer that turns the picture into the wanted color, so what is
// really on the screen (desktop icons, the picture at full sharpness) shows through. Where the effect
// blurs or moves the picture that would leave a ghost of it, so there it sets `cover`. With no picture the
// map is a plain mid grey, and the same layer darkens and lightens whatever is there. `solid` 1 = draw
// the picture too, where the page does not show it.
const MAIN_LOOK = `
	vec3 bg = wallpaper(uv), from = toDisplay(bg), to = toDisplay(look(uv, p, bg));
	vec3 need = max((from - to) / max(from, 0.001), (to - from) / max(1.0 - from, 0.001));
	float a = mix(clamp(max(cover * hasWallpaper, max(need.r, max(need.g, need.b))), 0.0, 1.0), 1.0, solid);
	vec3 c = to - from * (1.0 - a) + grain * step(0.002, a);`;
const MAIN_OVERLAY = `
	vec4 v = clamp(overlay(uv, p), 0.0, 1.0);
	float a = mix(v.a, 1.0, solid);
	vec3 c = min(v.rgb, v.a) + toDisplay(wallpaper(uv)) * (1.0 - v.a) * solid + grain * step(0.002, a);`;
/** Lines of the part after the author's source are numbered from here. */
const AFTER = 100_000;

export function effectProgram({ source, sensors, values }: Effect): string {
	const own = [...new Set([...sensors.map(sensorUniform), ...Object.keys(values)])];
	return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D wallpaperMap;
uniform float solid;
out vec4 result;
${EFFECT_UNIFORMS}
${own.map((name) => `uniform float ${name};`).join('\n')}
${EFFECT_HELPERS}
#line 1
${source}
#line ${AFTER}
${DISPLAY}
void main() {
	vec2 uv = gl_FragCoord.xy / size, p = gl_FragCoord.xy / size.y;
	float grain = (hash(gl_FragCoord.xy) - 0.5) / 255.0;${LOOK.test(source) ? MAIN_LOOK : MAIN_OVERLAY}
	result = vec4(clamp(c, 0.0, a), a);
}`;
}

/** The compiler's log as lines of the author's source. */
export function effectErrors(log: string, source: string): EffectError[] {
	const last = source.split('\n').length;
	const errors = [...log.matchAll(/ERROR:\s*\d+:(\d+):\s*([^\n\0]*)/g)].map(([, line, text]) =>
		Number(line) >= AFTER
			? {
					line: last,
					message: `${text.trim()} (after the last line: is every { closed, and are look or overlay declared as documented?)`
				}
			: { line: Number(line), message: text.trim() }
	);
	return errors.length ? errors.slice(0, 10) : [{ line: 1, message: log.trim() || 'no details' }];
}

export const effectErrorText = (errors: EffectError[]): string =>
	errors.map(({ line, message }) => `line ${line}: ${message}`).join('\n');

/** A reading as 0..1: percentages as they are, anything else as a share of its highest recent value. */
export function sensorShare(id: string, { value, history }: SensorState): number | null {
	if (value?.kind !== 'scalar') return null;
	const top = guessSensorFormat(id) === 'percent' ? 100 : Math.max(value.value, ...history);
	return top > 0 ? Math.min(1, Math.max(0, value.value / top)) : 0;
}

/** Names the program already has, for the editor. */
export const EFFECT_NAMES: string[] = [
	...new Set([
		...[...EFFECT_UNIFORMS.matchAll(/(\w+)(?:\[\d+\])?;/g)].map((m) => m[1]),
		...[...EFFECT_HELPERS.matchAll(/^\w+ (\w+)(?=\(| =)/gm)].map((m) => m[1])
	])
];

/** How an effect did when it was tried out: it does not compile, may not run here, or what it costs. */
export type EffectTrial =
	| { errors: EffectError[] }
	| { refused: string }
	| {
			msPerFrame: number;
			/** How much of the picture changes in a second, in percent. */
			changePerSecond: number;
			drawn: boolean;
	  };
