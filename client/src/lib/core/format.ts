// Framework-agnostic formatting helpers (no Svelte/Tauri). Pure and unit-tested;
// reused as-is by a future React port.

import { language } from './i18n';
import { wallClock } from './timeZones';

const BYTE_UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];

/** Human-readable bytes with binary (1024) scaling. */
export function formatBytes(bytes: number, decimals = 1): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return `0 ${BYTE_UNITS[0]}`;
	const i = Math.min(
		BYTE_UNITS.length - 1,
		Math.max(0, Math.floor(Math.log(bytes) / Math.log(1024)))
	);
	const scaled = bytes / 1024 ** i;
	return `${scaled.toFixed(i === 0 ? 0 : decimals)} ${BYTE_UNITS[i]}`;
}

/** A compact "used / total UNIT" pair that shares ONE unit (scaled to the total), e.g.
 * `12.3 GiB / 16.0 GiB` → `12.3 / 16.0 GiB`. Used for the GPU panel's VRAM readout, where the
 * per-stat grid cell is narrow — dropping the redundant first unit keeps it from ellipsizing. */
export function formatBytesPair(used: number, total: number, decimals = 1): string {
	if (!Number.isFinite(total) || total <= 0) {
		return `${formatBytes(used, decimals)} / ${formatBytes(total, decimals)}`;
	}
	const i = Math.min(
		BYTE_UNITS.length - 1,
		Math.max(0, Math.floor(Math.log(total) / Math.log(1024)))
	);
	const scale = 1024 ** i;
	const fmt = (b: number) => (Math.max(0, b) / scale).toFixed(i === 0 ? 0 : decimals);
	return `${fmt(used)} / ${fmt(total)} ${BYTE_UNITS[i]}`;
}

/** Bytes-per-second as a human-readable rate. */
export function formatRate(bytesPerSec: number, decimals = 1): string {
	return `${formatBytes(bytesPerSec, decimals)}/s`;
}

/** Binary rate: whole K/s, two significant figures from M upward, and no B/s tier. */
export function formatCompactRate(bytesPerSec: number): string {
	if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0K/s';
	if (bytesPerSec < 1024) return '<1K/s';
	const unit = Math.min(4, Math.max(0, Math.floor(Math.log(bytesPerSec) / Math.log(1024))));
	const scaled = bytesPerSec / 1024 ** unit;
	if (unit === 1) return `${Math.round(scaled)}K/s`;
	const value = Number(scaled.toPrecision(2));
	return `${value.toFixed(value < 10 ? 1 : 0)}${'BKMGT'[unit]}/s`;
}

/** A percentage with fixed decimals. */
export function formatPercent(value: number, decimals = 0): string {
	return `${value.toFixed(decimals)}%`;
}

/** A whole-seconds duration as a compact, uptime-style string (two most-significant
 * units): '3d 4h', '4h 12m', '12m 8s', '8s'. Negative/non-finite → '0s'. */
export function formatDuration(totalSeconds: number): string {
	if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0s';
	const s = Math.floor(totalSeconds);
	const days = Math.floor(s / 86400);
	const hours = Math.floor((s % 86400) / 3600);
	const mins = Math.floor((s % 3600) / 60);
	const secs = s % 60;
	if (days > 0) return `${days}d ${hours}h`;
	if (hours > 0) return `${hours}h ${mins}m`;
	if (mins > 0) return `${mins}m ${secs}s`;
	return `${secs}s`;
}

// The named scalar formats `formatScalar` understands (the `format` config field on text-like
// widgets). Source of truth for the generated templating docs (core/templatingDocs.ts) and a
// drift guard: format.test.ts asserts every name here is actually handled (not the raw fallback).
// Any other `format` value renders the raw number.
export type ScalarFormat = { name: string; summary: string; example: string };
export const SCALAR_FORMATS: ScalarFormat[] = [
	{ name: 'integer', summary: 'Rounded to a whole number.', example: '37' },
	{ name: 'percent', summary: 'A whole-number percentage with a `%` suffix.', example: '37%' },
	{
		name: 'rate',
		summary: 'Bytes/second, binary-scaled, with a `/s` suffix.',
		example: '1.0 KiB/s'
	},
	{
		name: 'rate-short',
		summary:
			'Binary throughput: whole K/s, two significant figures from M upward, and <1K/s for tiny traffic.',
		example: '24M/s'
	},
	{
		name: 'bytes',
		summary: 'Binary-scaled bytes (B / KiB / MiB / GiB / TiB).',
		example: '16.0 GiB'
	},
	{
		name: 'duration',
		summary: 'A whole-seconds duration, two most-significant units.',
		example: '3d 4h'
	}
];

