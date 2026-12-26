// How to write a GPU effect, for agents (studio_catalog topic "effects") and for docs/effects.md.
import { GOOD_MS, MAX_CHANGE } from './effectGuard';
import { MAX_SENSORS, MAX_SOURCE } from './effect';
import { MAX_BOXES, NEAR } from './effectScene';

export const EFFECT_EXAMPLE = `// A slow band of light across the wallpaper.
vec3 look(vec2 uv, vec2 p, vec3 bg) {
	float band = noise(vec2(p.x * 1.5 - p.y + time * 0.01, 3.0));
	float shade = mix(0.7, 0.9, light);
	return bg * mix(shade, 1.05, smoothstep(0.3, 0.8, band));
}`;

export const effectGuideMarkdown = (): string => `# GPU effects

<!-- Generated from client/src/lib/core/effectDocs.ts. -->

An effect is one WebGL2 fragment shader (GLSL ES 3.00) that a theme draws behind the widgets.

## House rule

Slow, ambient and not distracting. The wallpaper must stay recognisable and the readings easy to read.

- Prefer a still effect. If it moves, let a change take minutes, not seconds. Nothing flashes or pulses.
- Darken or tint gently. Leave the area around the widgets calm; \`widgetDistance(uv * size)\` tells you where they are.
- When \`light\` is 1, the picture is bright and the text is dark: change the picture less, and never darken it much.

## Write one

In Studio, edit a theme and select **Add effect**. The drawing on the canvas follows what you type.

With MCP, call \`studio_theme\` with a new \`name\` and an \`effect\`:

\`\`\`json
{"name":"Slow light","effect":{"source":"vec3 look(vec2 uv, vec2 p, vec3 bg) { … }","sensors":["cpu.total"],"still":false}}
\`\`\`

Nothing is saved until it compiles. Errors give the line in your source. On success you get:

- \`msPerFrame\`, measured at the real size. Stay under ${GOOD_MS}.
- \`changePerSecond\`, in percent of the picture. An ambient effect stays under ${MAX_CHANGE}.

Then take a \`studio_screenshot\`. To change the effect, send it again with \`"replace": true\`; the rest of the theme stays.
\`"effect": null\` takes it out. \`studio_theme\` without arguments returns the source.

Add \`"merged": true\` to treat widgets less than ${NEAR} pixels apart as one box. Without \`css\` the theme is Hairline, with text that turns dark on a bright wallpaper.

## Define one function

| Function | Returns |
| --- | --- |
| \`vec3 look(vec2 uv, vec2 p, vec3 bg)\` | The new color of the wallpaper, whose color here is \`bg\`. Both are linear light: scale them to darken. |
| \`vec4 overlay(vec2 uv, vec2 p)\` | A transparent layer, as shown on screen, with the color already multiplied by alpha. |

\`uv\` runs from 0 to 1 from the bottom left. \`p\` is the same place in screen heights, so shapes keep their proportions.
Add any other functions and constants you need.

\`\`\`glsl
${EFFECT_EXAMPLE}
\`\`\`

## What you can read

| Name | Meaning |
| --- | --- |
| \`vec2 size\` | The canvas in pixels. \`uv * size\` is the pixel being drawn. |
| \`float unit\` | Canvas pixels in one screen pixel. The canvas is often smaller than the screen, so write lengths as \`12.0 * unit\`. |
| \`float time\` | Seconds. It starts anywhere and wraps once a day. |
| \`float hour\` | The local time of day, 0 to 24. |
| \`float light\` | 1 on a bright picture with dark text, else 0. |
| \`float hasWallpaper\` | 0 over a video, a web page or no picture. The wallpaper then reads as a flat mid grey. |
| \`vec2 pointer\` | The pointer in canvas pixels, or far outside. Clicks pass through the desktop layer, so expect it only in Studio. A still effect does not follow it. |
| \`vec4 widgets[${MAX_BOXES}]\`, \`int widgetCount\` | The boxes of the widgets in canvas pixels from the bottom left: center, then half the size. One for each outermost group and each widget outside a group. |
| \`float widgetRoom[${MAX_BOXES}]\` | How far each box can grow, in canvas pixels, without touching another or the edge of the screen. |
| \`float corner\` | A corner radius in canvas pixels: \`--np-effect-corner\` in the theme, else \`--np-radius\`. |
| \`float s_cpu_total\` … | A sensor from \`sensors\`, up to ${MAX_SENSORS}, with dots as underscores. From 0 to 1 and smoothed. What is not a percentage is a share of its highest value of the last minutes. |
| \`float fx_depth\` … | A theme setting that is a number, declared in \`css\` as \`@setting --fx-depth "Depth" Low=0.3 \\| High=1\`. |

| Helper | Meaning |
| --- | --- |
| \`float hash(vec2)\`, \`float noise(vec2)\`, \`float fbm(vec2)\` | Random, smooth and layered noise, 0 to 1. |
| \`vec3 wallpaper(vec2 uv)\` | The wallpaper elsewhere, linear. |
| \`vec3 wallpaper(vec2 uv, float radius)\` | The same, blurred cheaply and a little blocky. The radius is in canvas pixels. |
| \`vec3 blur(vec2 uv, float radius)\` | Blurred smoothly, at ten times the cost. |
| \`float roundedBox(vec2 px, vec4 box, float radius)\` | Distance in pixels to a box like those in \`widgets\`, negative inside. |
| \`float widgetDistance(vec2 px)\` | Distance in pixels to the nearest widget, negative inside. |

What \`look\` returns is drawn as a thin layer, so the real desktop and its icons stay sharp behind it. That suits
light, shade and tint. Where you blur, bend or replace the wallpaper, also set \`float cover\` to 1, or a ghost of the
sharp picture shows through.

## Limits

- At most ${MAX_SOURCE} characters. Only \`//\` comments, and no lines that start with \`#\`.
- Loops: \`for (int i = 0; i < 8; i++) { … }\` with plain numbers and braces. No \`while\`.
- One pass. No other textures, files or network.
- The user sets the frame rate and resolution of all GPU themes. A theme can ask for less with \`--fx-fps: 10\` in \`:root\`.
- A still effect is drawn again when the picture, the widgets, a setting or a sensor changes, and every five minutes.
- An effect that stays above 33 ms per frame rests for five minutes or more and then tries again. One that loses the graphics card comes back after two seconds, and after five minutes if that happens again right away. After a third time in a row, or if it hangs the app, it is off until its source changes. The widgets then show the theme without it.
- When the user keeps widgets above other windows, effects show in Studio only.

## In a stylesheet

\`\`\`css
:root { --np-shader: custom; --np-effect: still; --np-effect-areas: merged; --np-effect-sensors: cpu.total, mem.used; }
/* @effect
vec4 overlay(vec2 uv, vec2 p) { return vec4(0.0, 0.0, 0.0, 0.3 * uv.y); }
@end */
\`\`\`

\`--np-effect\` is \`still\` or \`moving\`. With \`--np-effect-areas: merged\`, widgets less than ${NEAR} pixels apart count as one box.
`;

/** What "Add effect" in the theme editor starts from. */
export const EFFECT_STARTER = `// Drawn over the wallpaper, behind the widgets. Keep it slow and quiet.
// bg is the wallpaper's color here; return the color you want instead.
// All names: docs/effects.md
vec3 look(vec2 uv, vec2 p, vec3 bg) {
	float near = smoothstep(80.0 * unit, 0.0, widgetDistance(uv * size));
	return bg * mix(1.0, 0.6, near);
}`;
