// Styles drawn by a shader (widgets/shader/). The trace styles start from Vector, which is also what shows
// when WebGL2 is not available; the shapes the shader draws are hidden only while it runs. Pure strings.
import type { TraceKind } from './traceScene';
import { VECTORSCOPE_CSS } from './vectorscope';

const DRAWN =
	".np-gauge svg :is(.arc, .needle, .hub):is([data-part='fill'], [data-part='ghost'], [data-part='hub']), .np-bar > :is(.fill, .ghost), .np-gauge-linear :is(.linear-fill, .ghost), .gpu-util-fill, .disk-fill, .bat-fill, .np-sparkline-canvas, .np-clock-hand, .np-clock-cap, .dial-left";
const TILES =
	'.np-button, .np-ha-light, .np-ha-switch, .np-ha-scene, .np-ha-lock, .np-ha-fan, .hi-toggle, .hi-press, .cal-today .cal-number';

const shaded = (kind: TraceKind) => `:root { --np-shader: ${kind}; }
[data-shader] [data-w] :is(${DRAWN}) { opacity: 0; filter: none; }
[data-shader] [data-w] :is(.gpu-util-bar, .disk-bar, .bat-icon)::before { display: none; }
[data-shader] [data-w] :is(.np-bar, .linear-track, .gpu-util-bar, .disk-bar, .bat-icon) { filter: none; }
[data-shader] [data-w] .np-clock-face { border-color: color-mix(in srgb, var(--np-track) 12%, transparent); }
[data-shader] [data-w] :is(${TILES}) { background: none; filter: none; }`;

export const VECTORSCOPE_GPU_CSS = `${VECTORSCOPE_CSS}
${shaded('scope')}`;

export const OVERDRIVE_CSS = `${VECTORSCOPE_CSS}
/*
@setting --fx-intensity "Intensity" Calm=0.5 | Normal=1 | Unreasonable=1.8
@setting --fx-atmosphere "Atmosphere" Off=0 | Thin=0.5 | Normal=1 | Thick=1.7
@setting --fx-sparks "Sparks" Off=0 | Some=120 | Many=420
*/
:root { --fx-intensity: 1; --fx-atmosphere: 1; --fx-sparks: 120; }
${shaded('overdrive')}
[data-w] { text-shadow: 0.7px 0 rgb(255 60 170 / 0.55), -0.7px 0 rgb(60 220 255 / 0.55); }`;

// The effect layer reads how bright the picture is under the widgets and puts `data-fx-tone` on the
// document: `dark` = light text, `light` = dark text. One attribute weighs as much as `:root`, so the
// Colors option and custom values, which come later, still win. The tone is absent while no effect runs
// or no picture can be read, and then the theme's own colors apply.
/** Readable text over whatever picture an effect falls on. */
export const EFFECT_TEXT_CSS = `[data-fx-tone='dark'] {
	--fx-halo: rgb(0 0 0 / 0.45);
	--np-accent: #ffffff;
	--np-fg: #ffffff;
	--np-label: rgb(255 255 255 / 0.84);
	--np-muted: rgb(255 255 255 / 0.76);
	--np-track: rgb(255 255 255 / 0.34);
	--np-danger: #ff8a80;
	--np-warn: #ffc46b;
	--np-success: #9be0b6;
	--np-accent-up: #9be0b6;
	--np-accent-down: #ff8a80;
}
[data-fx-tone='light'] {
	--fx-halo: rgb(255 255 255 / 0.4);
	--np-accent: #111111;
	--np-fg: #111111;
	--np-label: rgb(0 0 0 / 0.8);
	--np-muted: rgb(0 0 0 / 0.74);
	--np-track: rgb(0 0 0 / 0.3);
	--np-danger: #a01c15;
	--np-warn: #6f4700;
	--np-success: #14602f;
	--np-accent-up: #14602f;
	--np-accent-down: #a01c15;
	--cal-today-fg: #ffffff;
}
[data-fx-tone='light'] [data-w] { --ui-bg: #ffffff; }
[data-fx-tone] [data-w] { text-shadow: 0 0 2px var(--fx-halo), 0 0 10px var(--fx-halo); }
[data-fx-tone] [data-w] svg { filter: drop-shadow(0 0 3px var(--fx-halo)); }`;