/** Format a scalar sensor value by a named format (see SCALAR_FORMATS); any other name → raw. */
export function formatScalar(value: number | null, format: string): string {
	if (value === null) return '–';
	switch (format) {
		case 'percent':
			return formatPercent(value);
		case 'rate':
			return formatRate(value);
		case 'rate-short':
			return formatCompactRate(value);
		case 'bytes':
			return formatBytes(value);
		case 'duration':
			return formatDuration(value);
		case 'integer':
			return Math.round(value).toString();
		default:
			return value.toString();
	}
}

// A sensible default format (a `formatScalar` name) inferred from a sensor id's naming
// convention — so the studio Sensors list renders byte/rate/duration sensors nicely instead of as
// raw numbers, and callers have one place to ask "how should this id be shown". Pure + unit-tested;
// the conventions mirror the ids emitted by widgetsack/src/sensors.rs. Text-kind sensors
// (cpu.brand, gpu.name, battery.state) never reach this — they render as their string.
const RATE_SENSOR_IDS = new Set([
	'net.down',
	'net.up',
	'net.total',
	'net.linkspeed.rx',
	'net.linkspeed.tx',
	'gpu.pcie.rx',
	'gpu.pcie.tx',
	'proc.disk.top.bytes'
]);
const DURATION_SENSOR_IDS = new Set([
	'host.uptime',
	'battery.time',
	'host.idle',
	'awake.left',
	'ai.claude.session.left',
	'ai.claude.week.left',
	'ai.codex.session.left',
	'ai.codex.week.left'
]);
const PERCENT_SENSOR_IDS = new Set([
	'audio.volume',
	'sound.level',
	'ai.claude.session',
	'ai.claude.week',
	'ai.codex.session',
	'ai.codex.week',
	'cpu.total',
	'mem.used',
	'swap.used',
	'gpu.util',
	'gpu.vram',
	'gpu.mem.util',
	'gpu.fan',
	'battery.percent'
]);
const INTEGER_SENSOR_IDS = new Set([
	'host.procs',
	'host.handles',
	'host.threads',
	'cpu.cores.logical',
	'cpu.cores.physical',
	'cpu.freq',
	'cpu.freq.current',
	'cpu.freq.max',
	'gpu.clock.core',
	'gpu.clock.mem',
	'gpu.power',
	'gpu.power.limit',
	'battery.rate',
	'battery.capacity.full',
	'battery.capacity.remaining'
]);
// Byte-valued ids whose suffix isn't caught by the generic byte regex (commit/cache/kernel pools).
const BYTE_SENSOR_IDS = new Set([
	'mem.commit.used',
	'mem.commit.limit',
	'mem.commit.peak',
	'mem.cached',
	'mem.kernel.paged',
	'mem.kernel.nonpaged'
]);

/** Best-guess `formatScalar` format name for a sensor id (e.g. 'mem.total' → 'bytes',
 * 'net.down' → 'rate', 'host.uptime' → 'duration', 'cpu.total' → 'percent', 'cpu.core.3.freq' →
 * 'integer'). Precedence matters: the `.freq` check sits before the per-core percent rule so a
 * per-core FREQUENCY isn't mistaken for per-core USAGE. */
