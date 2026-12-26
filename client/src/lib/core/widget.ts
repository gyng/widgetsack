// The standard widget API (Phase 8a). A widget TYPE is described by a framework-agnostic
// `WidgetMeta` (defaults + config schema + how it binds to a sensor); the React component
// is attached in the widgets layer (registry.tsx), keeping the metas framework-agnostic.
// Built-in meters register their metas here on load, so `createWidget` is pure + testable
// without the UI layer. Plugins add more via `registerMeta` (see widgets/registry.tsx
// `registerWidget`). Co-located vitest tests in widget.test.ts.

import { DATE_LOCALES } from './format';
import { sharedNameField } from './sharedSensors';
import type { WidgetInstance } from './layout';
import type { SensorValue } from './telemetry';
import { topProcessSensors } from './topProcess';
import { pingSensors } from './ping';
import { procWatchSensors } from './procWatch';
import { dashboardMetas } from './dashboardMetas';
import { aiUsageMeta } from './aiUsageMeta';
import { customHtmlMeta } from './customHtmlMeta';
import { LAUNCHER_META } from './launcher';
import { LYRICS_META } from './lyrics';
import { READINGS_META } from './readings';
import { SYSTEM_META } from './systemMeta';
import { VECTOR_META } from './vectorDisplay';
import { cityList, resolveZone } from './timeZones';

// A typed config field, so the inspector can render a real input instead of raw JSON. `help` is a
// one-line description surfaced in the inspector; `default` is the field's own reset value (falls
// back to the widget type's defaultConfig[key] when omitted) — together these make the config UI
// fully self-describing from the widget meta (item: "config should be ui driven").
//   • `details` — optional longer explanation, shown behind a "?" affordance (hover / click) so the
//     inline `help` can stay one short sentence.
//   • `group` — which Inspector sub-heading the field sits under. Ungrouped fields fall under the
//     first group that appears (see fieldGroups).
//   • `showWhen` — a pure predicate over the instance config; a field whose predicate returns false
//     is hidden (e.g. a "volume device" that only matters while the volume target is 'system').
export type FieldGroup = 'Data' | 'Appearance' | 'Behaviour';
export const FIELD_GROUP_ORDER: FieldGroup[] = ['Data', 'Appearance', 'Behaviour'];
type FieldMeta = {
	help?: string;
	details?: string;
	default?: unknown;
	group?: FieldGroup;
	showWhen?: (config: Record<string, unknown>) => boolean;
	/** What a text needs instead, or null when it is fine. An agent is told; a person sees it in the widget. */
	needs?: (value: string) => string | null;
};
export type ConfigField =
	| ({
			key: string;
			label: string;
			kind: 'number';
			min?: number;
			max?: number;
			step?: number;
	  } & FieldMeta)
	| ({ key: string; label: string; kind: 'text'; multiline?: boolean } & FieldMeta)
	| ({ key: string; label: string; kind: 'color' } & FieldMeta)
	| ({ key: string; label: string; kind: 'toggle' } & FieldMeta)
	// `catalog` names a runtime-populated option set (e.g. 'audioOutputs') the inspector fills from a
	// backend list; when set, `options` is the static fallback (usually empty).
	| ({
			key: string;
			label: string;
			kind: 'select';
			options: string[];
			optionLabels?: Partial<Record<string, string>>;
			catalog?: string;
	  } & FieldMeta)
	// A formula field (Phase: expressions). `result` is what the evaluated value coerces to — 'number'
	// for a numeric prop, 'text' for a string template. The evaluated value overrides the meter prop
	// named `target` (defaults to `key`), winning over the bound sensor + static config. See
	// lib/formula/* (sandboxed QuickJS) and lib/core/textTemplate.ts.
	| ({
			key: string;
			label: string;
			kind: 'expr';
			result: 'number' | 'text';
			target?: string;
	  } & FieldMeta)
	// A macro field: an ordered list of {domain, service, data?} action calls (core/macro.ts), edited
	// as rows in the inspector and run in sequence when the widget is pressed. The value is a
	// MacroAction[]; the side-effecting dispatch lives in widgets/stage/control.ts (domain 'macro').
	| ({ key: string; label: string; kind: 'macro' } & FieldMeta)
	// A monitor-sources field (the Monitor Switch widget): a friendly checklist of the chosen monitor's
	// detected DDC inputs — pick which to show and optionally rename each. The value is the same
	// `code=label` spec string `text` would hold (core/monitorInputs); the editor just builds it. The
	// inspector renders MonitorSourcesEditor (it detects inputs via a Tauri command — studio-only).
	| ({ key: string; label: string; kind: 'monitorSources' } & FieldMeta)
	// A place for the weather, found by name (core/weatherPlace.ts).
	| ({ key: string; label: string; kind: 'place' } & FieldMeta)
	// A picture for the tray or menu bar: an image data URL, or SVG code from an agent.
	| ({ key: string; label: string; kind: 'icon' } & FieldMeta)
	| ({ key: string; label: string; kind: 'usageProviders' } & FieldMeta)
	// Up to `max` sensors, stored as comma-separated ids (core/sensorList.ts `sensorList`).
	| ({ key: string; label: string; kind: 'sensors'; max: number } & FieldMeta)
	// The readings of a Readings widget (core/readings.ts).
	| ({ key: string; label: string; kind: 'readings' } & FieldMeta)
	// The items of an App Launcher (core/launcher.ts).
	| ({ key: string; label: string; kind: 'launcher' } & FieldMeta);

export type SensorKind = 'scalar' | 'series' | 'text' | 'json' | 'none';

export type ReadSensor = (id: string) => SensorValue | null;

export type WidgetMeta = {
	type: string;
	binds?: SensorKind; // what sensor kind it reads ('none' = self-sourcing)
	label?: string; // palette name
	// The group it is listed under (core/catalogGroups.ts).
	// Plugin widgets default to the plugin's name at registration (widgets/plugin.ts).
	category?: string;
	/** The widget it is another style of: the Add list puts it under that one's row. */
	styleOf?: string;
	/** The widget type to use instead. The palette files this one under Legacy; layouts keep it. */
	replacedBy?: string;
	description?: string; // one-line "what it is / what it's for" (palette tooltip + generated docs)
	defaultSensor?: string;
	defaultSize?: { w: number; h: number };
	defaultConfig?: Record<string, unknown>;
	defaultCss?: string; // seeded into a new instance's editable `css` (the default LOOK lives here,
	// not in the component, so it's fully restylable). The component ships structure only.
	configFields?: ConfigField[];
	// Config-driven multi-sensor binding: derive the NAMED sensor ids this type reads from an
	// instance's config (pure — data in, data out). The wiring layer (WidgetHost) subscribes to each
	// id and passes the meter a `sensors` prop (name → live SensorState), so multi-sensor meters
	// stay props-only (AGENTS.md §6) — e.g. the stock ticker maps `stocks.<symbol>.*` per field.
	sensors?: (
		config: Record<string, unknown>,
		size?: { w: number; h: number }
	) => Record<string, string>;
	// The same for formulas inside structured settings: name -> source. The meter gets their results as
	// a `formulas` prop. Top-level formula settings are `kind: 'expr'` fields instead.
	formulas?: (config: Record<string, unknown>) => Record<string, string>;
	// CSS-flow sizing hint. An 'intrinsic' meter has a natural CONTENT size (text — clock/text), so a
	// `basis:'content'` leaf shrink-wraps to its rendered content (e.g. a date "4" + month "JUNE" each
	// fit their text and sit adjacent). FILL meters (gauge/sparkline/analogclock: width:100% with no
	// intrinsic size) omit this so 'content' keeps their authored box instead of collapsing to 0.
	intrinsic?: boolean;
	// How tall the content is with this config. Changing a setting then changes the box with it.
	// `read` gives a sensor's current value, for content that depends on the machine.
	fitHeight?: (config: Record<string, unknown>, read?: ReadSensor) => number;
	interactive?: boolean; // catches clicks in passive mode (per-widget click-through)
};

