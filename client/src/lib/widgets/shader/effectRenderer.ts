// The WebGL2 half of a theme's own effect: one full-screen pass over one picture. It also tries an
// effect out, small first, and measures what a frame takes.
import {
	effectErrors,
	effectErrorText,
	effectProblems,
	effectProgram,
	sensorUniform,
	type Effect,
	type EffectError
} from '../../core/effect';
import { changeBetween, GIVE_UP_MS, trialSizes } from '../../core/effectGuard';
import { MAX_BOXES, type Box } from '../../core/effectScene';
import { FULLSCREEN_VS } from './programs';

export type EffectFrame = {
	time: number;
	hour: number;
	/** Bright picture, dark text. */
	light: boolean;
	/** Draw the picture as well as the effect. */
	solid: boolean;
	/** CSS pixels across the canvas. */
	width: number;
	/** The radius of `corner`, in CSS pixels. */
	corner: number;
	/** Share of the canvas from the bottom left, or null when the pointer is elsewhere. */
	pointer: [number, number] | null;
	/** Shares of the canvas, 0..1, from the top left. */
	widgets: Box[];
	/** How far each can grow, in CSS pixels. */
	room: number[];
	/** 0..1, in the order of the effect's sensors. */
	sensors: number[];
	values: Record<string, number>;
};

export class EffectSourceError extends Error {
	constructor(readonly errors: EffectError[]) {
		super(effectErrorText(errors));
	}
}

export class EffectRenderer {
	private readonly gl: WebGL2RenderingContext;
	private readonly program: WebGLProgram;
	private readonly picture: WebGLTexture;
	private known = false;

	/** Throws an EffectSourceError for the author's mistakes, another error without usable WebGL2. */
	constructor(
		private readonly canvas: HTMLCanvasElement,
		private readonly effect: Effect
	) {
		const problems = effectProblems(effect.source);
		if (problems.length) throw new EffectSourceError(problems);
		const gl = canvas.getContext('webgl2', {
			alpha: true,
			premultipliedAlpha: true,
			antialias: false,
			depth: false,
			powerPreference: 'low-power'
		});
		if (!gl) throw new Error('This computer’s graphics card can’t draw it.');
		this.gl = gl;
		this.program = gl.createProgram()!;
		const fail = (log: string | null) => {
			this.release();
			return new EffectSourceError(effectErrors(log ?? '', effect.source));
		};
		for (const [type, source] of [
			[gl.VERTEX_SHADER, FULLSCREEN_VS],
			[gl.FRAGMENT_SHADER, effectProgram(effect)]
		] as const) {
			const shader = gl.createShader(type)!;
			gl.shaderSource(shader, source);
			gl.compileShader(shader);
			gl.attachShader(this.program, shader);
			if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
				throw fail(gl.getShaderInfoLog(shader));
			gl.deleteShader(shader);
		}
		gl.linkProgram(this.program);
		if (!gl.getProgramParameter(this.program, gl.LINK_STATUS))
			throw fail(gl.getProgramInfoLog(this.program));
		gl.useProgram(this.program);
		gl.bindVertexArray(gl.createVertexArray());
		this.picture = gl.createTexture()!;
		this.setPicture(null);
	}

