// The "Vector" style: the interface as a trace on black glass. Every shape is a thin line with a soft
// glow, a 9% tint inside and a bright dot where the beam turns. Lighting up is instant and going dark is
// slow. Used by the Vectorscope themes, and offered as a style on any other theme. Pure strings.
import { READING_FONT_CSS } from './widgetStyles';

const corners = ['0 0', '100% 0', '0 100%', '100% 100%'];
// A dot sits on the corner itself: the box edge would cut one that is centred further out.
const DOTS = corners
	.map((at) => {
		const [x, y] = at.split(' ').map((side) => (side === '0' ? '1px' : 'calc(100% - 1px)'));
		return `radial-gradient(circle at ${x} ${y}, currentcolor 2px, transparent 2.5px) ${at} / 4px 4px`;
	})
	.join(', ');
const LINES = ['0 0 / 100% L', '0 100% / 100% L', '0 0 / L 100%', '100% 0 / L 100%']
	.map((at) => `linear-gradient(currentcolor 0 0) ${at.replaceAll('L', 'var(--scope-line)')}`)
	.join(', ');
// The same frame as a mask: a solid fill of any color becomes its outline over a 9% tint, so a bar keeps
// the color set on it.
const FRAME = `${DOTS}, ${LINES}`.replaceAll('currentcolor', '#000');
const TINT = 'linear-gradient(rgb(0 0 0 / 0.09) 0 0)';

const BARS = '.np-bar, .np-gauge-linear .linear-track, .gpu-util-bar, .disk-bar';
const FILLS =
	'.np-bar > .fill, .np-gauge-linear .linear-fill, .gpu-util-fill, .disk-fill, .bat-fill, .np-bar > .ghost, .np-gauge-linear .ghost';
const TILES =
	'.np-button, .np-ha-light, .np-ha-switch, .np-ha-scene, .np-ha-lock, .np-ha-fan, .ha-fan-osc, .ha-climate-btn, .hi-toggle, .hi-press';
const LIT =
	'.np-ha-light.on, .np-ha-switch.on, .np-ha-lock.locked, .ha-fan-osc.on, .hi-toggle.on, .ha-climate-btn:hover, .np-button:hover';
const W = '[data-w][data-w]';