export function guessSensorFormat(id: string): string {
	if (RATE_SENSOR_IDS.has(id)) return 'rate';
	if (/^disk\..+\.(read|write)$/.test(id)) return 'rate'; // disk.<letter>.read / .write (bytes/s)
	if (DURATION_SENSOR_IDS.has(id)) return 'duration';
	if (/\.pct$|^proc\.watch\..+\.cpu$/.test(id)) return 'percent';
	if (id.endsWith('.freq')) return 'integer'; // cpu.freq, cpu.core.N.freq (MHz)
	if (INTEGER_SENSOR_IDS.has(id)) return 'integer';
	if (PERCENT_SENSOR_IDS.has(id) || id.startsWith('cpu.core.')) return 'percent';
	if (BYTE_SENSOR_IDS.has(id)) return 'bytes';
	// byte-valued absolutes: *.total, *.free, *.available, *.used, *.used.bytes (disk/mem/swap/vram),
	// net.*.today, net.*.month.
	if (
		/\.(total|free|available|used)$|^net\.(.+\.)?(today|month)$/.test(id) ||
		/^proc\..+\.bytes$|^proc\.watch\..+\.mem$|\.used\.bytes$/.test(id)
	)
		return 'bytes';
	return 'integer';
}

const SENSOR_UNITS: Readonly<Record<string, string>> = {
	'cpu.temp': '°',
	'sound.bpm': 'BPM',
	'sound.pitch': 'Hz',
	'gpu.temp': '°',
	'gpu.power': 'W',
	'gpu.power.limit': 'W',
	'gpu.clock.core': 'MHz',
	'gpu.clock.mem': 'MHz',
	'cpu.freq': 'MHz',
	'cpu.freq.current': 'MHz',
	'cpu.freq.max': 'MHz',
	'net.wifi.rssi': 'dBm',
	'net.wifi.signal': '%'
};
/** The unit of a sensor whose format does not already say it, or '' when there is none to add. */
export const guessSensorUnit = (id: string): string =>
	SENSOR_UNITS[id] ?? (id.endsWith('.freq') ? 'MHz' : '');

const MONTHS = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
];
const MONTHS_SHORT = [
	'Jan',
	'Feb',
	'Mar',
	'Apr',
	'May',
	'Jun',
	'Jul',
	'Aug',
	'Sep',
	'Oct',
	'Nov',
	'Dec'
];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Localized month/day names (Sunday-first, matching Date.getDay()). `ddd` in 'ja' gives the
// single-kanji weekday glyph (日月火水木金土) the DateTime skin used. Extend with more
// locales as needed; an unknown locale falls back to English.
type LocaleNames = {
	months: string[];
	monthsShort: string[];
	days: string[];
	daysShort: string[];
	/** The months beside a day, where that has another form: "8 июня", but "июнь". */
	dated?: { months: string[]; monthsShort: string[] };
};
const MONTHS_JA = [
	'1月',
	'2月',
	'3月',
	'4月',
	'5月',
	'6月',
	'7月',
	'8月',
	'9月',
	'10月',
	'11月',
	'12月'
];
const LOCALES: Record<string, LocaleNames> = {
	en: { months: MONTHS, monthsShort: MONTHS_SHORT, days: DAYS, daysShort: DAYS_SHORT },
	ja: {
		months: MONTHS_JA,
		monthsShort: MONTHS_JA,
		days: ['日曜日', '月曜日', '火曜日', '水曜日', '木曜日', '金曜日', '土曜日'],
		daysShort: ['日', '月', '火', '水', '木', '金', '土']
	},
	// Chinese: numeric months read the same as Japanese ("6月"); the short weekday is the day-number
	// glyph (Sun 日, Mon 一 … Sat 六), the long form 星期X.
	zh: {
		months: MONTHS_JA,
		monthsShort: MONTHS_JA,
		days: ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'],
		daysShort: ['日', '一', '二', '三', '四', '五', '六']
	}
};

