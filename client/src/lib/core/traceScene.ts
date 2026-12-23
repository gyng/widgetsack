// What a shader theme draws: the widgets' own shapes as paths of light. Pure geometry and timing; the
// DOM reading and the WebGL live in widgets/shader/.
import { parseTokens } from './tokens';

/** `TraceKind` draws the widgets themselves; `custom` is a theme's own effect behind them (effect.ts). */
export type TraceKind = 'scope' | 'overdrive';
export type ShaderKind = TraceKind | 'custom';
export type Rgb = [number, number, number];
export type Point = [number, number];
/** `line` = a smooth trace, `outline` = straight edges with a dot at each corner, `tint` = the faint
 * inside of a box (two points: its opposite corners). */
export type TracePath = { kind: 'line' | 'outline' | 'tint'; points: Point[]; color: Rgb };

const KINDS: readonly string[] = ['scope', 'overdrive', 'custom'];

/** The shader a stylesheet asks for with `--np-shader`, if it is one this version has. */
export function shaderOf(css: string): ShaderKind | null {
	const wanted = parseTokens(css.replace(/\/\*[\s\S]*?\*\//g, ''))['--np-shader'];
	return KINDS.includes(wanted) ? (wanted as ShaderKind) : null;
}

/** A computed color as 0..1 channels scaled by its alpha, or null when there is nothing to draw. */
export function parseLight(css: string): Rgb | null {
	const wide = css.startsWith('color(');
	const numbers = css.replace(/^[^(]*\((?:[a-z][\w-]* )?/, '').match(/[\d.]+(?:e-?\d+)?/g);
	if (!numbers || numbers.length < 3 || !/^(rgb|color)/.test(css)) return null;
	const [r, g, b, a = 1] = numbers.map(Number);
	if (a === 0) return null;
	const scale = wide ? a : a / 255;
	return [r * scale, g * scale, b * scale];
}

export const rectPoints = (x: number, y: number, w: number, h: number): Point[] => [
	[x, y],
	[x + w, y],
	[x + w, y + h],
	[x, y + h],
	[x, y]
];

export function circlePoints(cx: number, cy: number, r: number, steps = 64): Point[] {
	return Array.from({ length: steps + 1 }, (_, i) => {
		const a = (i / steps) * Math.PI * 2;
		return [cx + Math.sin(a) * r, cy - Math.cos(a) * r];
	});
}

/** The end of a clock hand: `angle` in degrees, clockwise from the top. */
export function handPoints(cx: number, cy: number, length: number, angle: number): Point[] {
	const a = (angle * Math.PI) / 180;
	return [
		[cx, cy],
		[cx + Math.sin(a) * length, cy - Math.cos(a) * length]
	];
}

/** One instance per segment: x0 y0 x1 y1, r g b, kind (0 line, 1 outline, 2 tint). */
export const SEGMENT_FLOATS = 8;
const KIND_ID = { line: 0, outline: 1, tint: 2 } as const;

export function packSegments(paths: TracePath[]): Float32Array<ArrayBuffer> {
	const count = paths.reduce((n, p) => n + Math.max(0, p.points.length - 1), 0);
	const out = new Float32Array(count * SEGMENT_FLOATS);
	let at = 0;
	for (const { kind, points, color } of paths)
		for (let i = 1; i < points.length; i++) {
			out.set([...points[i - 1], ...points[i], ...color, KIND_ID[kind]], at);
			at += SEGMENT_FLOATS;
		}
	return out;
}

/** How much light is left after `dt` seconds, when `persistence` seconds take it down to 2%. */
export const lightLeft = (dt: number, persistence: number): number =>
	persistence <= 0 ? 0 : Math.exp((-3.9 * dt) / persistence);

/** Whether a frame is still worth drawing: the beam moved, or its trail has not gone dark yet. */
export const stillGlowing = (sinceChange: number, persistence: number): boolean =>
	sinceChange <= persistence;

export type Spark = { x: number; y: number; vx: number; vy: number; life: number; color: Rgb };

/** Move sparks on by `dt` seconds, and throw new ones off random points of the traces up to `count`. */
export function stepSparks(
	sparks: Spark[],
	paths: TracePath[],
	count: number,
	dt: number,
	random: () => number
): Spark[] {
	const next = sparks
		.map((s) => ({
			...s,
			x: s.x + s.vx * dt,
			y: s.y + s.vy * dt,
			vx: s.vx * (1 - 0.8 * dt),
			vy: s.vy + 26 * dt,
			life: s.life - dt
		}))
		.filter((s) => s.life > 0);
	const lit = paths.filter((p) => p.kind !== 'tint' && p.points.length > 1);
	if (lit.length === 0) return next;
	// A steady stream rather than a burst: replace at most what one average lifetime needs.
	const births = Math.min(count - next.length, Math.ceil((count * dt) / 1.2));
	for (let i = 0; i < births; i++) {
		const path = lit[Math.floor(random() * lit.length)];
		const [x, y] = path.points[Math.floor(random() * path.points.length)];
		const angle = random() * Math.PI * 2;
		const speed = 6 + random() * 34;
		next.push({
			x,
			y,
			vx: Math.cos(angle) * speed,
			vy: Math.sin(angle) * speed - 18,
			life: 0.4 + random() * 1.6,
			color: path.color
		});
	}
	return next;
}

/** Each spark as the short streak it covered in the last `dt` seconds, fading with its life. */
export const sparkPaths = (sparks: Spark[], dt: number): TracePath[] =>
	sparks.map(({ x, y, vx, vy, life, color }) => {
		const level = Math.min(1, life);
		return {
			kind: 'line',
			points: [
				[x - vx * dt, y - vy * dt],
				[x, y]
			],
			color: color.map((c) => c * level) as Rgb
		};
	});
