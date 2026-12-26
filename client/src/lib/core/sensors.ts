// Curated list of well-known sensor ids the editor can suggest, plus a helper to
// merge them with whatever the telemetry hub has actually seen live (per-core CPU,
// GPU presence, etc.). Framework-agnostic, unit-tested.

// Curated, STABLE sensor ids (always offered in the picker). Dynamic ids — per-core cpu.core.N
// and per-drive disk.<letter>.* — are intentionally NOT listed here; they surface automatically
// via metadata discovery and the live merge in sensorCatalog (see sensorCatalog). The
// percent ids (mem.used/swap.used/gpu.vram) are kept for backward compat; the byte absolutes
// (mem.total, gpu.vram.used, …) are added alongside them. Mirrors widgetsack/src/sensors.rs.
export const KNOWN_SENSORS = [
	// CPU (cpu.core.N.freq is dynamic — surfaces via the live merge, like cpu.core.N)
	'cpu.total',
	'cpu.freq',
	'cpu.freq.current',
	'cpu.freq.max',
	'cpu.brand',
	'cpu.cores.logical',
	'cpu.cores.physical',
	// Memory (percent + absolute bytes; commit/cache/kernel are Windows-only)
	'mem.used',
	'mem.total',
	'mem.used.bytes',
	'mem.available',
	'mem.free',
	'mem.commit.used',
	'mem.commit.limit',
	'mem.commit.peak',
	'mem.cached',
	'mem.kernel.paged',
	'mem.kernel.nonpaged',
	// Swap / page file
	'swap.used',
	'swap.total',
	'swap.used.bytes',
	'swap.free',
	// Network (rates + cumulative; link/adapter are Windows-only)
	'net.down',
	'net.up',
	'net.total',
	'net.down.total',
	'net.up.total',
	// Counted by the app since it first ran, for the whole computer (data_use.rs)
	'net.down.today',
	'net.up.today',
	'net.today',
	'net.down.month',
	'net.up.month',
	'net.month',
	'net.linkspeed.rx',
	'net.linkspeed.tx',
	'net.adapter',
	'net.state',
	// Active connections (gated; net.conn.list is a JSON sensor consumed by the Connections widget,
	// so it's not in the scalar picker — these totals are)
	'net.conn.list',
	'net.conn.established',
	'net.conn.listening',
	'net.conn.public',
	// Wi-Fi link detail (gated; emitted only while on Wi-Fi)
	'net.wifi.ssid',
	'net.wifi.signal',
	'net.wifi.rssi',
	'net.wifi.rx',
	'net.wifi.tx',
	'net.wifi.band',
	'net.wifi.channel',
	'net.wifi.phy',
	// Recycle Bin (gated)
	'recyclebin.items',
	'recyclebin.bytes',
	// Host (handles/threads/idle are Windows-only)
	'host.uptime',
	'host.procs',
	'host.idle',
	'host.handles',
	'host.threads',
	// Processes — the busiest + hungriest process (gated)
	'proc.list',
	'proc.cpu.top.name',
	'proc.cpu.top.pct',
	'proc.mem.top.name',
	'proc.mem.top.bytes',
	'proc.disk.top.name',
	'proc.disk.top.bytes',
	'proc.gpu.top.name',
	'proc.gpu.top.bytes',
	// AI plans: percent used, read only while shown (crates/telemetry/src/ai_usage.rs)
	'ai.claude.status',
	'ai.codex.status',
	'ai.claude.session',
	'ai.claude.week',
	'ai.codex.session',
	'ai.codex.week',
	'ai.claude.session.left',
	'ai.claude.week.left',
	'ai.codex.session.left',
	'ai.codex.week.left',
	// Sound and Keep awake (widgetsack/src/app_sensors.rs)
	'audio.volume',
	'audio.muted',
	'audio.output',
	// What is playing: heard only while something shows one of these
	'sound.bpm',
	'sound.key',
	'sound.note',
	'sound.pitch',
	'sound.level',
	'awake.on',
	'awake.left',
	// CPU temperature: from LibreHardwareMonitor, when its web server is on
	'cpu.temp',
	'bluetooth.lowest',
	// GPU (without an NVIDIA card: load, memory, temperature and name)
	'gpu.util',
	'gpu.mem.util',
	'gpu.vram',
	'gpu.vram.total',
	'gpu.vram.used',
	'gpu.vram.free',
	'gpu.temp',
	'gpu.clock.core',
	'gpu.clock.mem',
	'gpu.power',
	'gpu.power.limit',
	'gpu.fan',
	'gpu.name',
	// Battery (laptops; emitted only when a battery is present)
	'battery.percent',
	'battery.state',
	'battery.time',
	'battery.rate',
	'battery.capacity.full',
	'battery.capacity.remaining'
];

/** Sorted, de-duped union of the curated list and the live sensor ids. */
const natural = new Intl.Collator('en', { numeric: true }); // cpu.core.2 before cpu.core.10
export function sensorCatalog(live: string[]): string[] {
	return Array.from(new Set([...KNOWN_SENSORS, ...live])).sort(natural.compare);
}
