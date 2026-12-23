// The rules behind the "Minimal" built-in themes: what a colour token alone can't say (bar thickness,
// pixel segments, which graphics to drop). They target the stable np-* / data-part hooks like any
// user theme does. Pure strings, no url()/@import.
// The bars drawn inside a larger widget, next to a number that already states the value.
const INNER_BARS = '.gpu-util-bar, .disk-bar, .np-gauge-linear .linear-track';
// A labelled Bar prints its text over the fill, so it keeps its full height.
const PLAIN_BAR = '.np-bar.horizontal:not(:has(.label))';
const PLAIN_VBAR = '.np-bar.vertical:not(:has(.label))';

// Numbers the base meters set in bold. Size already makes them stand out.
const READINGS =
	'.disk-label, .bat-pct, .nc-summary b, .nc-pub, .ping-value, .rb-count, .sm-time, .tp-value, .wf-ssid, .np-ai-usage :is(strong, b)';
// The one big number in a widget. Its size is emphasis enough.
const FIGURES = '.gpu-util-val, .aq-value, .cd-value, .timer-time, .wx-temp-val';
const TITLES =
	'.ag-day, .cal-title, .cal-today .cal-number, .ms-row[data-active], .np-ticker-symbol';
// Captions the base meters print in capitals.
const CAPTIONS =
	'.label, .ag-title, .aq-title, .assistant-label, .as-title, .cal-wd, .cd-label, .gpu-name, .gpu-stat-label, .ms-title, .nc-title, .rss-title, .np-ticker-state, .timer-label, .tp-label, .transcribe-label, .wx-day-label';
// Controls outlined at full accent strength, and the states that fill them with it.
const CONTROLS =
	'.np-button, .np-ha-light, .np-ha-switch, .np-ha-scene, .np-ha-lock, .np-ha-fan, .ha-fan-osc, .ha-climate-btn, .ha-climate-fan, .hi-toggle, .hi-press, .hi-select, .hi-text';
const FILLED =
	'.np-ha-light.on, .np-ha-switch.on, .np-ha-lock.locked, .ha-fan-osc.on, .hi-toggle.on, .ha-climate-btn:hover';