/** The locales a clock or calendar offers. `auto` is the language of the app. */
export const DATE_LOCALES = ['auto', 'en', 'de', 'es', 'fr', 'pt-BR', 'ru', 'ja', 'ko', 'zh'];
const tagOf = (locale: string): string => (locale === 'auto' ? language() : locale);
function namesOf(locale: string): LocaleNames {
	const tag = tagOf(locale);
	const known = tag === 'zh-CN' ? 'zh' : tag;
	if (Object.hasOwn(LOCALES, known)) return LOCALES[known];
	if (!DATE_LOCALES.includes(known)) return LOCALES.en;
	const names = (count: number, options: Intl.DateTimeFormatOptions, at: (i: number) => Date) => {
		const format = new Intl.DateTimeFormat(known, options);
		return Array.from({ length: count }, (_, i) => format.format(at(i)));
	};
	const month = (i: number) => new Date(2023, i, 1);
	const besideDay = (style: 'long' | 'short', alone: string[]) => {
		const format = new Intl.DateTimeFormat(known, { day: 'numeric', month: style });
		return alone.map((name, i) => {
			const part = format.formatToParts(month(i)).find(({ type }) => type === 'month')!;
			// Korean gives only the number.
			return /\p{L}/u.test(part.value) ? part.value : name;
		});
	};
	const months = names(12, { month: 'long' }, month);
	const monthsShort = names(12, { month: 'short' }, month);
	// 1 January 2023 was a Sunday.
	const day = (i: number) => new Date(2023, 0, 1 + i);
	return (LOCALES[known] = {
		months,
		monthsShort,
		dated: { months: besideDay('long', months), monthsShort: besideDay('short', monthsShort) },
		days: names(7, { weekday: 'long' }, day),
		daysShort: names(7, { weekday: 'short' }, day)
	});
}

/** A month and its year, in the order of the locale: "June 2026", "2026年6月". */
export function monthTitle(date: Date, locale = 'auto'): string {
	if (namesOf(locale) === LOCALES.en) return formatClock(date, 'MMMM YYYY', 'en');
	return new Intl.DateTimeFormat(tagOf(locale), { year: 'numeric', month: 'long' }).format(date);
}

/** A day of this year, short: "5 Jan", "1月5日". */
export function shortDate(date: Date): string {
	if (language() === 'en') return formatClock(date, 'D MMM', 'en');
	return new Intl.DateTimeFormat(language(), { day: 'numeric', month: 'short' }).format(date);
}

/** The 7 weekday names for `locale`, Sunday-first (index = Date.getDay()): `style:'short'` is the
 * compact form (Sun / 日 …), 'long' the full form. Unknown locale falls back to English. Returns a
 * copy. The Calendar widget rotates these by its configured first day-of-week. */
export function localeDayNames(locale = 'auto', style: 'short' | 'long' = 'short'): string[] {
	const names = namesOf(locale);
	return [...(style === 'long' ? names.days : names.daysShort)];
}

const pad2 = (n: number): string => n.toString().padStart(2, '0');

/** The day of the month, and not of the week. */
const DAY_TOKEN = /(?<![D\w])DD?(?!D)/;
const CLOCK_TOKEN = /\[([^\]]*)\]|YYYY|MMMM|MMM|MM|M|dddd|ddd|DD|D|HH|H|hh|h|mm|m|ss|s|A|a/g;

/** Format a Date with a moment-like token string. Wrap literals in [brackets]. `locale` selects
 * the month/day names (`auto`: the app's language), `zone` another
 * time zone than this computer's. */
export function formatClock(
	date: Date,
	format: string,
	locale = 'auto',
	zone?: string | null
): string {
	const wall = wallClock(date, zone);
	const names = namesOf(locale);
	const { months, monthsShort } = (DAY_TOKEN.test(format) && names.dated) || names;
	const h24 = wall.getUTCHours();
	const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
	const tokens: Record<string, string> = {
		YYYY: wall.getUTCFullYear().toString(),
		MMMM: months[wall.getUTCMonth()],
		MMM: monthsShort[wall.getUTCMonth()],
		MM: pad2(wall.getUTCMonth() + 1),
		M: (wall.getUTCMonth() + 1).toString(),
		dddd: names.days[wall.getUTCDay()],
		ddd: names.daysShort[wall.getUTCDay()],
		DD: pad2(wall.getUTCDate()),
		D: wall.getUTCDate().toString(),
		HH: pad2(h24),
		H: h24.toString(),
		hh: pad2(h12),
		h: h12.toString(),
		mm: pad2(wall.getUTCMinutes()),
		m: wall.getUTCMinutes().toString(),
		ss: pad2(wall.getUTCSeconds()),
		s: wall.getUTCSeconds().toString(),
		A: h24 < 12 ? 'AM' : 'PM',
		a: h24 < 12 ? 'am' : 'pm'
	};
	return format.replace(CLOCK_TOKEN, (match: string, literal: string | undefined) =>
		literal !== undefined ? literal : tokens[match]
	);
}
