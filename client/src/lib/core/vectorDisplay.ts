import type { WidgetMeta } from './widget';
import { STALE_AFTER_MS, type SensorState } from './telemetry';
import { formatBytes, formatPercent, formatRate, formatClock } from './format';
import { t } from './i18n';
import { PIXEL_FONT } from './bundledFonts';

export const displays = [
	{
		display: 'radar',
		label: 'Process radar',
		description: 'Find busy apps by CPU share and memory use.',
		seconds: 6,
		phosphor: 'P7',
		fps: 16
	},
	{
		display: 'scope',
		label: 'Phase scope',
		description: 'CPU and GPU load shape a loop.',
		seconds: 1.5,
		phosphor: 'P1',
		fps: 20
	},
	{
		display: 'terrain',
		label: 'Load terrain',
		description: 'See eight seconds of load on each CPU thread.',
		seconds: 0.3,
		phosphor: 'P3',
		fps: 12
	},
	{
		display: 'turbine',
		label: 'Vector turbine',
		description: 'Each blade shows one CPU thread.',
		seconds: 0.65,
		phosphor: 'cyan',
		fps: 18
	}
] as const;
export type Display = (typeof displays)[number]['display'];
const auto = t('Suits the display');
export const VECTOR_META = {
	type: 'vectordisplay',
	label: 'Vector display',
	category: 'System',
	binds: 'none',
	description: 'Watch CPU, memory, graphics and network activity on a vector screen.',
	defaultSize: { w: 600, h: 400 },
	defaultConfig: {
		display: 'radar',
		persistence: 'auto',
		phosphor: 'auto',
		lettering: 'auto',
		glass: true
	},
	sensors: () => ({
		cpu: 'cpu.total',
		gpu: 'gpu.util',
		temp: 'gpu.temp',
		vram: 'gpu.vram.used',
		videoTotal: 'gpu.vram.total',
		ram: 'mem.used.bytes',
		total: 'mem.total',
		swap: 'swap.used.bytes',
		swapTotal: 'swap.total',
		down: 'net.down',
		up: 'net.up',
		read: 'disk.c.read',
		write: 'disk.c.write',
		jobs: 'proc.list'
	}),
	configFields: [
		{
			key: 'display',
			label: 'Display',
			kind: 'select',
			options: displays.map((d) => d.display),
			optionLabels: Object.fromEntries(displays.map((d) => [d.display, d.label])),
			help: 'Choose how the screen shows activity.'
		},
		{
			key: 'persistence',
			label: 'Persistence',
			kind: 'select',
			options: ['auto', '0', '0.3', '1.5', '6'],
			optionLabels: {
				auto,
				0: t('None'),
				'0.3': t('Short (0.3 s)'),
				'1.5': t('Medium (1.5 s)'),
				6: t('Long (6 s)')
			},
			help: 'How long a trace glows after it moves.'
		},
		{
			key: 'phosphor',
			label: 'Phosphor',
			kind: 'select',
			options: ['auto', 'P1', 'P7', 'P3', 'cyan'],
			optionLabels: {
				auto,
				P1: t('Green P1'),
				P7: t('Blue-yellow P7'),
				P3: t('Amber P3'),
				cyan: t('Blue-green')
			},
			help: 'Choose the color of the strokes and their afterglow.'
		},
		{
			key: 'lettering',
			label: 'Lettering',
			kind: 'select',
			options: ['auto', 'strokes', 'pixel'],
			optionLabels: { auto, pixel: PIXEL_FONT },
			help: 'Choose how letters and numbers are drawn.'
		},
		{
			key: 'glass',
			label: 'Black glass',
			kind: 'toggle',
			help: 'Turn off for a transparent background.'
		}
	]
} satisfies WidgetMeta;

const colors = new Map([
	['P1', ['#90ffb6', '#49d785']],
	['P7', ['#9fdeff', '#a6cd51']],
	['P3', ['#ffc363', '#f27420']],
	['cyan', ['#75f6ec', '#35b4c5']]
]);
export type VectorConfig = {
	display?: string;
	persistence?: number | string;
	phosphor?: string;
	lettering?: string;
	glass?: boolean;
};
export function settings(config: VectorConfig) {
	const d = displays.find((d) => d.display === config.display) ?? displays[0];
	const [ink, tail] = colors.get(String(config.phosphor)) ?? colors.get(d.phosphor)!;
	const seconds = Number(config.persistence);
	return {
		...d,
		lettering:
			config.lettering === 'pixel' || (config.lettering !== 'strokes' && d.display === 'scope')
				? 'pixel'
				: 'strokes',
		ink,
		tail,
		seconds: Number.isFinite(seconds) && seconds >= 0 ? Math.min(6, seconds) : d.seconds,
		glass: config.glass !== false
	};
}

export function decay(age: number, seconds: number) {
	return age >= 1.8 * seconds ? 0 : 20 ** (-age / seconds);
}

export type Job = { name: string; pct: number; bytes: number };
export type Readings = ReturnType<typeof readings>;
export function readings(s: Record<string, SensorState>, threads: number[][]) {
	const timestamp = s.cpu?.historyTs?.at(-1);
	const get = (key: string) => {
		const seen = s[key]?.historyTs?.at(-1);
		if (timestamp != null && seen != null && timestamp - seen > STALE_AFTER_MS) return undefined;
		const v = s[key]?.value;
		return v?.kind === 'scalar' && Number.isFinite(v.value) ? v.value : undefined;
	};
	const list = s.jobs?.value;
	const jobs: Job[] =
		list?.kind === 'json' && Array.isArray(list.value)
			? list.value
					.filter(
						(j) =>
							typeof j?.name === 'string' &&
							Number.isFinite(j.pct) &&
							j.pct >= 0 &&
							Number.isFinite(j.bytes) &&
							j.bytes >= 0
					)
					.slice(0, 5)
			: [];
	const history = (key: string) => (get(key) == null ? [] : s[key].history.slice(-9));
	const ram = get('ram'),
		total = get('total');
	return {
		jobs,
		threads: threads.filter((row) => Number.isFinite(row.at(-1))),
		cpu: get('cpu'),
		gpu: get('gpu'),
		temp: get('temp'),
		ram,
		total,
		memory: ram != null && total ? (100 * ram) / total : undefined,
		swap: get('swap'),
		swapTotal: get('swapTotal'),
		vram: get('vram'),
		videoTotal: get('videoTotal'),
		down: get('down'),
		up: get('up'),
		read: get('read'),
		write: get('write'),
		rx: history('down'),
		tx: history('up'),
		pedestal: history('ram'),
		clock: timestamp == null ? '' : formatClock(new Date(timestamp), 'HH:mm:ss')
	};
}
export function description(display: Display, s: Readings) {
	return [
		displays.find((d) => d.display === display)!.label,
		s.cpu != null && 'CPU ' + formatPercent(s.cpu),
		s.gpu != null && 'GPU ' + formatPercent(s.gpu),
		s.ram != null && 'RAM ' + formatBytes(s.ram),
		s.down != null && t('Download {0}', formatRate(s.down)),
		s.up != null && t('Upload {0}', formatRate(s.up)),
		...s.jobs.map((j) => j.name + ' ' + formatPercent(j.pct, 1))
	]
		.filter(Boolean)
		.join(', ');
}