// One quiet voice: sentence-case captions, medium-weight readings, faint outlines, and no faked bold
// where a face has a single weight. A labelled bar becomes a line under its text, because these styles
// fill bars in the text colour, which would hide the label.
//
// `W` plus `:where()` weighs the same as one scoped class (two classes): enough to beat the base
// meters, while a widget's own CSS, which comes later in the sheet, still wins.
const W = '[data-w][data-w]';
const QUIET = `[data-w] { font-synthesis: none; }
${W} :where(${CAPTIONS}, .state, .np-ticker-symbol) { letter-spacing: normal; text-transform: none; }
${W} :where(.np-ticker-state) { text-transform: capitalize; }
${W} :where(${READINGS}, ${TITLES}) { font-weight: 500; }
${W} :where(${FIGURES}) { font-weight: 400; }
${W} :where(.ag-title, .np-dashboard header, .np-tool-widget header strong) { font-size: var(--np-text-caption); line-height: var(--np-line-caption); font-weight: 400; color: var(--np-label); }
${W} :where(.disk-label, .ag-day) { color: var(--np-fg); }
:where([data-w]) .procwatch[data-state='running'] .pw-status { color: var(--np-label); }
${W} :where(.ag-when) { color: var(--np-label); }
${W} :where(.bat-text) { gap: 2px; }
${W} :where(.vol-mute) { justify-content: flex-start; padding-inline: 0; }
${W} :where(.np-dashboard input[type='checkbox']) { margin-inline-start: 0; }
${W} :where(.ms-row) { padding-inline: 6px; }
${W} :where([class*='np-ha-'] .label) { color: var(--np-label); opacity: 1; }
${W} :where(.np-ha-scene .label) { color: inherit; }
${W} :where(.np-dashboard, .np-tool-widget) :where(button, input) { border-color: var(--np-track); background: transparent; }
${W} :where(.np-ha-cover, .np-ha-input, .np-ha-binary, .np-ha-media, .np-tool-widget) { padding-inline: 0; }
${W} :where(.as-row) { padding-inline: 0; }
${W} :where(.wx-day) { align-items: flex-start; text-align: left; }
${W} :where(.wx-day-hilo) { gap: 3px; letter-spacing: -0.02em; }
${W} :where(${CONTROLS}) { border-color: var(--np-track); background: transparent; }
[data-w] :is(.ha-cover-btns, .ha-media-tx) button { border-color: var(--np-track); background: transparent; }
[data-w] :is(.ha-cover-btns, .ha-media-tx) button:hover { background: var(--np-accent); color: var(--ui-bg); }
${W} :where(${FILLED}) { background: var(--np-accent); color: var(--ui-bg); }
${W} :where(.np-ha-light.on, .np-ha-switch.on, .np-ha-lock.locked) :where(.label) { color: inherit; }
${W} :where(.ag-event, .stickynote, .note-area) { border-left-width: 1px; }
${W} :where(.np-text.rate) { letter-spacing: -0.03em; }
${W} :where(.wx-day-hilo) { flex-wrap: nowrap; }
:is(.np-bar, .np-bar .fill, ${INNER_BARS}) { border-radius: 0; }
.np-bar:has(.label) .label { justify-content: flex-start; align-items: flex-start; line-height: 1; }
.np-bar.horizontal:has(.label) { background: linear-gradient(var(--np-track) 0 0) bottom / 100% 2px no-repeat !important; }
.np-bar.horizontal:has(.label) .fill { top: auto; bottom: 0; height: 2px; }
.np-bar.vertical:has(.label) { background: linear-gradient(var(--np-track) 0 0) left / 2px 100% no-repeat !important; }
.np-bar.vertical:has(.label) .fill { width: 2px; }
.np-bar.vertical .label { padding-left: 6px; }
:root {
	--np-radius: 4px;
	--np-border: var(--np-track);
	--disk-warn: var(--np-danger);
	--cal-today-fg: var(--ui-bg);
	--cd-value-size: 1.55em;
	--as-row-bg: transparent;
	--as-row-hover: transparent;
	--as-active-bg: transparent;
	--note-bg: transparent;
	--note-radius: 0;
	--ms-row-bg: transparent;
	--ms-active-bg: var(--np-track);
	--ms-border: var(--np-track);
}`;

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
.np-gauge:not(.np-gauge-linear) .value { font-size: 32px; }
.np-gauge:not(.np-gauge-linear) .unit { baseline-shift: -0.42em; }`;

/** Readings in the display face, for a font whose small text is set in another one. */
export const READING_FONT_CSS = `${W} :where(${READINGS}, ${FIGURES}, .value, .np-ticker-price) { font-family: var(--np-font-display); }`;

const SEGMENTS = '#000 0 8px, transparent 8px 10px';

/** Segmented bars and larger numerals. The same for every Geist Pixel face: only the font differs. */
export const PIXEL_CSS = `${QUIET}
:root { --np-radius: 0px; --gpu-bar-h: 8px; --disk-bar-h: 8px; }
.np-gauge-linear:is([data-dir='ltr'], [data-dir='rtl']) .linear-track { height: 8px; }
.np-gauge-linear:is([data-dir='ttb'], [data-dir='btt']) .linear-track { width: 8px; }
[data-w] :is(.gpu-util-val, .disk-label, .value) { font-weight: 400; }
.gpu-util { align-items: center; }
:is(${PLAIN_BAR}, ${INNER_BARS}) { mask: repeating-linear-gradient(to right, ${SEGMENTS}); }
:is(${PLAIN_VBAR}, .np-gauge-linear:is([data-dir='ttb'], [data-dir='btt']) .linear-track) { mask: repeating-linear-gradient(to top, ${SEGMENTS}); }
.np-gauge:not(.np-gauge-linear) .value { font-size: 32px; }
.np-gauge:not(.np-gauge-linear) .unit { baseline-shift: -0.42em; }
.np-gauge .arc { stroke-width: 6px; }`;
