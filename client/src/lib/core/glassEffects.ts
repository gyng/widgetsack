// The shaders of the built-in glass themes. They are ordinary effects (effectDocs.ts), so a copy of one of
// these themes shows the whole source. Liquid glass was fitted to measurements of macOS's own glass:
// don't restyle its bend, blur or tone.

const SHARED = `// Distance to a box with continuous corners, negative inside. Fully round ends stay circular.
float pane(vec2 px, vec4 b, float r) {
	float cap = min(b.z, b.w), k = min(r * 1.28, cap), n = mix(2.55, 2.0, smoothstep(0.75, 1.0, r / cap));
	vec2 q = abs(px - b.xy) - b.zw + k, m = max(q, 0.0);
	return pow(pow(m.x, n) + pow(m.y, n), 1.0 / n) + min(max(q.x, q.y), 0.0) - k;
}
// Which way is out of the pane.
vec2 outward(vec2 px, vec4 b, float r) {
	vec2 e = vec2(0.5, 0.0);
	vec2 n = vec2(pane(px + e.xy, b, r) - pane(px - e.xy, b, r), pane(px + e.yx, b, r) - pane(px - e.yx, b, r));
	return n / (length(n) + 0.00001);
}
// The wallpaper blurred by a bell curve, as display values.
vec3 soften(vec2 px, float sigma) {
	vec3 sum = vec3(0.0);
	for (int i = 0; i < 24; i++) {
		float k = float(i), r = sqrt(-2.0 * log(1.0 - (k + 0.5) / 24.4)), a = k * 2.39996;
		sum += pow(wallpaper((px + vec2(cos(a), sin(a)) * r * sigma) / size, sigma * 0.45), vec3(1.0 / 2.2));
	}
	return sum / 24.0;
}`;

export const STATIC_GLASS = `${SHARED}
// Static glass: a still pane with a bevelled rim.
vec3 look(vec2 uv, vec2 p, vec3 bg) {
	vec2 px = uv * size;
	vec3 color = pow(bg, vec3(1.0 / 2.2));
	for (int i = 0; i < 32; i++) {
		if (i >= widgetCount) break;
		vec4 b = widgets[i];
		b.zw += min(16.0 * unit, widgetRoom[i] - 2.0 * unit);
		float r = min(corner + 8.0 * unit, min(b.z, b.w)), d = pane(px, b, r) / unit;
		if (d > 40.0) continue;
		float inside = smoothstep(0.5, -0.5, d);
		// A soft shadow just below the pane.
		color *= 1.0 - 0.20 * (1.0 - inside) * smoothstep(26.0, -10.0, pane(px + vec2(0.0, 8.0 * unit), b, r) / unit);
		if (d > 1.0) continue;
		vec2 n = outward(px, b, r);
		float t = clamp(1.0 + d / 18.0, 0.0, 1.0), lens = 1.0 - sqrt(1.0 - t * t);
		vec3 c = soften(px - n * lens * 34.0 * unit, 1.6 * unit);
		float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
		c = mix(c * 0.72 + 0.03, c * 0.78 + 0.20, light);
		if (hasWallpaper < 0.5) c = mix(vec3(0.30), vec3(0.80), light);
		float facing = dot(n, normalize(vec2(-0.5, 0.86)));
		c += smoothstep(-1.5, -0.3, d) * (0.10 + 0.40 * pow(max(facing, 0.0), 2.0) + 0.18 * pow(max(-facing, 0.0), 3.0));
		color = mix(color, c, inside);
		cover = max(cover, inside);
	}
	return pow(clamp(color, 0.0, 1.0), vec3(2.2));
}`;