// The Now Playing widget's ENTIRE stylesheet (layout + look), seeded into each new instance's
// editable `css` — the component itself is pure DOM (no <style>), so this is fully restylable.
// Scoped to the widget at injection (assembleStyles), so these selectors target the component's
// parts. The progress bar, timers and controls are display:none here (un-hide via css).
export const NOWPLAYING_DEFAULT_CSS = `.np-nowplaying {
	display: flex;
	flex-direction: column;
	gap: var(--np-gap, 4px);
	width: 100%;
	height: 100%;
	overflow: hidden;
	font-family: var(--np-font-display, 'Bahnschrift', 'Arial Narrow', sans-serif);
	color: var(--np-fg, rgb(255, 255, 255));
	/* Play/pause fade (ported from the original widget): dim when not playing, full on hover. */
	transition: opacity 0.2s ease-in;
}
.np-nowplaying[data-playing='false'] {
	opacity: 0.2;
}
.np-nowplaying[data-playing='false']:hover {
	opacity: 1;
}
/* Crossfade: album-art layers overlap in the stack; on a track change the new cover fades in over
   the previous one (removed once it has loaded), so a song change never flashes empty/black. */
.np-thumb-stack {
	position: relative;
	flex: 1 1 0;
	min-height: 0;
	width: 100%;
}
.np-thumb {
	position: absolute;
	inset: 0;
	width: 100%;
	height: 100%;
	object-fit: contain;
	/* Lines up with the text: against the left edge, and right above the title. */
	object-position: left bottom;
	/* Two independent fades: a snappy opacity crossfade (data-loaded) + a slower desaturate-to-grey
	   that marks the previous track's cover as stale the instant the song changes (data-leaving). */
	opacity: 0;
	filter: grayscale(0);
	transition: opacity 0.12s ease-out, filter 0.45s ease-out;
	will-change: opacity, filter;
}
.np-thumb[data-loaded='true'] {
	opacity: 1;
}
/* Song-change cue: the outgoing cover greys out (like the paused dim) — separate from, and slower
   than, the opacity crossfade — while the new track's cover fades in over it in full colour. */
.np-thumb[data-leaving='true'] {
	filter: grayscale(1);
}
.np-title,
.np-artist {
	flex: 0 0 auto;
	font-size: 52px;
	/* >1 so descenders (g, y, p) aren't clipped by the line's overflow:hidden (ellipsis). */
	line-height: 1.2;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}
/* Breathing room above the title (separating it from the album art) and below the artist
   (separating it from the widget's bottom edge). Themeable via the --np-*-gap vars. */
.np-title {
	margin-top: var(--np-title-gap, 8px);
}
.np-artist {
	margin-bottom: var(--np-artist-gap, 8px);
}
.np-progress,
.np-times,
.np-controls {
	display: none;
	flex: 0 0 auto;
}
.np-progress {
	height: 3px;
	background: var(--np-track, rgba(255, 255, 255, 0.15));
}
.np-progress-fill {
	height: 100%;
	background: var(--np-accent, rgb(119, 196, 211));
}
.np-times {
	justify-content: space-between;
}
.np-controls {
	gap: 8px;
}`;

const num = (
	key: string,
	label: string,
	extra: { min?: number; max?: number; step?: number } & FieldMeta = {}
): ConfigField => ({ key, label, kind: 'number', ...extra }) as ConfigField;
const text = (key: string, label: string, extra: FieldMeta = {}): ConfigField =>
	({ key, label, kind: 'text', ...extra }) as ConfigField;
const color = (key: string, label: string, extra: FieldMeta = {}): ConfigField =>
	({ key, label, kind: 'color', ...extra }) as ConfigField;
const expr = (
	key: string,
	label: string,
	result: 'number' | 'text',
	extra: { target?: string } & FieldMeta = {}
): ConfigField => ({ key, label, kind: 'expr', result, ...extra }) as ConfigField;

// Inspector sub-heading shorthands for the field tables below (see FieldGroup).
const DATA: FieldGroup = 'Data';
const LOOK: FieldGroup = 'Appearance';
const DO: FieldGroup = 'Behaviour';

/** Which output a widget listens to. */
const outputDevice: ConfigField = {
	key: 'device',
	label: 'output device',
	kind: 'select',
	options: [],
	catalog: 'audioOutputs',
	group: DATA,
	help: 'which sound output to listen to (blank = system default)'
};