	/** null = unknown: a plain mid grey stands in for whatever is there. */
	setPicture(picture: HTMLCanvasElement | null): void {
		const { gl } = this;
		this.known = !!picture;
		const [format, bytes] = [gl.SRGB8_ALPHA8, gl.UNSIGNED_BYTE];
		gl.bindTexture(gl.TEXTURE_2D, this.picture);
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
		if (picture) gl.texImage2D(gl.TEXTURE_2D, 0, format, gl.RGBA, bytes, picture);
		else {
			const grey = new Uint8Array([128, 128, 128, 255]);
			gl.texImage2D(gl.TEXTURE_2D, 0, format, 1, 1, 0, gl.RGBA, bytes, grey);
		}
		gl.generateMipmap(gl.TEXTURE_2D);
		for (const [name, value] of [
			[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR],
			[gl.TEXTURE_MAG_FILTER, gl.LINEAR],
			[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
			[gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]
		])
			gl.texParameteri(gl.TEXTURE_2D, name, value);
	}

	draw(frame: EffectFrame, w: number, h: number): void {
		const { gl, canvas } = this;
		if (canvas.width !== w || canvas.height !== h) {
			canvas.width = w;
			canvas.height = h;
		}
		gl.viewport(0, 0, w, h);
		// A uniform the effect does not use has no location, which WebGL ignores.
		const at = (name: string) => gl.getUniformLocation(this.program, name);
		const numbers: Record<string, number> = {
			...frame.values,
			unit: w / frame.width,
			time: frame.time,
			hour: frame.hour,
			light: Number(frame.light),
			hasWallpaper: Number(this.known),
			solid: Number(frame.solid),
			corner: (frame.corner * w) / frame.width
		};
		this.effect.sensors.forEach((id, i) => (numbers[sensorUniform(id)] = frame.sensors[i]));
		for (const [name, value] of Object.entries(numbers)) gl.uniform1f(at(name), value);
		const [x, y] = frame.pointer ?? [-9, -9];
		gl.uniform2f(at('size'), w, h);
		gl.uniform2f(at('pointer'), x * w, y * h);
		const boxes = new Float32Array(MAX_BOXES * 4);
		frame.widgets.forEach((b, i) =>
			boxes.set([(b.x + b.w / 2) * w, (1 - b.y - b.h / 2) * h, (b.w / 2) * w, (b.h / 2) * h], i * 4)
		);
		gl.uniform4fv(at('widgets'), boxes);
		const room = new Float32Array(MAX_BOXES);
		room.set(frame.room.map((px) => (px * w) / frame.width));
		gl.uniform1fv(at('widgetRoom'), room);
		gl.uniform1i(at('widgetCount'), frame.widgets.length);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	}

	private pixels(frame: EffectFrame, w: number, h: number): Uint8Array {
		const { gl } = this;
		const out = new Uint8Array(w * h * 4);
		this.draw(frame, w, h);
		gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
		return out;
	}

	/** Draw and wait until the graphics card is done. Returns the ms it took. */
	time(frame: EffectFrame, w: number, h: number): number {
		const { gl } = this;
		const start = performance.now();
		this.draw(frame, w, h);
		gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
		return performance.now() - start;
	}

	get lost(): boolean {
		return this.gl.isContextLost();
	}

	/** Try it at growing sizes. Returns the ms of a frame at full size, or why it can't be used. */
	trial(frame: EffectFrame, w: number, h: number): number | string {
		const sizes = trialSizes(w, h);
		this.time(frame, ...sizes[0]); // the first frame also builds the pipeline
		let ms = 0;
		for (const [tw, th] of sizes) {
			ms = Math.min(this.time(frame, tw, th), this.time(frame, tw, th));
			if (this.lost) return 'It stopped the graphics card.';
			if (ms > GIVE_UP_MS)
				return `It is far too slow: ${Math.round(ms)} ms for a frame of ${tw} × ${th} pixels.`;
		}
		return Math.min(ms, this.time(frame, w, h));
	}

	/** How much of the picture changes in a second, in percent. */
	changePerSecond(frame: EffectFrame, seconds = 4): number {
		const at = (time: number) => this.pixels({ ...frame, time, solid: true }, 160, 90);
		return changeBetween(at(frame.time), at(frame.time + seconds)) / seconds;
	}
	/** Whether it draws anything at all. */
	visible(frame: EffectFrame): boolean {
		return this.pixels({ ...frame, solid: false }, 160, 90).some((v, i) => i % 4 === 3 && v > 0);
	}

	private release(): void {
		this.gl.getExtension('WEBGL_lose_context')?.loseContext();
	}
	/** Give the GPU everything back now, rather than whenever the canvas is collected. */
	dispose(): void {
		this.gl.deleteTexture(this.picture);
		this.gl.deleteProgram(this.program);
		this.release();
	}
}