export const FROSTED_GLASS = `${SHARED}
// Frosted glass: a still pane with a bevelled rim.
vec3 look(vec2 uv, vec2 p, vec3 bg) {
	vec2 px = uv * size;
	vec3 color = pow(bg, vec3(1.0 / 2.2));
	for (int i = 0; i < 32; i++) {
		if (i >= widgetCount) break;
		vec4 b = widgets[i];
		b.zw += min(16.0 * unit, widgetRoom[i] - 2.0 * unit);
		float r = min(corner + 8.0 * unit, min(b.z, b.w)), d = pane(px, b, r) / unit;
		if (d > 40.0) continue;
		float inside = smoothstep(0.5, -0.5, d);
		// A soft shadow just below the pane.
		color *= 1.0 - 0.20 * (1.0 - inside) * smoothstep(26.0, -10.0, pane(px + vec2(0.0, 8.0 * unit), b, r) / unit);
		if (d > 1.0) continue;
		vec2 n = outward(px, b, r);
		float t = clamp(1.0 + d / 12.0, 0.0, 1.0), lens = 1.0 - sqrt(1.0 - t * t);
		vec3 c = soften(px - n * lens * 16.0 * unit, 24.0 * unit);
		float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
		c = mix(vec3(0.10 + 0.50 * l) + (c - l) * 0.70, vec3(0.50 + 0.46 * l) + (c - l) * 0.70, light);
		if (hasWallpaper < 0.5) c = mix(vec3(0.30), vec3(0.80), light);
		float facing = dot(n, normalize(vec2(-0.5, 0.86)));
		c += smoothstep(-1.5, -0.3, d) * (0.10 + 0.40 * pow(max(facing, 0.0), 2.0) + 0.18 * pow(max(-facing, 0.0), 3.0));
		color = mix(color, c, inside);
		cover = max(cover, inside);
	}
	return pow(clamp(color, 0.0, 1.0), vec3(2.2));
}`;

/** Reads the settings `--fx-clear` and `--fx-shine`. */
export const LIQUID_GLASS = `${SHARED}
// Liquid glass. Bend, blur and tone follow measurements of macOS's own glass view.
vec3 look(vec2 uv, vec2 p, vec3 bg) {
	vec2 px = uv * size;
	vec3 color = pow(bg, vec3(1.0 / 2.2));
	for (int i = 0; i < 32; i++) {
		if (i >= widgetCount) break;
		vec4 b = widgets[i];
		b.zw += min(16.0 * unit, widgetRoom[i] - 2.0 * unit);
		float r = min(corner + 8.0 * unit, min(b.z, b.w)), d = pane(px, b, r) / unit;
		if (d > 1.0) continue;
		vec2 n = outward(px, b, r);
		// A rim shaped like a quarter circle pulls the picture in from further inside.
		float t = clamp(1.0 + d / mix(15.0, 28.0, fx_clear), 0.0, 1.0), lens = 1.0 - sqrt(1.0 - t * t);
		vec3 c = soften(px - n * lens * mix(28.0, 48.0, fx_clear) * unit, mix(15.0, 20.0, fx_clear) * unit);
		float l = dot(c, vec3(0.2126, 0.7152, 0.0722)), tall = smoothstep(25.0, 65.0, b.w / unit);
		// Lift dark pictures under dark text; hold bright ones down under light text, more on large panes.
		float regular = mix(0.078 + 1.056 * l - mix(0.40, 0.69, tall) * l * l, 0.522 + 0.42 * l, light);
		float clear = mix(0.098 + 0.714 * l, 0.278 + 0.68 * l, light);
		c = mix(regular, clear, fx_clear) + (c - l) * mix(1.04, 0.94, light);
		if (hasWallpaper < 0.5) c = mix(vec3(0.30), vec3(0.80), light);
		// Light catches the rim at the top left, and a little at the bottom right.
		float facing = dot(n, normalize(vec2(-0.5, 0.86)));
		c += fx_shine * smoothstep(-1.6, -0.4, d) * (0.55 * pow(max(facing, 0.0), 2.0) + 0.25 * pow(max(-facing, 0.0), 3.0));
		float inside = smoothstep(0.25, -0.25, d);
		color *= 1.0 - mix(0.25, 0.11, fx_clear) * (1.0 - inside) * smoothstep(1.0, 0.25, d);
		color = mix(color, c, inside);
		cover = max(cover, inside);
	}
	return pow(clamp(color, 0.0, 1.0), vec3(2.2));
}`;

export const LIQUID_SETTINGS = `/*
@setting --fx-clear "Glass" Regular=0 | Clear=1
@setting --fx-shine "Edge light" Off=0 | Soft=0.5 | Strong=1
*/
:root { --fx-clear: 1; --fx-shine: 0.5; }`;
