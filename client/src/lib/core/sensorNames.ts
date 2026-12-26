// What sensors are called in the Studio, and the subject they are listed under. The ids stay what is
// saved, typed and shown to agents.
import { t } from './i18n';
import { guessSensorFormat, guessSensorUnit } from './format';

const NAMES: Record<string, string> = {
	'cpu.total': 'CPU',
	'cpu.freq': 'CPU speed',
	'cpu.freq.current': 'CPU speed now',
	'cpu.freq.max': 'CPU top speed',
	'cpu.brand': 'CPU model',
	'cpu.cores.logical': 'CPU threads',
	'cpu.cores.physical': 'CPU cores',
	'mem.used': 'Memory',
	'mem.total': 'Memory size',
	'mem.used.bytes': 'Memory in use',
	'mem.available': 'Memory available',
	'mem.free': 'Memory free',
	'mem.commit.used': 'Committed memory',
	'mem.commit.limit': 'Commit limit',
	'mem.commit.peak': 'Commit peak',
	'mem.cached': 'Memory cached',
	'mem.kernel.paged': 'Kernel memory, paged',
	'mem.kernel.nonpaged': 'Kernel memory, non-paged',
	'swap.used': 'Swap',
	'swap.total': 'Swap size',
	'swap.used.bytes': 'Swap in use',
	'swap.free': 'Swap free',
	'net.down': 'Download',
	'net.up': 'Upload',
	'net.total': 'Download and upload',
	'net.down.total': 'Downloaded in total',
	'net.up.total': 'Uploaded in total',
	'net.down.today': 'Downloaded today',
	'net.up.today': 'Uploaded today',
	'net.today': 'Data used today',
	'net.down.month': 'Downloaded this month',
	'net.up.month': 'Uploaded this month',
	'net.month': 'Data used this month',
	'net.linkspeed.rx': 'Link speed, receiving',
	'net.linkspeed.tx': 'Link speed, sending',
	'net.adapter': 'Network adapter',
	'net.state': 'Network state',
	'net.conn.list': 'Connection list',
	'net.conn.established': 'Open connections',
	'net.conn.listening': 'Listening ports',
	'net.conn.public': 'Public connections',
	'net.wifi.ssid': 'Wi-Fi name',
	'net.wifi.signal': 'Wi-Fi signal',
	'net.wifi.rssi': 'Wi-Fi signal (RSSI)',
	'net.wifi.rx': 'Wi-Fi receive rate',
	'net.wifi.tx': 'Wi-Fi send rate',
	'net.wifi.band': 'Wi-Fi band',
	'net.wifi.channel': 'Wi-Fi channel',
	'net.wifi.phy': 'Wi-Fi standard',
	'recyclebin.items': 'Recycle Bin items',
	'recyclebin.bytes': 'Recycle Bin size',
	'host.uptime': 'Uptime',
	'host.procs': 'Processes',
	'host.idle': 'Time idle',
	'host.handles': 'Handles',
	'host.threads': 'Threads',
	'proc.list': 'Busiest apps by CPU',
	'proc.cpu.top.name': 'Busiest app',
	'proc.cpu.top.pct': 'Busiest app, CPU',
	'proc.mem.top.name': 'Largest app',
	'proc.mem.top.bytes': 'Largest app, memory',
	'proc.disk.top.name': 'App using the disk most',
	'proc.disk.top.bytes': 'App using the disk most, rate',
	'proc.gpu.top.name': 'App using the GPU most',
	'proc.gpu.top.bytes': 'App using the GPU most, memory',
	'cpu.temp': 'CPU temperature',
	'bluetooth.lowest': 'Emptiest Bluetooth battery',
	'gpu.util': 'GPU',
	'gpu.mem.util': 'GPU memory activity',
	'gpu.vram': 'VRAM',
	'gpu.vram.total': 'VRAM size',
	'gpu.vram.used': 'VRAM in use',
	'gpu.vram.free': 'VRAM free',
	'gpu.temp': 'GPU temperature',
	'gpu.clock.core': 'GPU speed',
	'gpu.clock.mem': 'GPU memory speed',
	'gpu.power': 'GPU power',
	'gpu.power.limit': 'GPU power limit',
	'gpu.fan': 'GPU fan',
	'gpu.name': 'GPU model',
	'battery.percent': 'Battery',
	'battery.state': 'Battery state',
	'battery.time': 'Battery time left',
	'battery.rate': 'Battery power',
	'battery.capacity.full': 'Battery size, full',
	'battery.capacity.remaining': 'Battery charge left',
	'ai.claude.status': 'Claude usage status',
	'ai.codex.status': 'Codex usage status',
	'ai.claude.session': 'Claude session',
	'ai.claude.week': 'Claude week',
	'ai.codex.session': 'Codex session',
	'ai.codex.week': 'Codex week',
	'ai.claude.session.left': 'Claude session resets in',
	'ai.claude.week.left': 'Claude week resets in',
	'ai.codex.session.left': 'Codex session resets in',
	'ai.codex.week.left': 'Codex week resets in',
	'audio.volume': 'Volume',
	'audio.muted': 'Muted (1 or 0)',
	'audio.output': 'Sound output',
	'sound.bpm': 'Music tempo',
	'sound.key': 'Music key',
	'sound.note': 'Note playing',
	'sound.pitch': 'Pitch playing',
	'sound.level': 'Loudness',
	'awake.on': 'Keep awake (1 or 0)',
	'awake.left': 'Keep awake time left'
};
const DISK: Record<string, string> = {
	free: 'free space',
	total: 'size',
	used: 'used space',
	pct: 'used',
	read: 'read rate',
	write: 'write rate',
	temp: 'temperature'
};
const SUBJECTS: Record<string, string> = {
	cpu: 'Processor',
	mem: 'Memory',
	swap: 'Memory',
	gpu: 'Graphics',
	net: 'Network',
	disk: 'Disks',
	battery: 'Battery',
	host: 'Computer',
	proc: 'Apps',
	recyclebin: 'Computer',
	ai: 'AI usage',
	audio: 'Sound',
	awake: 'Computer',
	widget: 'Widgets',
	weather: 'Weather',
	agenda: 'Calendar',
	rss: 'News',
	stocks: 'Stocks',
	ha: 'Home Assistant',
	mqtt: 'MQTT'
};
const SUBJECT_ORDER = [...new Set(Object.values(SUBJECTS))];
const OTHER = t('Other');