// The built-in meters as data (reproduces the old createWidget switch exactly, so the
// default look/behaviour is unchanged). Components are attached in registry.ts. Every field
// carries a `group` + `help` (the docs check lints for missing help).
export const BUILTIN_METAS: WidgetMeta[] = [
	{
		type: 'command',
		label: 'CLI Command',
		category: 'Extras',
		description:
			'Run a configured shell command (PowerShell, or zsh on macOS) and show its output and exit status. Select Run to start. Execution stops after 30 seconds.',
		binds: 'none',
		interactive: true,
		defaultSize: { w: 360, h: 220 },
		defaultConfig: { label: 'CLI Command', command: '' },
		configFields: [
			text('label', 'title', { group: DATA, help: 'Header displayed above the output.' }),
			text('command', 'shell command', {
				group: DATA,
				help: 'Command or script to run when you press Run. Executes with your user permissions.'
			}),
			sharedNameField
		]
	},
	{
		type: 'gauge',
		description:
			'Show a numeric sensor as an arc, circle, bar, segmented gauge, or needle dial. The default range is 0–100%.',
		binds: 'scalar',
		label: 'Gauge',
		category: 'Basics',
		defaultSensor: 'cpu.total',
		defaultSize: { w: 110, h: 110 },
		defaultConfig: { label: 'CPU', unit: '%', min: 0, max: 100 },
		configFields: [
			text('label', 'label', { group: DATA, help: 'caption shown with the value' }),
			text('unit', 'unit', { group: DATA, help: 'suffix after the value, e.g. % or °C' }),
			num('min', 'min', { group: DATA, help: 'value mapped to an empty gauge' }),
			num('max', 'max', { group: DATA, help: 'value mapped to a full gauge' }),
			expr('value', 'value (formula)', 'number', {
				group: DATA,
				help: 'overrides the sensor, e.g. round(mem.used, 0) or cpu.total / 2'
			}),
			expr('minExpr', 'min (formula)', 'number', {
				group: DATA,
				target: 'min',
				help: 'a formula for the empty-gauge value (overrides min)'
			}),
			expr('maxExpr', 'max (formula)', 'number', {
				group: DATA,
				target: 'max',
				help: 'a formula for the full-gauge value (overrides max)'
			}),
			color('color', 'color', {
				group: LOOK,
				help: 'fill color of the arc (blank = theme accent)'
			}),
			color('track', 'track', { group: LOOK, help: 'color of the unfilled arc' }),
			{
				key: 'style',
				label: 'style',
				kind: 'select',
				options: ['arc', 'circle', 'linear', 'pips', 'needle'],
				default: 'arc',
				group: LOOK,
				help: 'arc ring (default), closed circle, linear bar, discrete pips, or analog needle dial'
			},
			{
				key: 'direction',
				label: 'direction',
				kind: 'select',
				options: ['arc', 'ltr', 'rtl', 'btt', 'ttb'],
				default: 'arc',
				group: LOOK,
				help: 'pips + linear styles only: arc keeps pips on the ring; ltr/rtl/btt/ttb lay the bar or pip row along an axis'
			},
			num('pips', 'pips', {
				min: 3,
				max: 40,
				step: 1,
				default: 10,
				group: LOOK,
				help: 'pips style only: number of segments'
			}),
			num('sweep', 'sweep (°)', {
				min: 90,
				max: 360,
				step: 15,
				default: 270,
				group: LOOK,
				help: 'arc/pips/needle styles: arc span in degrees (180 = semicircle); the gap stays centred at the bottom'
			})
		]
	},
	{
		type: 'bar',
		replacedBy: 'readings',
		description: 'Show one numeric sensor as a horizontal or vertical bar.',
		binds: 'scalar',
		label: 'Bar',
		category: 'Basics',
		defaultSensor: 'mem.used',
		defaultSize: { w: 140, h: 16 },
		defaultConfig: { min: 0, max: 100, label: 'MEM' },
		configFields: [
			text('label', 'label', { group: DATA, help: 'caption shown beside the bar' }),
			num('min', 'min', { group: DATA, help: 'value mapped to an empty bar' }),
			num('max', 'max', { group: DATA, help: 'value mapped to a full bar' }),
			expr('value', 'value (formula)', 'number', {
				group: DATA,
				help: 'overrides the sensor, e.g. clamp(cpu.total, 0, 100)'
			}),
			expr('minExpr', 'min (formula)', 'number', {
				group: DATA,
				target: 'min',
				help: 'a formula for the empty-bar value (overrides min)'
			}),
			expr('maxExpr', 'max (formula)', 'number', {
				group: DATA,
				target: 'max',
				help: 'a formula for the full-bar value (overrides max)'
			}),
			{
				key: 'orientation',
				label: 'orientation',
				kind: 'select',
				options: ['horizontal', 'vertical'],
				group: LOOK,
				help: 'fill direction'
			},
			color('color', 'color', { group: LOOK, help: 'fill color (blank = theme accent)' }),
			color('track', 'track', { group: LOOK, help: 'color of the unfilled track' })
		]
	},
	{
		type: 'sparkline',
		replacedBy: 'readings',
		description: 'Show sensor history as a line, area chart, or histogram.',
		binds: 'series',
		label: 'Sparkline',
		category: 'Basics',
		defaultSensor: 'cpu.total',
		defaultSize: { w: 140, h: 30 },
		defaultConfig: { seconds: 60, barGap: 0.2, axis: true, smooth: false, smoothDelay: 1.5 },
		configFields: [
			{
				key: 'smooth',
				label: 'Smooth charts',
				kind: 'toggle',
				group: LOOK,
				help: 'Play buffered recorded samples smoothly. Respects reduced motion; recorded values stay unchanged.'
			},
			num('smoothDelay', 'smooth delay (s)', {
				min: 1,
				max: 10,
				step: 0.5,
				group: LOOK,
				help: 'Playback delay for smooth charts. Buffers recorded samples so the right edge has known data. History duration stays unchanged.'
			}),
			num('seconds', 'history (s)', {
				min: 5,
				step: 5,
				group: DATA,
				help: 'seconds of history to show'
			}),
			color('color', 'color', { group: LOOK, help: 'line / bar color (blank = theme accent)' }),
			{
				key: 'fill',
				label: 'fill',
				kind: 'toggle',
				group: LOOK,
				help: 'fill the area under the line'
			},
			{
				key: 'histogram',
				label: 'histogram (bars)',
				kind: 'toggle',
				group: LOOK,
				help: 'draw bars instead of a line'
			},
			{
				key: 'axis',
				label: 'baseline axis',
				kind: 'toggle',
				group: LOOK,
				help: 'show a baseline axis line under the bars (histogram mode)'
			},
			num('barGap', 'bar gap', {
				min: 0,
				max: 0.9,
				step: 0.05,
				group: LOOK,
				help: 'gap between histogram bars, 0–0.9 of a slot (0 = touching)'
			}),
			num('lineWidth', 'line width', {
				min: 0.5,
				step: 0.5,
				group: LOOK,
				help: 'stroke thickness (line mode)'
			})
		]
	},
	{
		type: 'text',
		description:
			'Show a formatted sensor value with an optional label and inline history sparkline. Formats include percentages, rates, bytes, durations, and integers.',
		binds: 'scalar',
		label: 'Text',
		category: 'Basics',
		intrinsic: true, // text meter → basis:'content' shrink-wraps to the rendered value
		defaultSensor: 'net.down',
		defaultSize: { w: 100, h: 18 },
		defaultConfig: {
			format: 'rate',
			label: '↓',
			showSparkline: false,
			sparklineSeconds: 60,
			sparklineWidth: 40,
			sparklineStretch: false,
			sparklineSmooth: true,
			sparklineDelay: 1.5,
			sparklineScale: 'auto'
		},
		configFields: [
			text('label', 'label', { group: DATA, help: 'prefix shown before the value' }),
			text('format', 'format', {
				group: DATA,
				help: 'percent | rate (binary bytes/s) | rate-short (one decimal / three significant figures, e.g. 1.2M/s) | bytes | duration | integer; else raw'
			}),
			expr('value', 'value (formula)', 'text', {
				group: DATA,
				help: 'template: text + {expressions}, e.g. CPU {round(cpu.total)}% · {bytes(mem.used.bytes)}'
			}),
			color('color', 'color', {
				group: LOOK,
				help: 'text and inline graph color (blank = theme)'
			}),
			{
				key: 'showSparkline',
				label: 'show sparkline',
				kind: 'toggle',
				group: LOOK,
				help: 'Show the bound sensor history beside its current value.'
			},
			num('sparklineSeconds', 'sparkline seconds', {
				min: 5,
				max: 600,
				group: LOOK,
				help: 'History window for the inline graph, in seconds.'
			}),
			num('sparklineWidth', 'sparkline width', {
				min: 24,
				max: 160,
				step: 4,
				group: LOOK,
				help: 'Inline graph width in pixels.'
			}),
			{
				key: 'sparklineStretch',
				label: 'stretch sparkline',
				kind: 'toggle',
				group: LOOK,
				help: 'Expand the inline graph to fill the space beside the value instead of using a fixed width.'
			},
			{
				key: 'sparklineSmooth',
				label: 'smooth sparkline',
				kind: 'toggle',
				group: LOOK,
				help: 'Scroll recorded samples left between readings. Enabled by default; respects reduced motion.'
			},
			num('sparklineDelay', 'sparkline delay (s)', {
				min: 1,
				max: 10,
				step: 0.5,
				group: LOOK,
				help: 'Smooth playback delay. Buffers recorded data; does not shorten the selected history window.'
			}),
			{
				key: 'sparklineScale',
				label: 'sparkline scale',
				kind: 'select',
				options: ['auto', 'percent'],
				group: LOOK,
				help: 'Auto for rates and unbounded values; percent fixes the graph to 0–100 for percentage readings.'
			}
		]
	},
	{
		type: 'clock',
		description: 'Show the date and time using a configurable format.',
		binds: 'none',
		label: 'Clock',
		category: 'Time and tasks',
		intrinsic: true, // text meter → basis:'content' shrink-wraps to the rendered string
		defaultSize: { w: 160, h: 40 },
		defaultConfig: { format: 'HH:mm:ss' },
		configFields: [
			text('format', 'format', {
				group: DATA,
				help: 'moment-style tokens: YYYY MMMM MMM MM M dddd ddd DD D HH H hh h mm m ss s A a; literals in [brackets], e.g. HH:mm:ss or dddd D MMMM'
			}),
			{
				key: 'locale',
				label: 'locale',
				kind: 'select',
				options: DATE_LOCALES,
				group: DATA,
				help: 'language of months and days; auto follows widgetsack'
			},
			text('zone', 'city or time zone', {
				group: DATA,
				help: 'show the time somewhere else, e.g. Tokyo or Europe/Paris (blank = this computer)'
			}),
			text('label', 'label', { group: DATA, help: 'caption shown before the time' }),
			color('color', 'color', { group: LOOK, help: 'text color (blank = theme)' })
		]
	},
	{
		// Self-sourcing month calendar grid. binds:none; re-reads the date on a slow tick so "today"
		// stays current. The grid (first-day-of-week, continuous spill into next month) is pure
		// (core/calendar.ts); the meter just renders it.
		type: 'calendar',
		description:
			'Show a month calendar and highlight today. Choose the first weekday and whether to show dates from the next month.',
		binds: 'none',
		label: 'Calendar',
		category: 'Time and tasks',
		defaultSize: { w: 220, h: 200 },
		defaultConfig: {
			firstDay: 'Sunday',
			weekdayHeader: true,
			continuous: false,
			highlightToday: true,
			showTitle: true,
			locale: 'auto'
		},
		configFields: [
			{
				key: 'firstDay',
				label: 'first day of week',
				kind: 'select',
				options: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
				group: DATA,
				help: 'which weekday starts each row'
			},
			{
				key: 'locale',
				label: 'locale',
				kind: 'select',
				options: DATE_LOCALES,
				group: DATA,
				help: 'weekday / month names'
			},
			{
				key: 'weekdayHeader',
				label: 'weekday header',
				kind: 'toggle',
				group: LOOK,
				help: 'show the row of weekday names above the grid'
			},
			{
				key: 'continuous',
				label: 'continuous',
				kind: 'toggle',
				group: LOOK,
				help: 'spill dimmed days through the end of next month'
			},
			{
				key: 'highlightToday',
				label: 'highlight today',
				kind: 'toggle',
				group: LOOK,
				help: 'mark the current day with the accent color'
			},
			{
				key: 'showTitle',
				label: 'month title',
				kind: 'toggle',
				group: LOOK,
				help: 'show the month + year heading'
			},
			color('color', 'accent', {
				group: LOOK,
				help: 'today highlight color (blank = theme accent)'
			})
		]
	},
	{
		// Self-sourcing analog clock (classic face + hands). binds:none; ticks internally.
		type: 'analogclock',
		styleOf: 'clock',
		description: 'Show the time on an analog clock with hour, minute, and second hands.',
		binds: 'none',
		label: 'Analog Clock',
		category: 'Time and tasks',
		defaultSize: { w: 120, h: 120 },
		// Defaults to the minimal Enigma "Icon" look: ring + 3 hands, no ticks/numerals/cap, 1s tick.
		defaultConfig: {
			showSeconds: true,
			showTicks: false,
			showNumbers: false,
			showCap: false,
			lineWidth: 0,
			updateMs: 1000
		},
		configFields: [
			{
				key: 'showSeconds',
				label: 'second hand',
				kind: 'toggle',
				group: LOOK,
				help: 'show the sweeping second hand'
			},
			{
				key: 'showTicks',
				label: 'tick marks',
				kind: 'toggle',
				group: LOOK,
				help: 'show minute / hour tick marks around the ring'
			},
			{
				key: 'showNumbers',
				label: 'hour numbers',
				kind: 'toggle',
				group: LOOK,
				help: 'show the 12 hour numerals'
			},
			{
				key: 'showCap',
				label: 'centre cap',
				kind: 'toggle',
				group: LOOK,
				help: 'show a small disc where the hands meet'
			},
			text('zone', 'city or time zone', {
				group: DATA,
				help: 'show the time somewhere else, e.g. Tokyo or Europe/Paris (blank = this computer)'
			}),
			color('color', 'hands/ticks', { group: LOOK, help: 'hour + minute hands, ticks, ring' }),
			color('accent', 'second hand', { group: LOOK, help: 'second hand color' }),
			color('face', 'face', { group: LOOK, help: 'face fill (default transparent)' }),
			num('lineWidth', 'line thickness (px)', {
				min: 0,
				max: 6,
				step: 0.25,
				group: LOOK,
				help: 'ring and hand thickness in pixels; 0 scales with the dial size'
			}),
			num('updateMs', 'update (ms)', {
				min: 16,
				step: 50,
				group: DO,
				help: 'redraw interval; lower = smoother second hand, higher = lighter'
			})
		]
	},
	{
		type: 'worldclock',
		description: 'Show the time in several cities, and how far ahead or behind they are.',
		binds: 'none',
		label: 'World Clock',
		category: 'Time and tasks',
		defaultSize: { w: 240, h: 72 },
		defaultConfig: { places: 'London, New York, Tokyo', format: 'HH:mm', showOffset: true },
		fitHeight: (config) => Math.max(1, cityList(String(config.places ?? '')).length) * 24,
		configFields: [
			text('places', 'cities', {
				group: DATA,
				help: 'cities or time zones, separated by commas, e.g. London, New York, Asia/Tokyo',
				needs: (value) => {
					const unknown = cityList(value).filter((place) => !resolveZone(place));
					return unknown.length
						? `cities or time zones it knows; for ${unknown.join(', ')}, use a zone such as Asia/Tokyo`
						: null;
				}
			}),
			text('format', 'format', { group: DATA, help: 'HH:mm for 24 hours, h:mm A for 12 hours' }),
			{
				key: 'showOffset',
				label: 'time difference',
				kind: 'toggle',
				group: LOOK,
				help: 'show the day and the hours ahead or behind'
			}
		]
	},
	{
		// An action button: pressing it runs its `actions` macro (a sequence of {domain,service,data}
		// calls — HA services or media transport) in order. interactive:true so it catches clicks in
		// passive overlay mode (per-widget click-through). With no actions it's an inert label (also
		// the click-through canary). See core/macro.ts + widgets/stage/control.ts (domain 'macro').
		type: 'button',
		description:
			'Open an app, folder or website, control media, or run Home Assistant actions with a click.',
		binds: 'none',
		label: 'Button',
		category: 'Controls',
		defaultSize: { w: 90, h: 44 },
		defaultConfig: { label: 'Tap', actions: [], tray: false },
		interactive: true,
		configFields: [
			text('label', 'label', { group: DATA, help: 'text on the button' }),
			{
				key: 'actions',
				label: 'actions (macro)',
				kind: 'macro',
				group: DO,
				help: 'what a click does, in order. domain "open", service "target", data {"target": "https://…"} opens an app, folder or address; domain "media" is playpause, next or previous; anything else is a Home Assistant service (put entity_id in data)'
			},
			{
				key: 'tray',
				label: 'Show in the tray menu',
				kind: 'toggle',
				group: DO,
				help: "adds the button to the tray icon's right-click menu too (on a Mac, the menu bar icon)"
			}
		]
	},
	{
		// Self-sourcing CPU widget: reads cpu.total + cpu.core.* from the hub (binds:none). Toggles
		// between a combined gauge and a per-core sparkline grid (the classic System skin).
		type: 'cpu',
		description:
			'Show CPU usage as per-core charts or one combined gauge. Readings replaces this widget.',
		replacedBy: 'readings',
		binds: 'none',
		label: 'CPU',
		category: 'System',
		defaultSize: { w: 160, h: 90 },
		defaultConfig: {
			mode: 'cores',
			per: 'thread',
			cols: 8,
			seconds: 30,
			smooth: false,
			smoothDelay: 1.5
		},
		configFields: [
			{
				key: 'smooth',
				label: 'Smooth charts',
				kind: 'toggle',
				group: LOOK,
				help: 'Play buffered per-core samples smoothly; respects reduced motion.'
			},
			num('smoothDelay', 'smooth delay (s)', {
				min: 1,
				max: 10,
				step: 0.5,
				group: LOOK,
				help: 'Playback delay for smooth charts. Buffers recorded samples so the right edge has known data. History duration stays unchanged.'
			}),
			{
				key: 'mode',
				label: 'mode',
				kind: 'select',
				options: ['cores', 'combined'],
				group: DATA,
				help: 'per-core sparkline grid vs one combined gauge'
			},
			{
				key: 'per',
				label: 'one chart per',
				kind: 'select',
				options: ['thread', 'core'],
				group: DATA,
				showWhen: (config) => config.mode !== 'combined',
				help: 'chart every thread, or average the threads of each physical core'
			},
			num('seconds', 'history (s)', {
				min: 5,
				step: 5,
				group: DATA,
				help: 'seconds of history to show'
			}),
			text('label', 'label (combined)', { group: DATA, help: 'caption for the combined gauge' }),
			num('cols', 'cols (per-core grid)', {
				min: 1,
				group: LOOK,
				help: 'columns in the per-core grid (blank = 8; clamped to the core count)'
			}),
			{
				key: 'histogram',
				label: 'histogram (bars)',
				kind: 'toggle',
				group: LOOK,
				help: 'draw bars instead of lines'
			},
			num('lineWidth', 'core line width', {
				min: 0.5,
				step: 0.5,
				group: LOOK,
				help: 'per-core stroke thickness'
			}),
			color('color', 'color', { group: LOOK, help: 'line / gauge color (blank = theme accent)' })
		]
	},
	VECTOR_META,
	SYSTEM_META,
	READINGS_META,
	LAUNCHER_META,
	LYRICS_META,
	{
		// Battery indicator (laptops). Multi-sensor (binds:'none') — reads the battery.* family via the
		// `sensors` map; WidgetHost resolves it (useSensorMap) and passes a props-only `sensors` snapshot.
		// A desktop with no battery emits no battery.* samples, so it shows "—".
		type: 'battery',
		description:
			'Show battery charge and charging status or remaining time. A computer without a battery shows “—”.',
		binds: 'none',
		sensors: () => ({ percent: 'battery.percent', state: 'battery.state', time: 'battery.time' }),
		label: 'Battery',
		category: 'System',
		defaultSize: { w: 150, h: 44 },
		defaultConfig: { showStatus: true },
		configFields: [
			{
				key: 'showStatus',
				label: 'status line',
				kind: 'toggle',
				group: LOOK,
				help: 'show charging / time-remaining under the percent'
			},
			color('color', 'fill color', {
				group: LOOK,
				help: 'battery icon fill (blank = theme accent)'
			})
		]
	},
	{
		// GPU panel: card name + a prominent utilisation %, plus whatever NVML reports (temp / VRAM /
		// power / clock / fan). Multi-sensor (binds:'none') — reads the gpu.* family via the `sensors`
		// map. Cards without NVML report less (windows_gpu.rs).
		type: 'gpu',
		description:
			'Show GPU usage, memory and temperature. NVIDIA cards also report power, clock and fan speed.',
		binds: 'none',
		sensors: () => ({
			util: 'gpu.util',
			name: 'gpu.name',
			temp: 'gpu.temp',
			vramUsed: 'gpu.vram.used',
			vramTotal: 'gpu.vram.total',
			power: 'gpu.power',
			clock: 'gpu.clock.core',
			fan: 'gpu.fan'
		}),
		label: 'GPU',
		category: 'System',
		defaultSize: { w: 260, h: 144 },
		defaultConfig: { showName: true },
		configFields: [
			text('label', 'name override', { group: DATA, help: 'replace the detected card name' }),
			{
				key: 'showName',
				label: 'card name',
				kind: 'toggle',
				group: LOOK,
				help: 'show the GPU model header'
			},
			color('color', 'accent', { group: LOOK, help: 'utilisation color (blank = theme accent)' })
		]
	},
	{
		// Self-sourcing storage panel (binds:'none'): a usage bar per volume. Discovers the dynamic
		// `disk.<letter>.*` ids from the hub at runtime (like Cpu's per-core discovery) and signals the
		// demand-gated per-disk enumeration via a `disk._probe` sentinel. Capacity only — bind a
		// Sparkline to `disk.<letter>.read`/`.write` for I/O graphs.
		type: 'disks',
		description: 'Show used space for each detected drive. Nearly full drives show a warning.',
		binds: 'none',
		label: 'Disks',
		category: 'System',
		defaultSize: { w: 240, h: 80 },
		defaultConfig: { showBytes: true },
		configFields: [
			{
				key: 'showBytes',
				label: 'show used / total',
				kind: 'toggle',
				group: LOOK,
				help: 'append used/total bytes after the percent'
			},
			color('color', 'accent', { group: LOOK, help: 'usage bar color (blank = theme accent)' })
		]
	},
	{
		type: 'bluetooth',
		description:
			'Show the battery of Bluetooth headphones, mice, keyboards and controllers that report it.',
		binds: 'none',
		sensors: () => ({ devices: 'bluetooth.devices' }),
		label: 'Bluetooth Batteries',
		category: 'System',
		defaultSize: { w: 240, h: 72 },
		defaultConfig: { showAll: true },
		configFields: [
			{
				key: 'showAll',
				label: 'also when not connected',
				kind: 'toggle',
				group: DATA,
				help: 'keep showing a device that is not connected, dimmed, with the level it had last'
			},
			color('color', 'accent', { group: LOOK, help: 'bar color (blank = theme accent)' })
		]
	},
	{
		// The busiest process by CPU / RAM / disk I/O / GPU VRAM — "what's eating my machine".
		// Multi-sensor (binds:'none'): the `sensors` map derives proc.<by>.top.{name,value} from the
		// chosen metric. The backend only samples a metric while its widget is mounted (per-metric
		// demand gating), and GPU additionally needs NVML — no metric is paid for unless shown.
		type: 'topproc',
		description:
			'Show the process with the highest CPU, memory, disk activity, or GPU memory usage.',
		binds: 'none',
		sensors: (config) => topProcessSensors(String(config.by ?? 'cpu')),
		label: 'Top Process',
		category: 'System',
		defaultSize: { w: 200, h: 44 },
		defaultConfig: { by: 'cpu' },
		configFields: [
			{
				key: 'by',
				label: 'rank by',
				kind: 'select',
				options: ['cpu', 'mem', 'disk', 'gpu'],
				group: DATA,
				help: 'CPU %, RAM, disk I/O, or GPU VRAM (GPU needs an NVIDIA card)'
			},
			text('label', 'label', { group: DATA, help: 'header (defaults to "Top CPU" etc.)' }),
			color('color', 'accent', { group: LOOK, help: 'value color (blank = theme accent)' })
		]
	},
	{
		// Watch ONE process by name (binds:'none', multi-sensor): running state + its CPU%/RAM (summed
		// across all instances). The `sensors` map binds proc.watch.<name>.* from config.name; the
		// backend only samples a watched name while its widget is mounted (per-name demand gating).
		type: 'procwatch',
		description:
			'Show whether a named process is running. Combine CPU and memory usage across its instances.',
		binds: 'none',
		sensors: (config) => procWatchSensors(String(config.name ?? 'chrome.exe')),
		label: 'Process Watcher',
		category: 'Extras',
		defaultSize: { w: 200, h: 44 },
		defaultConfig: { name: 'chrome.exe' },
		configFields: [
			text('name', 'process', {
				group: DATA,
				help: 'executable name, e.g. chrome.exe, obs64.exe, Spotify.exe'
			}),
			text('label', 'label', {
				group: DATA,
				help: 'override the shown name (defaults to the process)'
			}),
			color('color', 'accent', { group: LOOK, help: 'running-state color (blank = theme accent)' })
		]
	},
	{
		// Self-sourcing network-connections panel (binds:'none'): per-process active connections +
		// listening ports + how many go to PUBLIC remotes — security peace of mind. Subscribes to the
		// `net.conn.list` JSON sensor (which demand-gates the backend GetExtendedTcpTable snapshot) and
		// reads the net.conn.* totals. Observability, not an IDS.
		type: 'netconn',
		description:
			'Show network connections by process. Include established connections, listening connections, and connections to public IP addresses.',
		binds: 'none',
		label: 'Connections',
		category: 'Network',
		defaultSize: { w: 240, h: 150 },
		defaultConfig: { showListening: false, maxRows: 8 },
		configFields: [
			{
				key: 'showListening',
				label: 'show listeners',
				kind: 'toggle',
				group: DATA,
				help: 'include processes that are only LISTENing (accepting inbound), not just active talkers'
			},
			num('maxRows', 'max rows', {
				min: 1,
				max: 20,
				step: 1,
				group: DATA,
				help: 'how many processes to list (busiest — most public — first)'
			}),
			color('color', 'accent', {
				group: LOOK,
				help: 'header / count color (blank = theme accent)'
			})
		]
	},
	{
		// Ping / "is my internet up?" (binds:'none', multi-sensor): the `sensors` map binds
		// net.ping.<host>.{ms,up} from config.host. Subscribing tells the backend poller which host to
		// ICMP-ping (demand gate), so nothing pings until this widget is mounted.
		type: 'ping',
		description:
			'Check whether a host responds to ping and show its round-trip time. The default host is 1.1.1.1.',
		binds: 'none',
		sensors: (config) => pingSensors(String(config.host ?? '1.1.1.1')),
		label: 'Ping',
		category: 'Network',
		intrinsic: true,
		defaultSize: { w: 150, h: 24 },
		defaultConfig: { host: '1.1.1.1', slowMs: 150 },
		configFields: [
			text('host', 'host', {
				group: DATA,
				help: 'IP or hostname to ping, e.g. 1.1.1.1 or cloudflare.com'
			}),
			text('label', 'label', {
				group: DATA,
				help: 'override the shown name (defaults to the host)'
			}),
			color('color', 'accent', { group: LOOK, help: 'up-state color (blank = theme accent)' }),
			num('slowMs', 'slow threshold (ms)', {
				min: 1,
				step: 10,
				group: DO,
				help: 'latency at/above this is shown as "slow" (amber)'
			})
		]
	},
	{
		// Wi-Fi link detail (binds:'none', multi-sensor): SSID + signal bars + band/channel/PHY/rate.
		// The `sensors` map binds the fixed net.wifi.* ids (gated — the backend only opens the WLAN
		// handle when this is mounted). Not on Wi-Fi → "Not connected".
		type: 'wifi',
		description:
			'Show the Wi-Fi network name, signal strength, and connection details. The widget shows “Not connected” when Wi-Fi is disconnected.',
		binds: 'none',
		sensors: () => ({
			ssid: 'net.wifi.ssid',
			signal: 'net.wifi.signal',
			rssi: 'net.wifi.rssi',
			rx: 'net.wifi.rx',
			tx: 'net.wifi.tx',
			band: 'net.wifi.band',
			channel: 'net.wifi.channel',
			phy: 'net.wifi.phy'
		}),
		label: 'Wi-Fi',
		category: 'Network',
		defaultSize: { w: 200, h: 76 },
		defaultConfig: { showDetail: true },
		configFields: [
			{
				key: 'showDetail',
				label: 'detail line',
				kind: 'toggle',
				group: LOOK,
				help: 'show band / channel / generation / RSSI / link rate under the SSID'
			},
			color('color', 'accent', { group: LOOK, help: 'signal bars color (blank = theme accent)' })
		]
	},
	{
		// Self-sourcing audio spectrum (binds:'none'): WASAPI loopback → real FFT in Rust, streamed
		// over a Channel and drawn on a <canvas>. The display bar count is independent of the capture
		// band count (the meter groups bands down), so changing it never reconfigures capture.
		type: 'spectrum',
		description:
			'Draw what the computer plays as bars, a line, a ring, a waveform or a scrolling spectrogram.',
		binds: 'none',
		label: 'Spectrum',
		category: 'Sound and media',
		defaultSize: { w: 220, h: 90 },
		defaultConfig: {
			mode: 'bars',
			bars: 48,
			gap: 0.15,
			device: '',
			scale: 'log',
			pips: false,
			autoLevel: true
		},
		configFields: [
			{
				key: 'device',
				label: 'output device',
				kind: 'select',
				options: [],
				catalog: 'audioOutputs',
				group: DATA,
				help: 'which audio output to visualise (blank = system default)'
			},
			{
				key: 'scale',
				label: 'frequency scale',
				kind: 'select',
				options: ['log', 'linear'],
				group: DATA,
				help: 'log spreads the low frequencies (musical, default); linear is even Hz/bar'
			},
			{
				key: 'mode',
				label: 'mode',
				kind: 'select',
				options: ['bars', 'mirror', 'line', 'ring', 'wave', 'spectrogram'],
				group: LOOK,
				help: 'mirror grows from the middle; wave is the sound itself; spectrogram scrolls'
			},
			{
				key: 'autoLevel',
				label: 'auto level',
				kind: 'toggle',
				group: LOOK,
				help: 'fill the height however quietly the music plays'
			},
			{
				key: 'peaks',
				label: 'peak caps',
				kind: 'toggle',
				group: LOOK,
				showWhen: (config) => ['bars', 'mirror'].includes(String(config.mode ?? 'bars')),
				help: 'a cap stays for a moment where each bar was'
			},
			{
				key: 'pips',
				label: 'frequency pips',
				kind: 'toggle',
				group: LOOK,
				help: 'gridline markers at 100 Hz / 1 kHz / 10 kHz'
			},
			num('bars', 'bars', {
				min: 8,
				max: 128,
				step: 1,
				group: LOOK,
				help: 'number of frequency bars'
			}),
			num('gap', 'bar gap', {
				min: 0,
				max: 0.9,
				step: 0.05,
				group: LOOK,
				help: 'spacing between bars (0..1)'
			}),
			color('color', 'color', {
				group: LOOK,
				help: 'blank = theme accent; the spectrogram has its own colors'
			})
		]
	},
	{
		type: 'tempo',
		description:
			'Show the tempo and key of the music that is playing, with a dot that beats along.',
		binds: 'none',
		label: 'BPM and Key',
		category: 'Sound and media',
		defaultSize: { w: 150, h: 60 },
		defaultConfig: { device: '', showKey: true },
		configFields: [
			outputDevice,
			{
				key: 'showKey',
				label: 'show key',
				kind: 'toggle',
				group: LOOK,
				help: 'such as A minor; it takes about 5 seconds of music to appear'
			},
			color('color', 'accent', { group: LOOK, help: 'beat color (blank = theme accent)' })
		]
	},
	{
		type: 'pitch',
		description:
			'Show the note that is playing and how far off it is, like a tuner. Works for one voice or instrument at a time.',
		binds: 'none',
		label: 'Note and Pitch',
		category: 'Sound and media',
		defaultSize: { w: 180, h: 80 },
		defaultConfig: { device: '', a4: 440, showHz: true },
		configFields: [
			outputDevice,
			num('a4', 'A4 in Hz', {
				min: 400,
				max: 480,
				step: 1,
				group: DATA,
				default: 440,
				help: 'what the instrument is tuned to; almost always 440'
			}),
			{
				key: 'showHz',
				label: 'show Hz and cents',
				kind: 'toggle',
				group: LOOK,
				help: '100 cents are a semitone'
			}
		]
	},
	{
		type: 'levels',
		description: 'Show how loud the left and right channel are, with the recent peak.',
		binds: 'none',
		label: 'Level Meter',
		category: 'Sound and media',
		defaultSize: { w: 220, h: 32 },
		defaultConfig: { device: '', vertical: false, showDb: false },
		configFields: [
			outputDevice,
			{
				key: 'vertical',
				label: 'vertical',
				kind: 'toggle',
				group: LOOK,
				help: 'bars that stand up instead of lying down'
			},
			{
				key: 'showDb',
				label: 'show dB',
				kind: 'toggle',
				group: LOOK,
				help: 'marks from -48 to 0 dB; 0 is as loud as it can be'
			},
			color('color', 'accent', { group: LOOK, help: 'bar color (blank = theme accent)' })
		]
	},
	{
		// Embedded web page (binds:'none'; no sensor). interactive:true makes the TYPE eligible for
		// passive click-through; the per-instance `interact` config then decides whether it actually
		// catches clicks or passes them through to the desktop (see meters/Iframe.tsx). Suited to
		// self-hosted dashboards (Home Assistant, Grafana) — many public sites refuse framing.
		type: 'iframe',
		description: 'Show a web page in a frame. Enable interaction to use its controls.',
		binds: 'none',
		label: 'Web Frame',
		category: 'Extras',
		defaultSize: { w: 320, h: 240 },
		interactive: true,
		defaultConfig: {
			url: '',
			refresh: 0,
			scroll: false,
			interact: false,
			sandbox: true,
			referrerPolicy: 'no-referrer',
			title: '',
			timeoutMs: 6000
		},
		configFields: [
			text('url', 'url', {
				group: DATA,
				help: 'bare domains get https://; only https:// loads (the CSP blocks plain http://); javascript:/data: are rejected'
			}),
			text('title', 'title', {
				group: DATA,
				help: 'accessible label for the frame (screen readers / tooltip)'
			}),
			num('refresh', 'refresh (s)', {
				min: 0,
				max: 3600,
				step: 5,
				group: DO,
				help: 'auto-reload interval in seconds (0 = never); reloads cost CPU/network'
			}),
			{
				key: 'scroll',
				label: 'scroll',
				kind: 'toggle',
				group: DO,
				help: 'allow scrolling inside the frame'
			},
			{
				key: 'interact',
				label: 'interactive',
				kind: 'toggle',
				group: DO,
				help: 'off: clicks pass through to the desktop; on: the frame catches clicks (passive overlay only — dragging always works in edit mode)'
			},
			{
				key: 'sandbox',
				label: 'sandbox',
				kind: 'toggle',
				group: DO,
				help: 'recommended: isolates the page (scripts only, no parent/popups/top-nav)',
				details:
					'Turn off only for a trusted page needing same-origin features (e.g. a Home Assistant login).'
			},
			{
				key: 'referrerPolicy',
				label: 'referrer',
				kind: 'select',
				options: ['no-referrer', 'origin', 'same-origin'],
				group: DO,
				help: 'what Referer the embedded page sees (no-referrer leaks nothing)'
			},
			num('timeoutMs', 'blocked timeout (ms)', {
				min: 1000,
				max: 30000,
				step: 500,
				group: DO,
				help: "how long to wait for a load before showing a 'blocked or unreachable' hint"
			})
		]
	},
	{
		// A landing zone: a screen region foreign app windows snap into. Drawn/sized on the canvas
		// like any widget, but it RENDERS NOTHING on the live overlay (an outline + tag only while
		// editing) — the overlay's DragSnapLayer reads zone widgets to highlight + snap. The optional
		// match rule (matchExe/Class/Title) drives on-demand auto-arrange (core/arrange.ts).
		type: 'zone',
		description:
			'Define an area for application windows. Hold Shift while dragging a window into it to snap. The zone is hidden on the overlay.',
		binds: 'none',
		label: 'Zone',
		category: 'Extras',
		defaultSize: { w: 600, h: 400 },
		defaultConfig: { matchExe: '', matchClass: '', matchTitle: '' },
		configFields: [
			text('matchExe', 'match: exe', {
				group: DO,
				help: 'auto-arrange: snap a window of this exe here, e.g. Spotify.exe (blank = drag-only)'
			}),
			text('matchClass', 'match: class', {
				group: DO,
				help: 'optional window-class glob refiner, e.g. Chrome_WidgetWin_1'
			}),
			text('matchTitle', 'match: title', {
				group: DO,
				help: 'optional title glob refiner, e.g. *Gmail*'
			})
		]
	},
	{
		// Audio output switcher (binds:'none', interactive): lists the system's render endpoints and
		// switches the default on tap. Bespoke wiring lives in AudioSwitcherHost (Tauri commands), so the
		// meter stays props-only. interactive:true so the rows catch clicks on the passive overlay.
		type: 'audioswitch',
		description:
			'Select the default audio output device. The widget lists available devices and marks the active one.',
		binds: 'none',
		interactive: true,
		label: 'Audio Switcher',
		category: 'Sound and media',
		defaultSize: { w: 200, h: 120 },
		defaultConfig: {},
		configFields: [
			color('color', 'accent', { group: LOOK, help: 'active-device color (blank = theme accent)' })
		]
	},
	{
		// Recycle Bin (binds:'none', multi-sensor): item count + total size, with a "full" cue. The
		// `sensors` map binds recyclebin.{items,bytes} (gated — the backend only queries the shell when
		// this is mounted).
		type: 'recyclebin',
		description: 'Show the Recycle Bin item count and size. Set a size threshold for a warning.',
		binds: 'none',
		sensors: () => ({ items: 'recyclebin.items', bytes: 'recyclebin.bytes' }),
		label: 'Recycle Bin',
		category: 'Extras',
		defaultSize: { w: 150, h: 48 },
		defaultConfig: { warnGb: 0 },
		configFields: [
			color('color', 'accent', { group: LOOK, help: 'icon color (blank = theme accent)' }),
			num('warnGb', 'warn at (GB)', {
				min: 0,
				step: 1,
				group: DO,
				help: 'highlight when the bin reaches this many GB (0 = never)'
			})
		]
	},
	{
		// System master volume (binds:'none', interactive): a mute toggle + level slider. Bespoke wiring
		// lives in VolumeHost (Core Audio commands); the meter is props-only. interactive:true so the
		// slider/button work on the passive overlay.
		type: 'volume',
		description: 'Adjust or mute the default audio output device.',
		binds: 'none',
		interactive: true,
		label: 'Volume',
		category: 'Sound and media',
		defaultSize: { w: 190, h: 36 },
		defaultConfig: {},
		configFields: [
			color('color', 'accent', { group: LOOK, help: 'slider color (blank = theme accent)' })
		]
	},
	{
		// Keep awake (binds:'none', interactive): one switch. The app holds the request (awake.rs), so it
		// lasts while no widget is on screen. Wiring in KeepAwakeHost.
		type: 'keepawake',
		description:
			'Stop the computer from falling asleep, until you turn it off or for a set time. It is also in the tray menu, or on a Mac in the menu bar.',
		binds: 'none',
		interactive: true,
		label: 'Keep awake',
		category: 'Controls',
		defaultSize: { w: 190, h: 36 },
		defaultConfig: {
			label: 'Keep awake',
			minutes: 0,
			screen: true,
			tray: true,
			trayIcon: false,
			iconOn: '',
			iconOff: '',
			color: ''
		},
		configFields: [
			text('label', 'label', { group: DATA, help: 'its name here and in the tray menu' }),
			num('minutes', 'turn off after (minutes)', {
				min: 0,
				max: 10080,
				step: 15,
				group: DO,
				help: '0 keeps it on until you turn it off or quit widgetsack'
			}),
			{
				key: 'screen',
				label: 'Keep the screen on',
				kind: 'toggle',
				group: DO,
				help: 'off: the screen may turn off while the computer stays awake'
			},
			{
				key: 'tray',
				label: 'Show in the tray menu',
				kind: 'toggle',
				group: DO,
				help: "adds the switch to the tray icon's right-click menu too (on a Mac, the menu bar icon)"
			},
			{
				key: 'trayIcon',
				label: 'Its own tray icon',
				kind: 'toggle',
				group: DO,
				help: 'adds a cup to the tray (on a Mac, the menu bar); click it to turn this on or off'
			},
			...[
				{ key: 'iconOn', label: 'icon while on' },
				{ key: 'iconOff', label: 'icon while off' }
			].map((icon) => ({
				...icon,
				kind: 'icon' as const,
				group: DO,
				help: 'your own picture, or SVG code from an agent (blank = a cup); a Mac tints one-color shapes, Windows shows it as it is',
				showWhen: (config: Record<string, unknown>) => !!config.trayIcon
			})),
			color('color', 'accent', { group: LOOK, help: 'color while on (blank = theme accent)' })
		]
	},
	{
		// Image (binds:'none'): a static picture from a URL or the wallpapers/ folder. Bespoke wiring
		// (resolving a filename → asset URL) lives in ImageHost; the meter draws the <img>.
		type: 'image',
		description:
			'Show an image from an HTTPS URL, data URL, or file in the wallpapers folder, or every picture in that folder in turn.',
		binds: 'none',
		label: 'Image',
		category: 'Basics',
		defaultSize: { w: 200, h: 150 },
		defaultConfig: { src: '', fit: 'contain', alt: '' },
		configFields: [
			text('src', 'source', {
				group: DATA,
				help: 'an image URL (https:// or data:), or a filename in your wallpapers folder'
			}),
			{
				key: 'slideshow',
				label: 'slideshow',
				kind: 'toggle',
				group: DATA,
				help: 'show the pictures of your wallpapers folder in turn, instead of the source'
			},
			num('every', 'seconds per picture', {
				min: 3,
				max: 86400,
				group: DATA,
				default: 30,
				showWhen: (config) => !!config.slideshow,
				help: 'how long each picture of the slideshow stays'
			}),
			{
				key: 'shuffle',
				label: 'shuffle',
				kind: 'toggle',
				group: DATA,
				showWhen: (config) => !!config.slideshow,
				help: 'show the pictures in a random order'
			},
			text('alt', 'alt text', { group: DATA, help: 'accessible description (screen readers)' }),
			{
				key: 'fit',
				label: 'fit',
				kind: 'select',
				options: ['contain', 'cover', 'fill', 'none'],
				group: LOOK,
				help: 'how the image fills the box (contain = whole image, cover = fill + crop)'
			}
		]
	},
	{
		// Sticky Note / scratchpad (binds:'none', interactive): an editable textarea persisted in
		// localStorage by widget id (survives restarts, syncs studio↔overlay). Read-only in edit mode so
		// the widget stays draggable; type on the live overlay.
		type: 'note',
		description: 'Enter a note on the overlay. The widget keeps the text across restarts.',
		binds: 'none',
		interactive: true,
		label: 'Sticky Note',
		category: 'Time and tasks',
		defaultSize: { w: 200, h: 140 },
		defaultConfig: { placeholder: 'Notes…' },
		configFields: [
			text('placeholder', 'placeholder', { group: DATA, help: 'shown when the note is empty' }),
			color('color', 'accent', { group: LOOK, help: 'the note’s left edge accent' })
		]
	},
	{
		// Spacer: an invisible, space-occupying widget — pure whitespace in a flow/grid that pushes its
		// neighbours apart. binds:none, no sensor, no config; shown only as a faint outline while editing.
		type: 'spacer',
		description: 'Reserve empty space between widgets. Studio shows an outline while editing.',
		binds: 'none',
		label: 'Spacer',
		category: 'Extras',
		defaultSize: { w: 60, h: 40 }
	},
	{
		// Countdown: counts down to a TARGET DATE ("days until X"), or runs an auto-cycling Pomodoro
		// rhythm. Self-sourcing (ticks on the wall clock); distinct from Timer (which is manual
		// start/pause). No controls — it just reflects the clock.
		type: 'countdown',
		description:
			'Count down to a date and time, or alternate Pomodoro work and break periods. Use Timer if you need start and pause controls.',
		binds: 'none',
		label: 'Countdown',
		category: 'Time and tasks',
		intrinsic: true,
		defaultSize: { w: 170, h: 80 },
		defaultConfig: {
			mode: 'event',
			target: '',
			format: 'auto',
			countUp: false,
			workMin: 25,
			breakMin: 5,
			label: ''
		},
		configFields: [
			{
				key: 'mode',
				label: 'mode',
				kind: 'select',
				options: ['event', 'pomodoro'],
				group: DATA,
				help: 'count down to a date, or run a repeating work/break rhythm'
			},
			text('target', 'target date', {
				group: DATA,
				help: 'event mode: a date/time, e.g. 2026-12-31 or 2026-12-31T18:00'
			}),
			num('workMin', 'work (min)', { min: 1, step: 1, group: DATA, help: 'pomodoro work length' }),
			num('breakMin', 'break (min)', {
				min: 1,
				step: 1,
				group: DATA,
				help: 'pomodoro break length'
			}),
			text('label', 'label', { group: DATA, help: 'caption above the remaining time' }),
			{
				key: 'format',
				label: 'format',
				kind: 'select',
				options: ['auto', 'dhms', 'hms', 'ms'],
				group: LOOK,
				help: 'event display: auto trims units; dhms/hms/ms are fixed'
			},
			color('color', 'color', { group: LOOK, help: 'text color (blank = theme)' }),
			{
				key: 'countUp',
				label: 'count up after',
				kind: 'toggle',
				group: DO,
				help: 'event mode: once the target passes, count the time elapsed since (instead of stopping at 0)'
			}
		]
	},
	{
		// Timer: a countdown timer or stopwatch with start/pause/reset. Self-sourcing (drives its own
		// tick) + interactive so the controls catch clicks on the passive overlay.
		type: 'timer',
		description:
			'Use a countdown timer or stopwatch with start, pause, and reset controls. Drag the dial to set up to 60 minutes. Release to start.',
		binds: 'none',
		interactive: true,
		label: 'Timer',
		category: 'Time and tasks',
		defaultSize: { w: 160, h: 96 },
		defaultConfig: {
			sound: true,
			mode: 'countdown',
			style: 'digital',
			duration: 300,
			format: 'auto',
			loop: false,
			label: '',
			color: ''
		},
		configFields: [
			{
				key: 'mode',
				label: 'mode',
				kind: 'select',
				options: ['countdown', 'stopwatch'],
				group: DATA,
				help: 'count down from a duration, or up from zero'
			},
			num('duration', 'duration (s)', { min: 0, group: DATA, help: 'countdown length in seconds' }),
			text('label', 'label', { group: DATA, help: 'header text' }),
			{
				key: 'style',
				label: 'style',
				kind: 'select',
				options: ['digital', 'dial'],
				group: LOOK,
				help: 'Dial: drag to set 0–60 minutes; release to start. Countdown only. Use a taller widget (about 220 × 280).'
			},
			{
				key: 'format',
				label: 'format',
				kind: 'select',
				options: ['auto', 'mm:ss', 'hh:mm:ss', 'ss'],
				group: LOOK,
				help: 'time display format'
			},
			color('color', 'color', { group: LOOK, help: 'text color (blank = theme)' }),
			{
				key: 'sound',
				label: 'sound',
				kind: 'toggle',
				default: true,
				group: DO,
				help: 'play a sound when a countdown ends'
			},
			{
				key: 'loop',
				label: 'loop',
				kind: 'toggle',
				group: DO,
				help: 'restart automatically when a countdown reaches zero'
			}
		]
	},
	{
		// Monitor brightness (binds:'none', interactive), over DDC/CI, or WMI for a laptop's own screen
		// (brightness.rs). Wiring in BrightnessHost.
		type: 'brightness',
		description:
			'Dim or brighten a monitor. An external monitor needs DDC/CI, which is a setting in its own menu.',
		binds: 'none',
		interactive: true,
		label: 'Brightness',
		category: 'Controls',
		defaultSize: { w: 190, h: 36 },
		defaultConfig: {},
		configFields: [
			{
				key: 'monitor',
				label: 'monitor',
				kind: 'select',
				options: [],
				catalog: 'displayNames',
				group: DATA,
				help: 'which monitor to control (blank = the primary monitor)'
			},
			text('label', 'label', { group: DATA, help: 'a name to show, for more than one monitor' }),
			color('color', 'accent', { group: LOOK, help: 'slider color (blank = theme accent)' })
		]
	},
	{
		// Monitor input-source switcher (binds:'none', interactive): switches a monitor's active input
		// (HDMI / DisplayPort / …) over DDC/CI (VCP 0x60). Bespoke wiring lives in MonitorSwitchHost
		// (ddc.rs commands); the meter stays props-only. interactive:true so the rows catch clicks on the
		// passive overlay. DDC/CI must be enabled in the OSD; input codes are vendor-specific (auto-detected).
		type: 'monitorswitch',
		description:
			'Switch monitor inputs and show the current source. Enable DDC/CI in the monitor settings. Available input codes depend on the monitor.',
		binds: 'none',
		interactive: true,
		label: 'Monitor Switch',
		category: 'Extras',
		defaultSize: { w: 220, h: 150 },
		defaultConfig: { showCurrent: true, showStats: false, compact: false },
		configFields: [
			{
				key: 'monitor',
				label: 'monitor',
				kind: 'select',
				options: [],
				catalog: 'displayNames',
				group: DATA,
				help: 'which monitor to control (blank = the primary monitor)'
			},
			{
				key: 'sources',
				label: 'sources',
				kind: 'monitorSources',
				group: DATA,
				help: 'pick which inputs to show and rename them (blank = show all detected)',
				details:
					'Each source can also carry a volume (0–100, e.g. 0x12=NS2@20) applied when switching to it — only while "volume target" is not off.'
			},
			text('label', 'label', { group: DATA, help: 'title override (blank = the monitor’s name)' }),
			sharedNameField,
			{
				key: 'showCurrent',
				label: 'show current',
				kind: 'toggle',
				group: LOOK,
				help: 'highlight the currently-selected input'
			},
			{
				key: 'showStats',
				label: 'show stats',
				kind: 'toggle',
				group: LOOK,
				help: 'show the current resolution + refresh rate'
			},
			{
				key: 'compact',
				label: 'compact list',
				kind: 'toggle',
				group: LOOK,
				help: 'show a compact list instead of large touch buttons'
			},
			color('color', 'accent', {
				group: LOOK,
				help: 'active-source color (blank = theme accent)'
			}),
			{
				key: 'volumeTarget',
				label: 'volume target',
				kind: 'select',
				options: ['off', 'system', 'monitor'],
				default: 'off',
				group: DO,
				help: 'what a source’s paired volume changes when you switch (off = volumes are ignored)',
				details:
					'The paired volume is the @NN in sources. system = the Windows master volume, set after the switch; monitor = the monitor’s own speakers over DDC/CI, set just before the switch.'
			},
			{
				key: 'volumeDevice',
				label: 'volume device',
				kind: 'select',
				options: [],
				catalog: 'audioOutputs',
				group: DO,
				showWhen: (config) => config.volumeTarget === 'system',
				help: 'which Windows output’s volume to set (blank = whatever is the default output at the time)'
			}
		]
	},
	...dashboardMetas,
	aiUsageMeta,
	customHtmlMeta
];

