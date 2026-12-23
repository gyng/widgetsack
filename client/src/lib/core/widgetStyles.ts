// The rules behind the "Minimal" built-in themes: what a colour token alone can't say (bar thickness,
// pixel segments, which graphics to drop). They target the stable np-* / data-part hooks like any
// user theme does. Pure strings, no url()/@import.
import type { PixelVariant } from './bundledFonts';

// The bars drawn inside a larger widget, next to a number that already states the value.
const INNER_BARS = '.gpu-util-bar, .disk-bar, .np-gauge-linear .linear-track';
// A labelled Bar prints its text over the fill, so it keeps its full height.
const PLAIN_BAR = '.np-bar.horizontal:not(:has(.label))';
const PLAIN_VBAR = '.np-bar.vertical:not(:has(.label))';

// Untracked captions, square ends, and no faked bold where a face has a single weight. A labelled bar
// becomes a line under its text: these styles fill in the text colour, which would hide the label.
const QUIET = `[data-w] { font-synthesis: none; }
[data-w] :is(.gpu-name, .gpu-stat-label, .label) { letter-spacing: normal; }
[data-w] .gpu-name { text-transform: none; }
[data-w] :is(.gpu-util-val, .disk-label) { font-weight: 500; }
:is(${INNER_BARS}) { border-radius: 0; }
.np-bar:has(.label) .label { justify-content: flex-start; align-items: flex-start; line-height: 1; }
.np-bar.horizontal:has(.label) { background: linear-gradient(var(--np-track) 0 0) bottom / 100% 2px no-repeat !important; }
.np-bar.horizontal:has(.label) .fill { top: auto; bottom: 0; height: 2px; }
.np-bar.vertical:has(.label) { background: linear-gradient(var(--np-track) 0 0) left / 2px 100% no-repeat !important; }
.np-bar.vertical:has(.label) .fill { width: 2px; }
.np-bar.vertical .label { padding-left: 6px; }
:root { --np-radius: 0px; --disk-warn: var(--np-danger); }`;

/** Thin rules instead of filled bars and thick arcs. */
export const HAIRLINE_CSS = `${QUIET}
:root { --gpu-bar-h: 2px; --disk-bar-h: 2px; }
.np-gauge .arc { stroke-width: 2px; }
.np-gauge-linear:is([data-dir='ltr'], [data-dir='rtl']) .linear-track { height: 2px; }
.np-gauge-linear:is([data-dir='ttb'], [data-dir='btt']) .linear-track { width: 2px; }
${PLAIN_BAR} { clip-path: inset(calc(50% - 1px) 0); }
${PLAIN_VBAR} { clip-path: inset(0 calc(50% - 1px)); }`;

/** Numbers first: graphics that only repeat a visible number are dropped. A widget that IS a graphic
 * (a Bar, a Sparkline, a gauge with no number) stays, as a hairline. */
export const TYPE_CSS = `${HAIRLINE_CSS}
[data-w] :is(.value, .gpu-util-val) { font-weight: 300; }
:is(.gpu-util-bar, .disk-bar) { visibility: hidden; }
.np-gauge:has(.value) .arc, .np-gauge-linear:has(.value) .linear-track { display: none; }
.np-gauge:not(.np-gauge-linear) .value { font-size: 32px; }`;

// One repeating cell per variant, matching the shape its font is drawn with. The faces share their
// letterforms and only look different from about 50px up, so at widget sizes the bars carry the
// difference: the cells are as large as a compact bar allows.
const CELL: Record<PixelVariant, string> = {
	Square: 'repeating-linear-gradient(to right, #000 0 8px, transparent 8px 10px)',
	Grid: 'conic-gradient(from 90deg at 1px 1px, transparent 90deg, #000 0) 0 0 / 5px 5px',
	Circle: 'radial-gradient(circle, #000 4px, transparent 4.5px) 0 0 / 10px 10px',
	Triangle: 'conic-gradient(from 153.4deg at 50% 0, #000 53.2deg, transparent 0) 0 0 / 10px 10px',
	Line: 'repeating-linear-gradient(to bottom, #000 0 2px, transparent 2px 4px)'
};

/** Bars broken into the same cells as the chosen Geist Pixel face, with larger numerals. */
export function pixelCss(variant: PixelVariant): string {
	const vertical = CELL[variant].replace('to right', 'to top');
	return `${QUIET}
:root { --gpu-bar-h: 10px; --disk-bar-h: 10px; }
.np-gauge-linear:is([data-dir='ltr'], [data-dir='rtl']) .linear-track { height: 10px; }
.np-gauge-linear:is([data-dir='ttb'], [data-dir='btt']) .linear-track { width: 10px; }
[data-w] :is(.gpu-util-val, .disk-label, .value) { font-weight: 400; }
.gpu-util { align-items: center; }
:is(${PLAIN_BAR}, ${INNER_BARS}) { mask: ${CELL[variant]}; }
${PLAIN_VBAR} { mask: ${vertical}; }
.np-gauge:not(.np-gauge-linear) .value { font-size: 32px; }
.np-gauge .arc { stroke-width: 6px; }`;
}
