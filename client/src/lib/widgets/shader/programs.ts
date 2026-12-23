// GLSL for the shader themes. Colors are light: they add up, and the canvas is premultiplied, so what is
// dark is transparent and the desktop shows through.
export const FULLSCREEN_VS = `#version 300 es
out vec2 uv;
void main() {
	vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
	uv = p;
	gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const SEGMENT_VS = `#version 300 es
layout(location = 0) in vec4 seg;
layout(location = 1) in vec4 light; // rgb, kind
uniform vec2 size;
uniform float width;
out vec2 at;
flat out vec4 ends;
flat out vec4 lit;
void main() {
	vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
	float pad = light.a > 1.5 ? 0.0 : width * 2.0 + 2.0;
	vec2 lo = min(seg.xy, seg.zw) - pad;
	vec2 hi = max(seg.xy, seg.zw) + pad;
	at = mix(lo, hi, corner);
	ends = seg;
	lit = light;
	vec2 clip = at / size * 2.0 - 1.0;
	gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

export const SEGMENT_FS = `#version 300 es
precision highp float;
in vec2 at;
flat in vec4 ends;
flat in vec4 lit;
uniform float width;
out vec4 color;
void main() {
	if (lit.a > 1.5) { color = vec4(lit.rgb * 0.09, 1.0); return; }
	vec2 ab = ends.zw - ends.xy;
	float t = clamp(dot(at - ends.xy, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
	float d = distance(at, ends.xy + ab * t);
	float beam = smoothstep(width * 0.5 + 0.8, width * 0.5 - 0.4, d);
	// The beam lingers where it turns.
	float turn = min(distance(at, ends.xy), distance(at, ends.zw));
	beam = max(beam, lit.a * smoothstep(width * 1.4 + 0.7, width * 1.4 - 0.5, turn));
	color = vec4(lit.rgb * beam, 1.0);
}`;

export const DECAY_FS = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D light;
uniform float keep;
out vec4 color;
void main() {
	// The constant keeps an 8-bit buffer from stopping just above black.
	color = vec4(max(texture(light, uv).rgb * keep - 0.002, 0.0), 1.0);
}`;

export const BLUR_FS = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D light;
uniform vec2 dir;
out vec4 color;
void main() {
	vec3 c = texture(light, uv).rgb * 0.227;
	c += (texture(light, uv + dir * 1.385).rgb + texture(light, uv - dir * 1.385).rgb) * 0.316;
	c += (texture(light, uv + dir * 3.231).rgb + texture(light, uv - dir * 3.231).rgb) * 0.0703;
	color = vec4(c, 1.0);
}`;

export const SCOPE_FS = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D light;
uniform sampler2D bloom;
uniform float glow;
out vec4 color;
void main() {
	vec3 beam = texture(light, uv).rgb;
	float level = max(beam.r, max(beam.g, beam.b));
	// A fresh trace is hot; an old one keeps only the phosphor's color.
	beam += vec3(0.1) * smoothstep(0.8, 1.0, level);
	// Rolled off, so neighbouring traces do not add up to white.
	vec3 halo = 1.0 - exp(-texture(bloom, uv).rgb * 1.1);
	vec3 c = max(beam, halo * 0.75 * glow) + halo * 0.2 * glow;
	color = vec4(c, clamp(max(c.r, max(c.g, c.b)), 0.0, 1.0));
}`;

const NOISE = `
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
	float v = 0.0, a = 0.5;
	for (int i = 0; i < 4; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
	return v;
}
vec3 spectrum(float t) { return 0.5 + 0.5 * cos(6.2832 * (t + vec3(0.0, 0.33, 0.67))); }`;

/** The soft half of Overdrive, drawn small and stretched: aurora, lit smoke and light shafts. */
export const ATMOSPHERE_FS = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D bloom;
uniform float time;
uniform float aspect;
uniform float atmosphere;
uniform vec2 pointer;
out vec4 color;
${NOISE}
void main() {
	vec2 p = vec2(uv.x * aspect, uv.y);
	vec2 warp = vec2(fbm(p * 2.0 + time * 0.05), fbm(p * 2.0 - time * 0.04 + 7.0));
	float smoke = fbm(p * 3.0 + warp * 2.2 + vec2(0.0, -time * 0.06));
	vec3 near = texture(bloom, uv + (warp - 0.5) * 0.05).rgb;
	vec3 c = near * smoke * 2.4;
	// Shafts: light smeared away from the pointer, or from a source that drifts on its own.
	vec2 stepTo = (pointer - uv) / 18.0;
	vec2 q = uv;
	float fade = 1.0;
	vec3 shaft = vec3(0.0);
	for (int i = 0; i < 18; i++) { q += stepTo; fade *= 0.88; shaft += texture(bloom, q).rgb * fade; }
	c += shaft * 0.09;
	// Aurora: two folded curtains.
	for (int i = 0; i < 2; i++) {
		float k = float(i);
		float fold = 0.62 + 0.16 * sin(p.x * (1.7 + k) + time * (0.17 + k * 0.05) + warp.x * 4.0) - k * 0.2;
		float d = uv.y - fold;
		float curtain = smoothstep(0.0, 0.02, d) * exp(-d * 6.5) * (0.35 + 0.65 * noise(vec2(p.x * 16.0 + warp.y * 6.0, time * 0.3 + k)));
		c += spectrum(0.45 + p.x * 0.18 + k * 0.22 + time * 0.02) * curtain * 0.34;
	}
	color = vec4(c * atmosphere, 1.0);
}`;

export const OVERDRIVE_FS = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D light;
uniform sampler2D bloom;
uniform sampler2D air;
uniform float glow;
uniform float time;
uniform float aspect;
uniform float intensity;
uniform vec4 waves[6]; // x, y, age in seconds (< 0 = unused), spare
out vec4 color;
${NOISE}
void main() {
	vec2 p = vec2(uv.x * aspect, uv.y);
	vec2 at = uv;
	float ring = 0.0;
	for (int i = 0; i < 6; i++) {
		if (waves[i].z < 0.0) continue;
		vec2 away = p - vec2(waves[i].x * aspect, waves[i].y);
		float d = length(away) - waves[i].z * 0.32;
		float w = exp(-d * d * 5200.0) * exp(-waves[i].z * 3.2);
		at -= normalize(away + 1e-5) / vec2(aspect, 1.0) * w * 0.012 * intensity;
		ring += w;
	}
	// Heat haze where it is bright.
	float heat = dot(texture(bloom, at).rgb, vec3(0.33));
	at += (vec2(noise(p * 40.0 + time * 1.7), noise(p * 40.0 - time * 1.9 + 9.0)) - 0.5) * 0.004 * heat * intensity;
	// Split the colors, more toward the edges.
	vec2 split = ((uv - 0.5) * 0.0022 + vec2(0.0005, 0.0)) * intensity;
	vec3 beam = vec3(texture(light, at + split).r, texture(light, at).g, texture(light, at - split).b);
	float level = max(beam.r, max(beam.g, beam.b));
	// Thin-film color running along the traces.
	vec3 film = spectrum(p.x * 1.3 + p.y * 0.9 - time * 0.12 + level * 0.25);
	beam = mix(beam, level * (film * 1.15 + 0.12), 0.55 * min(intensity, 1.3));
	beam += vec3(0.28) * smoothstep(0.7, 1.0, level);
	vec3 halo = texture(bloom, at).rgb;
	halo = mix(halo, dot(halo, vec3(0.4)) * film * 1.6, 0.4);
	vec3 c = beam + halo * glow * intensity + texture(air, uv).rgb;
	c += ring * film * 0.35 * intensity;
	// Glitter in the brighter air.
	float glint = pow(hash(floor(p * 420.0) + floor(time * 7.0)), 60.0);
	c += film * glint * heat * 1.6 * intensity;
	c = 1.0 - exp(-c * 1.25);
	color = vec4(c, clamp(max(c.r, max(c.g, c.b)), 0.0, 1.0));
}`;