// The defaultConfig keys with no matching ConfigField — i.e. config a user could only reach via the
// raw-JSON escape hatch. A regression guard for "fully UI-driven config": every meaningful key
// should be a real control. Pure + unit-tested (asserts [] for every built-in meta).
export function configCompleteness(meta: WidgetMeta): string[] {
	const have = new Set((meta.configFields ?? []).map((f) => f.key));
	return Object.keys(meta.defaultConfig ?? {}).filter((k) => !have.has(k));
}

/** Whether a field applies to this config (its `showWhen`, defaulting to visible). Pure. */
export function fieldVisible(f: ConfigField, config: Record<string, unknown>): boolean {
	return f.showWhen ? f.showWhen(config) : true;
}

/**
 * The visible fields bucketed under their Inspector sub-headings, in the canonical Data →
 * Appearance → Behaviour order (empty groups dropped). Fields with no `group` join the FIRST group
 * that any field declares — so a schema that doesn't opt into grouping still renders as one plain
 * run under a single heading — and an all-ungrouped schema lands under 'Data'. Pure.
 */
export function fieldGroups(
	fields: ConfigField[],
	config: Record<string, unknown> = {}
): { group: FieldGroup; fields: ConfigField[] }[] {
	const visible = fields.filter((f) => fieldVisible(f, config));
	const first = visible.find((f) => f.group)?.group ?? 'Data';
	const buckets = new Map<FieldGroup, ConfigField[]>();
	for (const f of visible) {
		const g = f.group ?? first;
		const list = buckets.get(g);
		if (list) list.push(f);
		else buckets.set(g, [f]);
	}
	return FIELD_GROUP_ORDER.filter((g) => buckets.has(g)).map((g) => ({
		group: g,
		fields: buckets.get(g)!
	}));
}

