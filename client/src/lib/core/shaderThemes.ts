// Styles drawn by a shader (widgets/shader/). Each starts from the Vector style, which is also what shows
// when WebGL2 is not available; the shapes the shader draws are hidden only while it runs. Pure strings.
import type { ShaderKind } from './traceScene';
import { VECTORSCOPE_CSS } from './vectorscope';

const DRAWN =
	".np-gauge svg :is(.arc, .needle, .hub):is([data-part='fill'], [data-part='ghost'], [data-part='hub']), .np-bar > :is(.fill, .ghost), .np-gauge-linear :is(.linear-fill, .ghost), .gpu-util-fill, .disk-fill, .bat-fill, .np-sparkline-canvas, .np-clock-hand, .np-clock-cap, .dial-left";
const TILES =
	'.np-button, .np-ha-light, .np-ha-switch, .np-ha-scene, .np-ha-lock, .np-ha-fan, .hi-toggle, .hi-press, .cal-today .cal-number';

const shaded = (kind: ShaderKind) => `:root { --np-shader: ${kind}; }
[data-shader] [data-w] :is(${DRAWN}) { opacity: 0; filter: none; }
[data-shader] [data-w] :is(.gpu-util-bar, .disk-bar, .bat-icon)::before { display: none; }
[data-shader] [data-w] :is(.np-bar, .linear-track, .gpu-util-bar, .disk-bar, .bat-icon) { filter: none; }
[data-shader] [data-w] .np-clock-face { border-color: color-mix(in srgb, var(--np-track) 12%, transparent); }
[data-shader] [data-w] :is(${TILES}) { background: none; filter: none; }`;

export const VECTORSCOPE_GPU_CSS = `${VECTORSCOPE_CSS}
:root { --fx-fps: 30; }
${shaded('scope')}`;

export const OVERDRIVE_CSS = `${VECTORSCOPE_CSS}
/*
@setting --fx-intensity "Intensity" Calm=0.5 | Normal=1 | Unreasonable=1.8
@setting --fx-atmosphere "Atmosphere" Off=0 | Thin=0.5 | Normal=1 | Thick=1.7
@setting --fx-sparks "Sparks" Off=0 | Some=120 | Many=420
@setting --fx-fps "Frame rate" 30=30 | 60=60
*/
:root { --fx-intensity: 1; --fx-atmosphere: 1; --fx-sparks: 120; --fx-fps: 30; }
${shaded('overdrive')}
[data-w] { text-shadow: 0.7px 0 rgb(255 60 170 / 0.55), -0.7px 0 rgb(60 220 255 / 0.55); }`;
