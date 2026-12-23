// The WebGL2 half of the shader themes. One buffer holds the light: every frame it dims, then the traces
// are drawn into it with MAX, so a lit line is at full strength at once and only fades when it is gone.
import { SEGMENT_FLOATS, type ShaderKind } from '../../core/traceScene';
import {
	ATMOSPHERE_FS,
	BLUR_FS,
	DECAY_FS,
	FULLSCREEN_VS,
	OVERDRIVE_FS,
	SCOPE_FS,
	SEGMENT_FS,
	SEGMENT_VS
} from './programs';

export type Look = {
	width: number; // beam width in device pixels
	glow: number;
	intensity: number;
	atmosphere: number;
};
export type Wave = { x: number; y: number; at: number };
export type Frame = Look & {
	segments: Float32Array;
	/** How much of the old light stays, 0..1. */
	keep: number;
	time: number;
	pointer: [number, number];
	waves: Wave[];
};
export const MAX_WAVES = 6;

type Target = { texture: WebGLTexture; frame: WebGLFramebuffer; w: number; h: number };
type Program = { id: WebGLProgram; at: Record<string, WebGLUniformLocation | null> };

export class ShaderRenderer {
	private readonly gl: WebGL2RenderingContext;
	private readonly float: boolean;
	private readonly programs: Record<string, Program> = {};
	private readonly buffer: WebGLBuffer;
	private readonly quads: WebGLVertexArrayObject;
	private readonly empty: WebGLVertexArrayObject;
	private light: Target[] = [];
	private bloom: Target[] = [];
	private air: Target | null = null;

	/** Throws when the page has no usable WebGL2; the theme then keeps its plain look. */
	constructor(
		private readonly canvas: HTMLCanvasElement,
		private readonly kind: ShaderKind
	) {
		const gl = canvas.getContext('webgl2', {
			alpha: true,
			premultipliedAlpha: true,
			antialias: false,
			depth: false,
			powerPreference: 'low-power'
		});
		if (!gl) throw new Error('WebGL2 is not available');
		this.gl = gl;
		this.float = !!gl.getExtension('EXT_color_buffer_float');
		this.program('segment', SEGMENT_VS, SEGMENT_FS);
		this.program('decay', FULLSCREEN_VS, DECAY_FS);
		this.program('blur', FULLSCREEN_VS, BLUR_FS);
		if (kind === 'overdrive') this.program('air', FULLSCREEN_VS, ATMOSPHERE_FS);
		this.program('final', FULLSCREEN_VS, kind === 'overdrive' ? OVERDRIVE_FS : SCOPE_FS);

		this.empty = gl.createVertexArray()!;
		this.quads = gl.createVertexArray()!;
		this.buffer = gl.createBuffer()!;
		gl.bindVertexArray(this.quads);
		gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
		for (const slot of [0, 1]) {
			gl.enableVertexAttribArray(slot);
			gl.vertexAttribPointer(slot, 4, gl.FLOAT, false, SEGMENT_FLOATS * 4, slot * 16);
			gl.vertexAttribDivisor(slot, 1);
		}
	}