/**
 * Every `type.key` whose config field has no `help` text — the docs-check lint: a field without
 * help renders with no explanation in the Inspector and an empty description in docs/widgets.md.
 * Pure (asserts [] for the whole registry in the docs check).
 */
export function fieldsMissingHelp(metaList: WidgetMeta[]): string[] {
	const out: string[] = [];
	for (const m of metaList)
		for (const f of m.configFields ?? []) if (!f.help?.trim()) out.push(`${m.type}.${f.key}`);
	return out;
}

const metas = new Map<string, WidgetMeta>();

/** What a type is listed under: its own category, or Legacy once something replaces it. */
export const metaCategory = ({ category, replacedBy }: WidgetMeta): string | undefined =>
	replacedBy ? 'Legacy' : category;

/** Register (or replace) a widget meta. Built-ins are registered on module load. */
export function registerMeta(meta: WidgetMeta): void {
	metas.set(meta.type, meta);
}

export function getMeta(type: string): WidgetMeta | undefined {
	return metas.get(type);
}

// A formula field, resolved from a meta for the wiring layer (WidgetHost/useFormulaFields). `target`
// is the meter prop the evaluated value overrides (defaults to the field key).
export type ExprField = { key: string; result: 'number' | 'text'; target: string };

/** The `kind:'expr'` config fields of a meta, normalized (target defaulted). [] for non-formula types. */
export function exprFieldsOf(meta: WidgetMeta | undefined): ExprField[] {
	return (meta?.configFields ?? [])
		.filter((f): f is Extract<ConfigField, { kind: 'expr' }> => f.kind === 'expr')
		.map((f) => ({ key: f.key, result: f.result, target: f.target ?? f.key }));
}