/** A plain name for a built-in sensor; undefined for one that only its source can name. */
export function sensorName(id: string): string | undefined {
	if (Object.hasOwn(NAMES, id)) return NAMES[id];
	const core = /^cpu\.core\.(\d+)(\.freq)?$/.exec(id);
	if (core) {
		const thread = Number(core[1]) + 1;
		return core[2] ? `CPU thread ${thread} speed` : `CPU thread ${thread}`;
	}
	const disk = /^disk\.(.+)\.(\w+)$/.exec(id);
	if (disk && Object.hasOwn(DISK, disk[2])) {
		const drive = disk[1].length === 1 ? `Disk ${disk[1].toUpperCase()}` : `Disk ${disk[1]}`;
		return `${drive} ${DISK[disk[2]]}`;
	}
	// One a widget shares (sharedSensors.ts), by the name the user gave it.
	const shared = /^widget\.(\w+)(?:\.(\w+))?$/.exec(id);
	if (shared) return [shared[1].replaceAll('_', ' '), shared[2]].filter(Boolean).join(' ');
	return undefined;
}

export function sensorSubject(id: string): string {
	const head = id.split('.')[0];
	return Object.hasOwn(SUBJECTS, head) ? SUBJECTS[head] : OTHER;
}

const ORDER = Object.keys(NAMES);
/** Sensors by subject. Inside one, the common ones come first and the rest keep their order. */
export function bySubject<T>(items: readonly T[], idOf: (item: T) => string): T[] {
	const place = (list: readonly string[], value: string) => {
		const at = list.indexOf(value);
		return at < 0 ? list.length : at;
	};
	const rank = (item: T) => {
		const id = idOf(item);
		return place(SUBJECT_ORDER, sensorSubject(id)) * 1000 + place(ORDER, id);
	};
	return [...items].sort((a, b) => rank(a) - rank(b));
}

/** Other words to find a sensor by. */
const WORDS: Record<string, string> = {
	cpu: 'processor load usage',
	mem: 'ram usage',
	swap: 'pagefile virtual ram',
	gpu: 'graphics card nvidia',
	net: 'internet network speed bandwidth traffic',
	disk: 'drive storage space',
	battery: 'power charge',
	host: 'computer',
	ai: 'ai usage quota limit plan tokens anthropic openai',
	audio: 'speaker headphones mute loudness device',
	sound: 'music song beat note tuner bpm',
	bluetooth: 'headphones earbuds mouse keyboard wireless',
	awake: 'caffeine sleep'
};

/** What has to be there before a sensor has a value, for those that most computers lack. */
export function sensorNeeds(id: string): string | undefined {
	if (id === 'cpu.temp') return t('needs LibreHardwareMonitor with its web server on (Windows)');
	if (id.startsWith('sound.')) return t('heard only while a widget shows it and something plays');
	if (id === 'bluetooth.lowest')
		return t('needs a connected Bluetooth device that reports its battery');
	return undefined;
}

export const sensorWords = (id: string): string => WORDS[id.split('.')[0]] ?? '';

const unitOf = (id: string): string =>
	guessSensorFormat(id) === 'percent' ? '%' : guessSensorUnit(id);

type Labelled = { sensor?: string; config?: Record<string, unknown> };
/** The label and unit to change when a widget shows another sensor. Only ones it came with, or that
 * were the old sensor's, follow: what someone typed stays. */
export function relabel(
	{ sensor: from, config = {} }: Labelled,
	to: string,
	defaults: Labelled = {},
	nameOf: (id: string) => string = (id) => sensorName(id) ?? id
): Record<string, unknown> {
	const change: Record<string, unknown> = {};
	if (!from || from === to) return change;
	const { label, unit } = config;
	const fresh = from === defaults.sensor;
	if (label && (label === nameOf(from) || (fresh && label === defaults.config?.label)))
		change.label = nameOf(to);
	if (unit !== undefined && (unit === unitOf(from) || (fresh && unit === defaults.config?.unit)))
		change.unit = unitOf(to);
	return change;
}