	private program(name: string, vertex: string, fragment: string): void {
		const { gl } = this;
		const id = gl.createProgram()!;
		for (const [type, source] of [
			[gl.VERTEX_SHADER, vertex],
			[gl.FRAGMENT_SHADER, fragment]
		] as const) {
			const shader = gl.createShader(type)!;
			gl.shaderSource(shader, source);
			gl.compileShader(shader);
			gl.attachShader(id, shader);
			if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
				throw new Error(`${name} shader: ${gl.getShaderInfoLog(shader)}`);
		}
		gl.linkProgram(id);
		if (!gl.getProgramParameter(id, gl.LINK_STATUS))
			throw new Error(`${name} program: ${gl.getProgramInfoLog(id)}`);
		const at: Program['at'] = {};
		const count = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS) as number;
		for (let i = 0; i < count; i++) {
			const uniform = gl.getActiveUniform(id, i)!.name.replace('[0]', '');
			at[uniform] = gl.getUniformLocation(id, uniform);
		}
		this.programs[name] = { id, at };
	}

	private target(w: number, h: number): Target {
		const { gl } = this;
		const texture = gl.createTexture()!;
		gl.bindTexture(gl.TEXTURE_2D, texture);
		if (this.float)
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
		else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
		for (const [name, value] of [
			[gl.TEXTURE_MIN_FILTER, gl.LINEAR],
			[gl.TEXTURE_MAG_FILTER, gl.LINEAR],
			[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
			[gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]
		])
			gl.texParameteri(gl.TEXTURE_2D, name, value);
		const frame = gl.createFramebuffer()!;
		gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
		gl.clearColor(0, 0, 0, 1);
		gl.clear(gl.COLOR_BUFFER_BIT);
		return { texture, frame, w, h };
	}

	private release(): void {
		for (const t of [...this.light, ...this.bloom, ...(this.air ? [this.air] : [])]) {
			this.gl.deleteTexture(t.texture);
			this.gl.deleteFramebuffer(t.frame);
		}
		this.light = [];
		this.bloom = [];
		this.air = null;
	}

	/** Match the canvas to `w` × `h` device pixels. The old light goes with the old buffers. */
	resize(w: number, h: number): void {
		if (this.light.length && this.canvas.width === w && this.canvas.height === h) return;
		this.canvas.width = w;
		this.canvas.height = h;
		this.release();
		const small = (n: number, by: number) => Math.max(1, Math.round(n / by));
		this.light = [this.target(w, h), this.target(w, h)];
		this.bloom = [0, 1].map(() => this.target(small(w, 4), small(h, 4)));
		if (this.kind === 'overdrive') this.air = this.target(small(w, 4), small(h, 4));
	}

	private use(name: string, to: Target | null): Program['at'] {
		const { gl } = this;
		const program = this.programs[name];
		gl.useProgram(program.id);
		gl.bindFramebuffer(gl.FRAMEBUFFER, to?.frame ?? null);
		gl.viewport(0, 0, to?.w ?? this.canvas.width, to?.h ?? this.canvas.height);
		return program.at;
	}

	private bind(at: Program['at'], textures: Record<string, Target>): void {
		const { gl } = this;
		Object.entries(textures).forEach(([name, { texture }], unit) => {
			gl.activeTexture(gl.TEXTURE0 + unit);
			gl.bindTexture(gl.TEXTURE_2D, texture);
			gl.uniform1i(at[name] ?? null, unit);
		});
	}

	private fill(): void {
		this.gl.bindVertexArray(this.empty);
		this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
	}

	draw(frame: Frame): void {
		const { gl } = this;
		const { width: w, height: h } = this.canvas;
		const [old, next] = this.light;
		gl.disable(gl.BLEND);

		let at = this.use('decay', next);
		this.bind(at, { light: old });
		gl.uniform1f(at.keep, frame.keep);
		this.fill();

		const count = frame.segments.length / SEGMENT_FLOATS;
		if (count > 0) {
			at = this.use('segment', next);
			gl.uniform2f(at.size, w, h);
			gl.uniform1f(at.width, frame.width);
			gl.enable(gl.BLEND);
			gl.blendEquation(gl.MAX);
			gl.bindVertexArray(this.quads);
			gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
			gl.bufferData(gl.ARRAY_BUFFER, frame.segments, gl.STREAM_DRAW);
			gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
			gl.disable(gl.BLEND);
		}
		this.light = [next, old];

		// Three widening passes over a quarter-size copy.
		let from = next;
		for (const reach of [1, 2, 4])
			for (const vertical of [false, true]) {
				const to = this.bloom[vertical ? 1 : 0];
				at = this.use('blur', to);
				this.bind(at, { light: from });
				gl.uniform2f(at.dir, vertical ? 0 : reach / to.w, vertical ? reach / to.h : 0);
				this.fill();
				from = to;
			}

		if (this.air) {
			at = this.use('air', this.air);
			this.bind(at, { bloom: from });
			gl.uniform1f(at.time, frame.time);
			gl.uniform1f(at.aspect, w / h);
			gl.uniform1f(at.atmosphere, frame.atmosphere);
			gl.uniform2f(at.pointer, ...frame.pointer);
			this.fill();
		}

		at = this.use('final', null);
		this.bind(at, { light: next, bloom: from, ...(this.air && { air: this.air }) });
		gl.uniform1f(at.glow, frame.glow);
		if (this.air) {
			gl.uniform1f(at.time, frame.time);
			gl.uniform1f(at.aspect, w / h);
			gl.uniform1f(at.intensity, frame.intensity);
			const waves = new Float32Array(MAX_WAVES * 4).fill(-1);
			frame.waves
				.slice(-MAX_WAVES)
				.forEach((wave, i) => waves.set([wave.x, wave.y, frame.time - wave.at, 0], i * 4));
			gl.uniform4fv(at.waves, waves);
		}
		this.fill();
	}

	/** Give the GPU everything back now, rather than whenever the canvas is collected. */
	dispose(): void {
		this.release();
		this.gl.getExtension('WEBGL_lose_context')?.loseContext();
	}
}