/** All registered metas, in registration order (for the palette). */
export function listMetas(): WidgetMeta[] {
	return Array.from(metas.values());
}

BUILTIN_METAS.forEach(registerMeta);

/** The widget with new settings. A box that fits its content grows or shrinks by what they change. */
export function configureWidget(
	unit: WidgetInstance,
	config: Record<string, unknown>,
	read?: ReadSensor
): WidgetInstance {
	const fit = getMeta(unit.type)?.fitHeight;
	const change = fit ? fit(config, read) - fit(unit.config, read) : 0;
	return {
		...unit,
		config,
		rect: change ? { ...unit.rect, h: Math.max(1, unit.rect.h + change) } : unit.rect
	};
}

/**
 * Build a default `WidgetInstance` for `type` from its registered meta (id-explicit, like
 * the old switch). Unknown types fall back to a generic 120×80 box. Pure.
 */
export function createWidget(type: string, id: string): WidgetInstance {
	const meta = metas.get(type);
	const size = meta?.defaultSize ?? { w: 120, h: 80 };
	const inst: WidgetInstance = {
		id,
		type,
		rect: { x: 24, y: 24, w: size.w, h: size.h },
		config: { ...meta?.defaultConfig }
	};
	if (meta?.defaultSensor) inst.sensor = meta.defaultSensor;
	if (meta?.interactive) inst.interactive = true;
	if (meta?.defaultCss) inst.css = meta.defaultCss;
	return inst;
}