export const VECTORSCOPE_CSS = `/*
@setting --scope-glow "Glow" Off=0px | Soft=2px | Normal=4px | Strong=9px
@setting --scope-fade "Persistence" Off=0s | Short=0.25s | Normal=0.7s | Long=2s
*/
:root {
	--scope-glow: 4px;
	--scope-fade: 0.7s;
	--scope-line: 1.4px;
	--np-radius: 0px;
	--np-border: var(--np-track);
	--radius-control: 0px;
	--gpu-bar-h: 10px;
	--disk-bar-h: 10px;
	--disk-warn: var(--np-danger);
	--cal-today-fg: var(--ui-bg);
	--as-row-bg: transparent;
	--as-row-hover: transparent;
	--as-active-bg: transparent;
	--note-bg: transparent;
	--note-radius: 0;
	--ms-row-bg: transparent;
	--ms-border: var(--np-track);
}
${READING_FONT_CSS}
[data-w] { font-synthesis: none; }
${W} :where(.label, .ag-title, .aq-title, .as-title, .cal-wd, .gpu-name, .gpu-stat-label, .ms-title, .nc-title, .rss-title, .wx-day-label) { letter-spacing: normal; text-transform: none; }

/* Bars: a dim base line, and the reading as one outline of light. */
:is(${BARS}) { overflow: visible; border-radius: 0; background: linear-gradient(var(--np-track) 0 0) 0 100% / 100% 1px no-repeat !important; filter: drop-shadow(0 0 var(--scope-glow) var(--np-accent)); }
:is(.np-bar.vertical, .np-gauge-linear:is([data-dir='ttb'], [data-dir='btt']) .linear-track) { background: linear-gradient(var(--np-track) 0 0) 0 0 / 1px 100% no-repeat !important; }
.np-gauge-linear:is([data-dir='ltr'], [data-dir='rtl']) .linear-track { height: 10px; }
.np-gauge-linear:is([data-dir='ttb'], [data-dir='btt']) .linear-track { width: 10px; }
:is(${FILLS}) { border-radius: 0; mask: ${FRAME}, ${TINT}; mask-repeat: no-repeat; }

${W} :where(.gpu-util-fill, .disk-fill, .bat-fill) { transition: none; }
.bat-icon { border: 1px solid var(--np-track); border-radius: 0; filter: drop-shadow(0 0 var(--scope-glow) var(--np-accent)); }
.bat-icon::after { width: 2px; border-radius: 0; background: var(--np-track); }
.cal-today .cal-number { border-radius: 0; color: var(--np-accent); font-weight: 400; background: ${DOTS}, ${LINES}; background-color: color-mix(in srgb, currentcolor 9%, transparent); background-repeat: no-repeat; filter: drop-shadow(0 0 var(--scope-glow) currentcolor); }
${W} :where(.ag-title, .np-dashboard header, .np-tool-widget header strong, .bat-pct, .disk-label) { font-weight: 400; }

/* Dials: one stroke. */
[data-w] .np-clock-face { border: 1px solid var(--np-track); }
[data-w] .np-clock-hand { width: 1.4px; border-radius: 0; filter: drop-shadow(0 0 var(--scope-glow) currentcolor); }
.np-gauge .arc { stroke-width: 1.4px; }
.np-gauge .needle { stroke-width: 1.4px; }
.np-gauge .tick { stroke-width: 1px; }
.np-gauge svg :is([data-part='fill'], [data-part='ghost']), .np-sparkline-canvas { filter: drop-shadow(0 0 var(--scope-glow) var(--np-accent)); }

.np-gauge svg { overflow: visible; }

/* Persistence: the reading jumps, and its last position dims behind it. */
[data-w] [data-part='ghost'] { display: block; opacity: 0.45; transition: width var(--scope-fade) ease-in, height var(--scope-fade) ease-in, stroke-dasharray var(--scope-fade) ease-in; }
:is(.gpu-util-bar, .disk-bar, .bat-icon)::before { content: ''; position: absolute; inset: 0 auto 0 0; background: var(--np-accent); opacity: 0.45; mask: ${FRAME}, ${TINT}; mask-repeat: no-repeat; transition: width var(--scope-fade) ease-in; }
.gpu-util-bar::before { width: var(--gpu-pct, 0%); }
.disk-bar::before { width: var(--disk-pct, 0%); }
.bat-icon::before { inset: 2px auto 2px 2px; width: calc(var(--bat-pct, 0%) - 4px); }

/* Tiles and buttons: outlines, lit when on. */
${W} :where(${TILES}) { border: 0; border-radius: 0; color: var(--np-label); background: ${LINES}; background-color: transparent; background-repeat: no-repeat; transition: color var(--scope-fade), background-color var(--scope-fade); }
${W} :where(${LIT}) { color: var(--np-accent); background: ${DOTS}, ${LINES}; background-color: color-mix(in srgb, currentcolor 9%, transparent); background-repeat: no-repeat; filter: drop-shadow(0 0 var(--scope-glow) currentcolor); transition-duration: 0s; }
${W} :where(${LIT}) :where(.label, .state) { color: inherit; opacity: 1; }

/* Selection: the beam draws the outline once, flashes and settles. */
.widget.editable { outline: 0; }
.widget.editable::after { content: ''; position: absolute; inset: -5px; pointer-events: none; color: var(--ui-fg-dim); opacity: 0; background: ${DOTS}; background-repeat: no-repeat; transition: opacity var(--scope-fade); }
.widget.editable:is(:hover, .hl)::after { opacity: 1; transition-duration: 0s; }
.widget.selected:not(.multi-member):not(.hl) { animation: none; }
.widget.widget.selected { box-shadow: none; }
.widget.selected::after { color: rgb(var(--ui-accent-rgb)); opacity: 1; background: ${DOTS}, ${LINES}; background-color: color-mix(in srgb, currentcolor 4%, transparent); background-repeat: no-repeat; filter: drop-shadow(0 0 var(--scope-glow) currentcolor); animation: scope-draw 0.35s linear, scope-flash 0.5s 0.35s ease-out; }
@keyframes scope-draw {
	from { clip-path: polygon(50% 50%, 0 0, 0 0, 0 0, 0 0, 0 0); }
	25% { clip-path: polygon(50% 50%, 0 0, 100% 0, 100% 0, 100% 0, 100% 0); }
	50% { clip-path: polygon(50% 50%, 0 0, 100% 0, 100% 100%, 100% 100%, 100% 100%); }
	75% { clip-path: polygon(50% 50%, 0 0, 100% 0, 100% 100%, 0 100%, 0 100%); }
	to { clip-path: polygon(50% 50%, 0 0, 100% 0, 100% 100%, 0 100%, 0 0); }
}
@keyframes scope-flash { from { background-color: color-mix(in srgb, currentcolor 40%, transparent); } }
.handle { border-radius: 50%; border: 0; background: rgb(var(--ui-accent-rgb)); }

/* The stage: four corners and a cross where grid lines would meet. */
.canvas.studio .world.scaled { border-radius: 0; background: var(--ui-bg); }
.canvas .monitor-frame { box-shadow: none; --arm: calc(24px / var(--zoom, 1)); --hair: calc(1.4px / var(--zoom, 1)); color: var(--ui-fg-dim); background: ${corners
	.flatMap((at) => [
		`linear-gradient(currentcolor 0 0) ${at} / var(--arm) var(--hair)`,
		`linear-gradient(currentcolor 0 0) ${at} / var(--hair) var(--arm)`
	])
	.join(', ')}; background-repeat: no-repeat; }
.canvas.studio .stage-grid { display: block; }
.canvas .grid-cell { border: 0; color: rgb(var(--ui-accent-rgb)); background: ${corners
	.flatMap((at) => [
		`linear-gradient(currentcolor 0 0) ${at} / 8px 1px`,
		`linear-gradient(currentcolor 0 0) ${at} / 1px 8px`
	])
	.join(', ')}; background-repeat: no-repeat; }

/* Studio: nothing is filled. Amber (the accent) marks what is chosen. */
.st { --st-radius: 0px; }
.st .st-action[data-tone='primary'] { border-radius: 0; color: var(--ui-accent-fg); background: ${DOTS}, ${LINES}; background-color: color-mix(in srgb, currentcolor 9%, transparent); background-repeat: no-repeat; filter: drop-shadow(0 0 var(--scope-glow) color-mix(in srgb, currentcolor 60%, transparent)); }
.st .st-switch { border: var(--scope-line) solid var(--ui-control-line); border-radius: 0; background: transparent; }
.st .st-switch::after { top: 5px; left: 5px; width: 6px; height: 6px; background: var(--ui-fg-dim); }
.st .st-switch:checked { border-color: rgb(var(--ui-accent-rgb)); background: rgba(var(--ui-accent-rgb), 0.09); }
.st .st-switch:checked::after { left: 19px; background: rgb(var(--ui-accent-rgb)); box-shadow: 0 0 var(--scope-glow) rgb(var(--ui-accent-rgb)); }
.st-item[data-on='true'], .st-item[data-quiet='true'][data-on='true'] { color: var(--ui-accent-fg); }
.st-dialog, .st-float { border: var(--scope-line) solid var(--ui-control-line); border-radius: 0; background: var(--ui-bg); }
:is(.st .st-action, .st-item, .st .st-input, .st .st-switch, .st-item-actions) { transition: color var(--scope-fade), background-color var(--scope-fade), border-color var(--scope-fade), opacity var(--scope-fade); }
:is(.st .st-action, .st-item, .st .st-input, .st .st-switch):is(:hover, :focus, :checked, [data-on='true']), .st-item:is(:hover, :focus-within, [data-on='true']) > .st-item-actions { transition-duration: 0s; }`;
