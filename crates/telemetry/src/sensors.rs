//! System sensors: sample hardware metrics on an interval and emit them to the
//! webview as a `telemetry` batch event.
//!
//! `sysinfo` / `nvml-wrapper` are kept at this edge (adapters, like `listener.rs` for
//! gsmtc); the `SensorValue` / `SensorSample` domain types below cross the bridge and
//! mirror the TS types in `client/src/lib/core/telemetry.ts`. Keep both sides in sync.
//!
//! Emitted ids (mirror `KNOWN_SENSORS` in `core/sensors.ts`):
//! - CPU: `cpu.total` (%), `cpu.core.N` (%), `cpu.freq` (MHz base, sysinfo, gated), `cpu.brand`
//!   (text), `cpu.cores.logical` / `cpu.cores.physical` (counts), `cpu.cores.map` (series: the
//!   physical core each `cpu.core.N` thread runs on, when known). Windows live clock (gated):
//!   `cpu.freq.current` / `cpu.freq.max` (MHz) + per-core `cpu.core.N.freq`.
//! - Memory: `mem.used` (%), `mem.total` / `mem.used.bytes` / `mem.available` / `mem.free`
//!   (bytes). Swap mirrors this: `swap.used` (%), `swap.total` / `swap.used.bytes` / `swap.free`.
//!   Windows commit/cache/kernel (gated): `mem.commit.{used,limit,peak}` / `mem.cached` /
//!   `mem.kernel.{paged,nonpaged}` (bytes).
//! - Network: `net.down` / `net.up` / `net.total` (bytes/s), `net.*.today` / `net.*.month` (data_use.rs),
//!   `net.down.total` / `net.up.total`
//!   (cumulative bytes from the adapters' OS counters — they reset when an adapter resets or Windows restarts).
//!   Primary-adapter detail (Windows, gated): `net.linkspeed.{rx,tx}` (bytes/s), `net.adapter`
//!   (text), `net.state` (text).
//! - Disks (gated, dynamic): capacity `disk.<letter>.{total,free,used}` (bytes) +
//!   `disk.<letter>.used.pct`; live I/O (Windows) `disk.<letter>.{read,write}` (bytes/s) +
//!   `disk.<letter>.busy.pct` (active time).
//! - Host: `host.uptime` (s), `host.procs` (count, gated), `host.idle` (s since last input, Windows),
//!   `host.handles` / `host.threads` (counts, Windows, gated).
//! - Processes (gated, per-metric): `proc.list` (JSON, up to five names by combined CPU share),
//!   the busiest process by CPU — `proc.cpu.top.name` (text) +
//!   `proc.cpu.top.pct` (% of the whole machine); by RAM — `proc.mem.top.name` + `proc.mem.top.bytes`
//!   (RSS); by disk I/O — `proc.disk.top.name` + `proc.disk.top.bytes` (read+write bytes/s); and by GPU
//!   VRAM — `proc.gpu.top.name` + `proc.gpu.top.bytes` (NVML running-process VRAM). Each metric is only
//!   sampled while its widget is mounted.
//! - GPU (gated; NVIDIA through NVML, other cards what windows_gpu.rs can read): `gpu.util` /
//!   `gpu.mem.util` / `gpu.fan` (%), `gpu.vram` (%),
//!   `gpu.vram.{total,used,free}` (bytes), `gpu.temp` (°C), `gpu.clock.{core,mem}` (MHz),
//!   `gpu.power` / `gpu.power.limit` (W — NVML reports mW, divided here), `gpu.name` (text).
//! - Battery (Windows, only when present): `battery.percent` (%), `battery.state` (text),
//!   `battery.time` (s), `battery.rate` (W, signed), `battery.capacity.{full,remaining}` (Wh).
//!
//! The percent ids (`mem.used`, `swap.used`, `gpu.vram`) are kept for backward compat — the byte
//! absolutes are ADDED alongside, never renamed (templates + the ported skins bind the percents).

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::Duration;

use crate::data_use::DataUse;
use nvml_wrapper::{
    Nvml,
    enum_wrappers::device::{Clock, TemperatureSensor},
    error::NvmlError,
};
use sysinfo::{Disks, Networks, ProcessesToUpdate, System};
use widgetsack_core::clock::now_ms;
use widgetsack_core::log;

use crate::demand::{Demand, DemandMap, wanted_after_report};
#[cfg(target_os = "macos")]
use crate::macos_sensors::{battery_samples, idle_seconds};
use crate::samples::{SensorSample, SensorValue};
use crate::{Audience, Telemetry};

/// Base sampling interval. Per-sensor intervals arrive later in Phase 1.
const INTERVAL_MS: u64 = 1000;

/// `used / total` as a 0..100 percentage. Returns 0 when `total` is 0.
fn percent(used: u64, total: u64) -> f64 {
    if total == 0 {
        0.0
    } else {
        used as f64 * 100.0 / total as f64
    }
}

/// VRAM "used" bytes as reported by NVML's v1 memory query (allocated + driver-reserved), which
/// `gpu.vram` / `gpu.vram.used` have always shown. nvml-wrapper 0.11+ reads `nvmlDeviceGetMemoryInfo_v2`,
/// whose `used` excludes the reserved share (and whose `free` is `total - used - reserved`, unchanged).
fn vram_used(allocated: u64, reserved: u64) -> u64 {
    allocated.saturating_add(reserved)
}

/// Convert a per-tick byte delta into a bytes-per-second rate.
/// PURE SEAM: the real span a network byte delta covers. Ticks are skipped while a slow sample runs,
/// and the machine can sleep, so the delta can cover several seconds; dividing by the nominal
/// interval would report a multiple of the true rate. The first sample has no previous refresh.
fn net_interval_ms(since_last_refresh: Option<Duration>) -> u64 {
    since_last_refresh.map_or(INTERVAL_MS, |elapsed| (elapsed.as_millis() as u64).max(1))
}

/// PURE SEAM: whether an interface's traffic counts towards the totals. macOS also lists loopback and
/// the tunnels and bridges that sit on top of a real interface, so their bytes would count twice; its
/// real ones are all called `en<number>`. sysinfo already leaves those out on Windows.
fn counted_interface(name: &str, macos: bool) -> bool {
    !macos
        || name
            .strip_prefix("en")
            .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
}

/// PURE SEAM: whether a Windows interface row is a real adapter: the hardware flag set, the filter
/// driver flag clear (`MIB_IF_ROW2::InterfaceAndOperStatusFlags`). A virtual switch often claims a
/// faster link than the real card, and a filter driver's row copies the card's own counters.
#[cfg(any(target_os = "windows", test))]
fn physical_adapter(flags: u8) -> bool {
    flags & 0b11 == 0b01
}

/// PURE SEAM: the period a process's disk counters cover. `None` when it is unknown or so long that the
/// result says little about now: the first refresh, or one after nobody looked for a while.
fn disk_interval_ms(since_last_refresh: Option<Duration>) -> Option<u64> {
    since_last_refresh
        .map(|elapsed| elapsed.as_millis() as u64)
        .filter(|ms| (1..=INTERVAL_MS * 5).contains(ms))
}

/// PURE SEAM: the bytes a process moved since the last refresh. sysinfo reports everything a process
/// ever moved the first time it sees it; that is no rate.
fn disk_bytes(usage: &sysinfo::DiskUsage) -> u64 {
    let bytes = usage.read_bytes + usage.written_bytes;
    let first_seen = bytes == usage.total_read_bytes + usage.total_written_bytes;
    if first_seen { 0 } else { bytes }
}

/// How long to wait between attempts to (re)acquire the NVIDIA GPU.
const GPU_RETRY: Duration = Duration::from_secs(30);

/// PURE SEAM: errors after which the device handle is dead (driver update/reinstall, TDR reset,
/// driver not yet loaded at autostart) and must be re-acquired; others (NotSupported, …) are per-call.
fn gpu_lost(error: &NvmlError) -> bool {
    matches!(
        error,
        NvmlError::GpuLost | NvmlError::Uninitialized | NvmlError::DriverNotLoaded
    )
}

/// PURE SEAM: whether a GPU (re)acquisition attempt may run now.
fn gpu_retry_due(retry_at: Option<std::time::Instant>, now: std::time::Instant) -> bool {
    retry_at.is_none_or(|at| now >= at)
}

/// Initialize NVML and probe GPU 0. `Ok(None)` = the library loaded but there is no usable device;
/// that handle is dropped (shut down) here rather than kept, so a failed probe holds nothing.
fn acquire_gpu() -> Result<Option<(Nvml, Option<String>)>, NvmlError> {
    let nvml = Nvml::init()?;
    let name = match nvml.device_by_index(0) {
        Ok(device) => device.name().ok().filter(|s| !s.is_empty()),
        Err(_) => return Ok(None),
    };
    Ok(Some((nvml, name)))
}

fn rate_per_sec(bytes: u64, interval_ms: u64) -> f64 {
    if interval_ms == 0 {
        0.0
    } else {
        bytes as f64 * 1000.0 / interval_ms as f64
    }
}

/// Stable sensor id for a per-core CPU usage reading (zero-indexed).
fn core_sensor_id(index: usize) -> String {
    format!("cpu.core.{index}")
}

/// PURE SEAM: the physical core each logical processor belongs to, from one bit mask per core.
/// `None` unless every processor is covered (more than 64, or a partial answer from the OS).
fn thread_cores(core_masks: &[usize], logical: usize) -> Option<Vec<f64>> {
    (0..logical)
        .map(|thread| {
            let bit = 1usize.checked_shl(u32::try_from(thread).ok()?)?;
            core_masks
                .iter()
                .position(|mask| mask & bit != 0)
                .map(|core| core as f64)
        })
        .collect()
}

/// One mask of logical processors per physical core, for the calling thread's processor group.
#[cfg(target_os = "windows")]
fn core_masks(_logical: usize, _physical: usize) -> Vec<usize> {
    use windows::Win32::System::SystemInformation::{
        GetLogicalProcessorInformation, RelationProcessorCore, SYSTEM_LOGICAL_PROCESSOR_INFORMATION,
    };
    let size = std::mem::size_of::<SYSTEM_LOGICAL_PROCESSOR_INFORMATION>();
    let mut bytes = 0u32;
    // SAFETY: no buffer: the call only reports the length it needs (and fails, as expected).
    let _ = unsafe { GetLogicalProcessorInformation(None, &mut bytes) };
    let mut info =
        vec![SYSTEM_LOGICAL_PROCESSOR_INFORMATION::default(); (bytes as usize).div_ceil(size)];
    // SAFETY: `info` holds at least `bytes` bytes of the structure the call fills.
    if info.is_empty()
        || unsafe { GetLogicalProcessorInformation(Some(info.as_mut_ptr()), &mut bytes) }.is_err()
    {
        return Vec::new();
    }
    info.truncate(bytes as usize / size);
    info.iter()
        .filter(|entry| entry.Relationship == RelationProcessorCore)
        .map(|entry| entry.ProcessorMask)
        .collect()
}

/// macOS numbers the threads of a core next to each other, and every core has as many.
#[cfg(not(target_os = "windows"))]
fn core_masks(logical: usize, physical: usize) -> Vec<usize> {
    if physical == 0 || logical > usize::BITS as usize || !logical.is_multiple_of(physical) {
        return Vec::new();
    }
    let threads = logical / physical;
    (0..physical)
        .map(|core| {
            (core * threads..(core + 1) * threads).fold(0, |mask, thread| mask | 1 << thread)
        })
        .collect()
}

/// The `(name, value)` with the greatest value (NaN-safe), or `None` when empty. Pure seam for
/// picking the top process by CPU or memory.
fn top_of(items: &[(String, f64)]) -> Option<&(String, f64)> {
    items
        .iter()
        .max_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal))
}

fn processor_count(fallback: usize) -> usize {
    #[cfg(windows)]
    {
        use windows::Win32::System::Threading::{ALL_PROCESSOR_GROUPS, GetActiveProcessorCount};
        // SAFETY: ALL_PROCESSOR_GROUPS requests the count for the entire machine.
        let count = unsafe { GetActiveProcessorCount(ALL_PROCESSOR_GROUPS) };
        if count != 0 {
            return count as usize;
        }
    }
    fallback.max(1)
}

struct ProcessTimes {
    at: std::time::Instant,
    cpu_ms: HashMap<(u32, u64), u64>, // PID and start time, since Windows recycles PIDs.
}

fn process_share(
    previous: Option<&ProcessTimes>,
    now: std::time::Instant,
    id: (u32, u64),
    cpu_ms: u64,
    processors: usize,
) -> Option<f64> {
    // Only System Idle Process is excluded. Memory counts even without a usable CPU delta.
    if id.0 == 0 {
        return None;
    }
    let Some(previous) = previous else {
        return Some(0.0);
    };
    let elapsed = now.duration_since(previous.at);
    if elapsed.is_zero() || elapsed > Duration::from_secs(5) {
        return Some(0.0);
    }
    let delta = cpu_ms.saturating_sub(*previous.cpu_ms.get(&id).unwrap_or(&cpu_ms));
    let capacity_ms = elapsed.as_secs_f64() * 1000.0 * processors as f64;
    Some(100.0 * delta as f64 / capacity_ms)
}

/// Combine instances before taking the five busiest names. An empty first refresh clears old tracks.
fn process_list(rows: impl IntoIterator<Item = (String, f64, u64)>) -> serde_json::Value {
    let mut totals = HashMap::<String, (f64, u64)>::new();
    for (name, pct, bytes) in rows {
        let sum = totals.entry(name).or_default();
        sum.0 = (sum.0 + pct).min(100.0);
        sum.1 += bytes;
    }
    let mut busy: Vec<_> = totals
        .into_iter()
        .filter(|(_, (pct, _))| *pct > 0.0)
        .collect();
    busy.sort_unstable_by(|(a, (x, _)), (b, (y, _))| y.total_cmp(x).then_with(|| a.cmp(b)));
    busy.into_iter()
        .take(5)
        .map(|(name, (pct, bytes))| serde_json::json!({ "name": name, "pct": pct, "bytes": bytes }))
        .collect()
}

/// Extract `<name>` from a `proc.watch.<name>.{running,count,cpu,mem}` id (the Process Watcher binds
/// these). `None` otherwise. The name can contain dots ("Discord.exe"), so strip the fixed prefix +
/// suffix rather than splitting. Pure.
fn proc_watch_name_of(id: &str) -> Option<&str> {
    let rest = id.strip_prefix("proc.watch.")?;
    for suf in [".running", ".count", ".cpu", ".mem"] {
        if let Some(name) = rest.strip_suffix(suf) {
            return (!name.is_empty()).then_some(name);
        }
    }
    None
}

/// The distinct watched process names from the active set (sorted, deduped). Pure.
fn proc_watch_names(active: &DemandMap) -> Vec<String> {
    let mut set: HashSet<&str> = HashSet::new();
    for ids in active.values() {
        for id in ids {
            if let Some(n) = proc_watch_name_of(id) {
                set.insert(n);
            }
        }
    }
    let mut v: Vec<String> = set.into_iter().map(str::to_string).collect();
    v.sort();
    v
}

/// Case-insensitive process-name match, tolerant of a present/absent ".exe" on either side (so a
/// config of "chrome" or "chrome.exe" both match the "chrome.exe" sysinfo reports). Pure.
fn name_matches(proc_name: &str, watched: &str) -> bool {
    let n = proc_name.to_lowercase();
    let w = watched.to_lowercase();
    n.strip_suffix(".exe").unwrap_or(&n) == w.strip_suffix(".exe").unwrap_or(&w)
}

/// What a sampling tick does given whether the PREVIOUS sample has finished: run, or skip it (the
/// sampler's state is still on the blocking thread). A stuck driver call (NVML during a display
/// switch, a volume IOCTL on a sleeping disk) would otherwise stack a new blocking task per tick.
/// Skips are logged on the first and then every power-of-two, not at 1 Hz. Pure (tested).
#[derive(Default)]
struct OverrunGuard {
    skipped: u32,
}

#[derive(Debug, PartialEq, Eq)]
enum TickPlan {
    /// Sample now; `recovered_after` is how many ticks were skipped since the last run (0 = none).
    Run { recovered_after: u32 },
    /// The previous sample is still running; `log` says whether this skip deserves a log line.
    Skip { log: bool },
}

impl OverrunGuard {
    fn plan(&mut self, previous_done: bool) -> TickPlan {
        if previous_done {
            let recovered_after = self.skipped;
            self.skipped = 0;
            TickPlan::Run { recovered_after }
        } else {
            self.skipped = self.skipped.saturating_add(1);
            TickPlan::Skip {
                log: self.skipped.is_power_of_two(),
            }
        }
    }
}

/// The id slug for a mounted volume, or `None` for one to leave out: a drive letter on Windows, a name
/// elsewhere ("system" for the startup disk).
fn disk_slug(mount: &Path) -> Option<String> {
    if cfg!(target_os = "macos") {
        volume_slug(mount)
    } else {
        disk_letter(mount)
    }
}

/// The slug of a disk worth reporting. A read-only disk image on macOS is a mounted installer: always
/// full, and gone once ejected.
fn shown_disk(disk: &sysinfo::Disk) -> Option<String> {
    let slug = disk_slug(disk.mount_point())?;
    #[cfg(target_os = "macos")]
    if disk.is_read_only() && crate::macos_sensors::is_disk_image(disk.mount_point()) {
        return None;
    }
    Some(slug)
}

/// macOS: `/` → "system", `/Volumes/My Disk` → "my-disk". The rest are the system's own volumes. The
/// slug sits between dots in `disk.<slug>.used`, so it must not contain one.
fn volume_slug(mount: &Path) -> Option<String> {
    if mount == Path::new("/") {
        return Some("system".into());
    }
    let name = mount.strip_prefix("/Volumes").ok()?.to_string_lossy();
    let slug: String = name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { '-' })
        .collect();
    let slug = slug.trim_matches('-');
    (!slug.is_empty()).then(|| slug.to_string())
}

/// The lowercased drive-letter slug for a volume's mount point, e.g. `C:\` → `"c"`. Used to build
/// the dynamic per-disk sensor ids (`disk.<letter>.{total,free,used,used.pct}`). Volumes whose
/// mount point doesn't begin with a letter (rare on Windows) are skipped (returns None).
fn disk_letter(mount: &Path) -> Option<String> {
    let first = mount.to_string_lossy().chars().next()?;
    first
        .is_ascii_alphabetic()
        .then(|| first.to_ascii_lowercase().to_string())
}

/// Win32 `BatteryFlag`: 128 = no system battery (desktop), 255 = unknown / can't read. Treat both
/// as "no battery present" so desktops emit no `battery.*` samples at all.
fn battery_present(flag: u8) -> bool {
    flag != 128 && flag != 255
}

/// Win32 `BatteryLifePercent`: 0..=100, or 255 when unknown → `None`.
fn battery_percent(p: u8) -> Option<f64> {
    (p <= 100).then(|| f64::from(p))
}

/// Win32 `BatteryLifeTime`: seconds of runtime left, or `u32::MAX` (-1) when unknown / on AC → `None`.
fn battery_seconds(t: u32) -> Option<u64> {
    (t != u32::MAX).then(|| u64::from(t))
}

/// A short battery state label from `ACLineStatus` (0 offline, 1 online) and `BatteryFlag`
/// (bit 8 = charging). Charging wins; otherwise on-AC vs discharging by the line status.
fn battery_state(ac_line: u8, flag: u8) -> &'static str {
    if flag & 8 != 0 {
        "charging"
    } else if ac_line == 1 {
        "ac"
    } else if ac_line == 0 {
        "discharging"
    } else {
        "unknown"
    }
}

/// Sample the battery via the Win32 power API. Returns the samples to append, or empty when there
/// is no system battery (desktops) or the call fails. The `GetSystemPowerStatus` syscall is cheap,
/// so this runs every tick (presence-gated) rather than via the active-set gate.
#[cfg(target_os = "windows")]
fn battery_samples(ts: u64) -> Vec<SensorSample> {
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};

    let mut status = SYSTEM_POWER_STATUS::default();
    // SAFETY: GetSystemPowerStatus fills a plain owned POD struct; no aliasing, no lifetime concern.
    if unsafe { GetSystemPowerStatus(&mut status) }.is_err() || !battery_present(status.BatteryFlag)
    {
        return Vec::new();
    }
    let mut out = vec![SensorSample::text(
        "battery.state",
        ts,
        battery_state(status.ACLineStatus, status.BatteryFlag),
    )];
    if let Some(p) = battery_percent(status.BatteryLifePercent) {
        out.push(SensorSample::scalar("battery.percent", ts, p));
    }
    if let Some(secs) = battery_seconds(status.BatteryLifeTime) {
        out.push(SensorSample::scalar("battery.time", ts, secs as f64));
    }
    out
}

/// Other platforms have no battery source.
#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn battery_samples(_ts: u64) -> Vec<SensorSample> {
    Vec::new()
}

/// Page-count × page-size → bytes. `PERFORMANCE_INFORMATION` reports memory in pages, so the
/// commit/cache/kernel-pool fields multiply by `PageSize` (the count fields — handles/threads — do
/// not). Saturating so a pathological product can't wrap.
fn bytes_from_pages(pages: usize, page_size: usize) -> f64 {
    (pages as u64).saturating_mul(page_size as u64) as f64
}

/// Seconds since the last input event, from a 64-bit tick count and the 32-bit
/// `LASTINPUTINFO.dwTime` (a `GetTickCount` value in ms, which wraps every ~49.7 days). The
/// wrapping subtraction on the low 32 bits yields the correct elapsed ms across a wrap.
fn idle_seconds_from(tick_now_ms: u64, last_input_ms: u32) -> u64 {
    u64::from((tick_now_ms as u32).wrapping_sub(last_input_ms)) / 1000
}

/// Windows commit-charge / cache / kernel-pool / handle / thread sensors, from one
/// `GetPerformanceInfo` call. Net-new vs sysinfo (which calls the same API but only derives swap).
#[cfg(target_os = "windows")]
fn perf_info_samples(ts: u64) -> Vec<SensorSample> {
    use windows::Win32::System::ProcessStatus::{GetPerformanceInfo, PERFORMANCE_INFORMATION};

    let cb = std::mem::size_of::<PERFORMANCE_INFORMATION>() as u32;
    let mut pi = PERFORMANCE_INFORMATION {
        cb,
        ..Default::default()
    };
    // SAFETY: pi is a valid owned struct and cb is its byte size; GetPerformanceInfo fills it.
    if unsafe { GetPerformanceInfo(&mut pi, cb) }.is_err() {
        return Vec::new();
    }
    let page = pi.PageSize;
    vec![
        SensorSample::scalar(
            "mem.commit.used",
            ts,
            bytes_from_pages(pi.CommitTotal, page),
        ),
        SensorSample::scalar(
            "mem.commit.limit",
            ts,
            bytes_from_pages(pi.CommitLimit, page),
        ),
        SensorSample::scalar("mem.commit.peak", ts, bytes_from_pages(pi.CommitPeak, page)),
        SensorSample::scalar("mem.cached", ts, bytes_from_pages(pi.SystemCache, page)),
        SensorSample::scalar(
            "mem.kernel.paged",
            ts,
            bytes_from_pages(pi.KernelPaged, page),
        ),
        SensorSample::scalar(
            "mem.kernel.nonpaged",
            ts,
            bytes_from_pages(pi.KernelNonpaged, page),
        ),
        SensorSample::scalar("host.handles", ts, f64::from(pi.HandleCount)),
        SensorSample::scalar("host.threads", ts, f64::from(pi.ThreadCount)),
    ]
}

#[cfg(not(target_os = "windows"))]
fn perf_info_samples(_ts: u64) -> Vec<SensorSample> {
    Vec::new()
}

/// Live per-core / summary CPU clock (MHz) from `CallNtPowerInformation(ProcessorInformation)`.
/// `cpu.freq.current` is the max live (turbo) clock across cores — sysinfo's `cpu.freq` only reports
/// the BASE clock on Windows, so this is the boost clock it can't give. One array call fills the lot.
///
/// Single processor group only: on machines with >64 logical CPUs the call fills just the calling
/// group, so cores beyond it read 0 MHz. Fine for desktops (≤64); not worth multi-group plumbing.
#[cfg(target_os = "windows")]
fn cpu_freq_samples(ts: u64, logical_cores: usize) -> Vec<SensorSample> {
    use windows::Win32::System::Power::{
        CallNtPowerInformation, PROCESSOR_POWER_INFORMATION, ProcessorInformation,
    };

    if logical_cores == 0 {
        return Vec::new();
    }
    let mut info = vec![PROCESSOR_POWER_INFORMATION::default(); logical_cores];
    let out_len = (std::mem::size_of::<PROCESSOR_POWER_INFORMATION>() * logical_cores) as u32;
    // SAFETY: the output buffer is `logical_cores` contiguous PROCESSOR_POWER_INFORMATION and
    // `out_len` is its exact byte length; there is no input buffer.
    let status = unsafe {
        CallNtPowerInformation(
            ProcessorInformation,
            None,
            0,
            Some(info.as_mut_ptr().cast()),
            out_len,
        )
    };
    if status.0 != 0 {
        return Vec::new();
    }
    let mut out = Vec::with_capacity(logical_cores + 2);
    let mut current_max = 0u32;
    let mut rated_max = 0u32;
    for p in &info {
        out.push(SensorSample::scalar(
            format!("cpu.core.{}.freq", p.Number),
            ts,
            f64::from(p.CurrentMhz),
        ));
        current_max = current_max.max(p.CurrentMhz);
        rated_max = rated_max.max(p.MaxMhz);
    }
    out.push(SensorSample::scalar(
        "cpu.freq.current",
        ts,
        f64::from(current_max),
    ));
    out.push(SensorSample::scalar(
        "cpu.freq.max",
        ts,
        f64::from(rated_max),
    ));
    out
}

#[cfg(not(target_os = "windows"))]
fn cpu_freq_samples(_ts: u64, _logical_cores: usize) -> Vec<SensorSample> {
    Vec::new()
}

/// Seconds since the last keyboard/mouse input (Windows), via `GetLastInputInfo` + `GetTickCount64`.
/// `None` on failure / non-Windows. A cheap, always-on AFK signal.
#[cfg(target_os = "windows")]
fn idle_seconds() -> Option<u64> {
    use windows::Win32::System::SystemInformation::GetTickCount64;
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};

    let mut lii = LASTINPUTINFO {
        cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    // SAFETY: lii is a valid owned struct with cbSize set; GetLastInputInfo fills dwTime.
    if unsafe { GetLastInputInfo(&mut lii) }.as_bool() {
        // SAFETY: a plain monotonic counter read, no pointers involved.
        Some(idle_seconds_from(unsafe { GetTickCount64() }, lii.dwTime))
    } else {
        None
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn idle_seconds() -> Option<u64> {
    None
}

/// A snapshot of one volume's cumulative I/O counters (`DISK_PERFORMANCE`), kept between ticks so
/// rates and active-time can be derived from deltas. Times are in 100ns units; bytes are cumulative.
#[derive(Clone, Copy, Default)]
struct DiskIo {
    idle: i64,
    query: i64,
    read: i64,
    written: i64,
}

/// Disk active-time percent over an interval: `1 - idle/elapsed`, clamped to 0..100. `delta_query`
/// is the elapsed 100ns ticks, `delta_idle` the idle 100ns ticks within it.
fn busy_pct(delta_idle: i64, delta_query: i64) -> f64 {
    if delta_query <= 0 {
        return 0.0;
    }
    let active = 1.0 - (delta_idle as f64 / delta_query as f64);
    active.clamp(0.0, 1.0) * 100.0
}

/// Per-disk I/O sensors from a previous and current counter snapshot: `disk.<letter>.busy.pct`
/// (active time) and `disk.<letter>.read` / `.write` (bytes/sec). Pure — the Win32 read is separate.
///
/// The rate denominator is the volume's own `QueryTime` delta (a 100ns system-time stamp captured
/// in the same IOCTL as the byte counters), NOT a fixed tick — so when the I/O gate has been off for
/// a while the byte delta is divided by the real elapsed time it accrued over, never inflating into
/// a spike on the first tick after a gap. `busy.pct` already self-normalizes on the same delta.
fn disk_io_samples_for(letter: &str, ts: u64, prev: DiskIo, cur: DiskIo) -> Vec<SensorSample> {
    let delta_query = cur.query - prev.query; // 100ns ticks of real time between the two snapshots
    let elapsed_ms = (delta_query / 10_000).max(0) as u64;
    vec![
        SensorSample::scalar(
            format!("disk.{letter}.busy.pct"),
            ts,
            busy_pct(cur.idle - prev.idle, delta_query),
        ),
        SensorSample::scalar(
            format!("disk.{letter}.read"),
            ts,
            rate_per_sec((cur.read - prev.read).max(0) as u64, elapsed_ms),
        ),
        SensorSample::scalar(
            format!("disk.{letter}.write"),
            ts,
            rate_per_sec((cur.written - prev.written).max(0) as u64, elapsed_ms),
        ),
    ]
}

/// Decode a NUL-terminated fixed-size UTF-16 buffer (e.g. `MIB_IF_ROW2.Alias`) to a `String`.
fn utf16_to_string(buf: &[u16]) -> String {
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..len])
}

/// Read one volume's cumulative I/O counters via `DeviceIoControl(IOCTL_DISK_PERFORMANCE)`. The
/// volume handle is opened with zero access rights (no admin needed). `None` on any failure.
#[cfg(target_os = "windows")]
fn read_disk_io(letter: &str) -> Option<DiskIo> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::Storage::FileSystem::{
        CreateFileW, FILE_FLAGS_AND_ATTRIBUTES, FILE_SHARE_MODE, FILE_SHARE_READ, FILE_SHARE_WRITE,
        OPEN_EXISTING,
    };
    use windows::Win32::System::IO::DeviceIoControl;
    use windows::Win32::System::Ioctl::{DISK_PERFORMANCE, IOCTL_DISK_PERFORMANCE};
    use windows::core::PCWSTR;

    let path: Vec<u16> = format!("\\\\.\\{}:", letter.to_uppercase())
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    // SAFETY: `path` is a NUL-terminated UTF-16 string; CreateFileW returns Err on an invalid handle.
    let handle = unsafe {
        CreateFileW(
            PCWSTR(path.as_ptr()),
            0,
            FILE_SHARE_MODE(FILE_SHARE_READ.0 | FILE_SHARE_WRITE.0),
            None,
            OPEN_EXISTING,
            FILE_FLAGS_AND_ATTRIBUTES(0),
            None,
        )
    }
    .ok()?;

    let mut perf = DISK_PERFORMANCE::default();
    let mut returned = 0u32;
    // SAFETY: `perf` is a valid owned buffer of the stated size; `handle` is open.
    let res = unsafe {
        DeviceIoControl(
            handle,
            IOCTL_DISK_PERFORMANCE,
            None,
            0,
            Some(std::ptr::from_mut(&mut perf).cast()),
            std::mem::size_of::<DISK_PERFORMANCE>() as u32,
            Some(&mut returned),
            None,
        )
    };
    // SAFETY: close the handle we opened, whatever the IOCTL returned.
    unsafe {
        let _ = CloseHandle(handle);
    }
    res.ok()?;
    Some(DiskIo {
        idle: perf.IdleTime,
        query: perf.QueryTime,
        read: perf.BytesRead,
        written: perf.BytesWritten,
    })
}

#[cfg(not(target_os = "windows"))]
fn read_disk_io(_letter: &str) -> Option<DiskIo> {
    None
}

/// Battery power/energy from `CallNtPowerInformation(SystemBatteryState)`: `battery.rate` (watts,
/// signed — negative = discharging) and `battery.capacity.{full,remaining}` (watt-hours). Empty when
/// no battery is present. Complements the `GetSystemPowerStatus` figures in `battery_samples`.
#[cfg(target_os = "windows")]
fn battery_power_samples(ts: u64) -> Vec<SensorSample> {
    use windows::Win32::System::Power::{
        CallNtPowerInformation, SYSTEM_BATTERY_STATE, SystemBatteryState,
    };

    // SAFETY: a zeroed POD output buffer, filled by CallNtPowerInformation.
    let mut sbs: SYSTEM_BATTERY_STATE = unsafe { std::mem::zeroed() };
    let status = unsafe {
        CallNtPowerInformation(
            SystemBatteryState,
            None,
            0,
            Some(std::ptr::from_mut(&mut sbs).cast()),
            std::mem::size_of::<SYSTEM_BATTERY_STATE>() as u32,
        )
    };
    if status.0 != 0 || !sbs.BatteryPresent {
        return Vec::new();
    }
    let mut out = Vec::new();
    // Rate is mW, signed (reinterpret the u32 as i32); 0x8000_0000 is the "unknown" sentinel.
    let rate = sbs.Rate as i32;
    if rate != i32::MIN {
        out.push(SensorSample::scalar(
            "battery.rate",
            ts,
            f64::from(rate) / 1000.0,
        ));
    }
    if sbs.MaxCapacity != u32::MAX {
        out.push(SensorSample::scalar(
            "battery.capacity.full",
            ts,
            f64::from(sbs.MaxCapacity) / 1000.0,
        ));
    }
    if sbs.RemainingCapacity != u32::MAX {
        out.push(SensorSample::scalar(
            "battery.capacity.remaining",
            ts,
            f64::from(sbs.RemainingCapacity) / 1000.0,
        ));
    }
    out
}

#[cfg(not(target_os = "windows"))]
fn battery_power_samples(_ts: u64) -> Vec<SensorSample> {
    Vec::new()
}

/// Link speed / adapter / connection state of the primary network interface, via one `GetIfTable2`
/// walk. `net.linkspeed.{rx,tx}` are bytes/sec (link speed is bits/s → ÷8, so it's the natural
/// denominator for a `net.down`/`net.up` utilisation bar). `net.state` is always emitted; the
/// primary is the connected, operational physical adapter with the highest receive link speed.
#[cfg(target_os = "windows")]
fn net_link_samples(ts: u64) -> Vec<SensorSample> {
    use windows::Win32::NetworkManagement::IpHelper::{FreeMibTable, GetIfTable2, MIB_IF_TABLE2};
    use windows::Win32::NetworkManagement::Ndis::{IfOperStatusUp, MediaConnectStateConnected};

    let mut table: *mut MIB_IF_TABLE2 = std::ptr::null_mut();
    // SAFETY: GetIfTable2 allocates the table and writes its pointer; we FreeMibTable it below.
    if unsafe { GetIfTable2(&mut table) }.0 != 0 || table.is_null() {
        return Vec::new();
    }
    // SAFETY: on success `table` points to a MIB_IF_TABLE2 followed by `NumEntries` rows.
    let rows = unsafe {
        std::slice::from_raw_parts((*table).Table.as_ptr(), (*table).NumEntries as usize)
    };
    let physical = |r: &windows::Win32::NetworkManagement::IpHelper::MIB_IF_ROW2| {
        physical_adapter(r.InterfaceAndOperStatusFlags._bitfield)
    };
    let any_connected = rows
        .iter()
        .any(|r| physical(r) && r.MediaConnectState == MediaConnectStateConnected);
    let best = rows
        .iter()
        .filter(|r| {
            physical(r)
                && r.OperStatus == IfOperStatusUp
                && r.MediaConnectState == MediaConnectStateConnected
                && r.ReceiveLinkSpeed > 0
        })
        .max_by_key(|r| (r.ReceiveLinkSpeed, r.InOctets));
    let mut out = vec![SensorSample::text(
        "net.state",
        ts,
        if any_connected {
            "connected"
        } else {
            "disconnected"
        },
    )];
    if let Some(r) = best {
        out.push(SensorSample::scalar(
            "net.linkspeed.rx",
            ts,
            (r.ReceiveLinkSpeed / 8) as f64,
        ));
        out.push(SensorSample::scalar(
            "net.linkspeed.tx",
            ts,
            (r.TransmitLinkSpeed / 8) as f64,
        ));
        let name = utf16_to_string(&r.Alias);
        if !name.is_empty() {
            out.push(SensorSample::text("net.adapter", ts, name));
        }
    }
    // SAFETY: free the table allocated by GetIfTable2 (every value we keep is already copied out).
    unsafe { FreeMibTable(table.cast()) };
    out
}

#[cfg(not(target_os = "windows"))]
fn net_link_samples(_ts: u64) -> Vec<SensorSample> {
    Vec::new()
}

/// Discover dynamic identifiers without refreshing disk capacity, I/O, clocks, or GPU values.
/// Lists the mounted volumes, and one may not answer: call it off the UI thread.
pub fn catalog() -> Vec<String> {
    let cores = std::thread::available_parallelism()
        .map(usize::from)
        .unwrap_or(1);
    #[cfg(windows)]
    let drives = {
        // SAFETY: GetLogicalDrives takes no pointers and returns only a drive-letter bitmask.
        let mask = unsafe { windows::Win32::Storage::FileSystem::GetLogicalDrives() };
        (0..26)
            .filter(|bit| mask & (1 << bit) != 0)
            .map(|bit| ((b'a' + bit) as char).to_string())
            .collect::<Vec<_>>()
    };
    #[cfg(not(windows))]
    let drives: Vec<String> = sysinfo::Disks::new_with_refreshed_list()
        .expect(SUPPORTED)
        .iter()
        .filter_map(shown_disk)
        .collect();
    hardware_sensor_catalog(cores, &drives)
}
fn hardware_sensor_catalog(cores: usize, drives: &[String]) -> Vec<String> {
    let mut ids = Vec::new();
    for index in 0..cores {
        ids.push(core_sensor_id(index));
        ids.push(format!("cpu.core.{index}.freq"));
    }
    for letter in drives {
        for metric in [
            "total", "free", "used", "used.pct", "busy.pct", "read", "write",
        ] {
            ids.push(format!("disk.{letter}.{metric}"));
        }
    }
    ids.sort();
    ids.dedup();
    ids
}

/// Is `id` one this sampler reads, rather than one of the peer sources?
fn is_system_id(id: &str) -> bool {
    let family = id.split('.').next().unwrap_or_default();
    [
        "cpu",
        "mem",
        "swap",
        "net",
        "disk",
        "host",
        "battery",
        "gpu",
        "proc",
        "recyclebin",
    ]
    .contains(&family)
        && !id.starts_with("net.ping.")
}

/// What Studio reports while it is seen (`LISTS_SENSORS` in telemetry/source.ts).
const LISTS_SENSORS: &str = "studio.sensors";

/// The windows a system batch is for: those showing any of its readings, which then get all of them
/// (the CPU and disk widgets find their cores and volumes in the batch). Studio does while it is seen, as
/// it lists what there is, and then reports `LISTS_SENSORS`. Nobody at all means there is no reason to
/// sample.
fn system_windows(active: &DemandMap, _reported: bool) -> Vec<String> {
    active
        .iter()
        .filter(|(_, ids)| {
            ids.iter()
                .any(|id| id == "*" || id == LISTS_SENSORS || is_system_id(id))
        })
        .map(|(label, _)| label.clone())
        .collect()
}

/// Should the GPU be sampled this tick? Any active `gpu.*` id (or the `"*"` wildcard) turns the
/// whole NVML block on; nothing else pays for it. A prefix test (not a fixed id list) so new
/// `gpu.*` sensors are covered automatically.
fn gpu_wanted(active: &DemandMap, reported: bool) -> bool {
    wanted_after_report(active, reported, |id| id.starts_with("gpu."))
}

/// Per-metric demand for the "top process" sensors (`proc.<metric>.top.*`). The (gated, expensive)
/// process refresh runs when ANY of these is set; each metric is then emitted only when its own widget
/// is mounted, so a Top-Process(disk) widget never pays to compute the CPU/RAM/GPU tops. The GPU top
/// additionally enumerates NVML's running-process list, so it's gated on `gpu` alone.
#[derive(Clone, Copy, Default)]
struct ProcWants {
    list: bool,
    cpu: bool,
    mem: bool,
    disk: bool,
    gpu: bool,
}
impl ProcWants {
    fn any(&self) -> bool {
        self.list || self.cpu || self.mem || self.disk || self.gpu
    }
}

/// Ids served by the single `GetPerformanceInfo` call (commit charge / cache / kernel pools /
/// handle + thread totals). Gated as a group so the syscall + 8 samples are skipped when unused.
fn is_perf_id(id: &str) -> bool {
    id.starts_with("mem.commit.")
        || id == "mem.cached"
        || id.starts_with("mem.kernel.")
        || id == "host.handles"
        || id == "host.threads"
}

/// Ids served by the single `CallNtPowerInformation(ProcessorInformation)` call (live summary +
/// per-core CPU clock). Gated so the per-tick buffer alloc + syscall are skipped when unused.
fn is_cpufreq_id(id: &str) -> bool {
    id == "cpu.freq.current"
        || id == "cpu.freq.max"
        || (id.starts_with("cpu.core.") && id.ends_with(".freq"))
}

/// Per-disk live I/O ids (active time + read/write throughput). Distinct from the capacity ids
/// (`disk.<letter>.{total,free,used,used.pct}`) so the per-tick volume-handle + IOCTL is skipped
/// unless an I/O meter is mounted.
fn is_disk_io_id(id: &str) -> bool {
    id.starts_with("disk.")
        && (id.ends_with(".busy.pct") || id.ends_with(".read") || id.ends_with(".write"))
}

/// Ids served by the `GetIfTable2` walk (link speed / adapter / connection state). Gated so the
/// interface-table enumeration is skipped when no network-link meter is mounted.
fn is_netlink_id(id: &str) -> bool {
    id.starts_with("net.linkspeed") || id == "net.adapter" || id == "net.state"
}

/// Ids served by the WLAN query (SSID / signal / channel / PHY). Gated so the WLAN handle is only
/// opened when a Wi-Fi meter is mounted.
fn is_wifi_id(id: &str) -> bool {
    id.starts_with("net.wifi")
}

const SUPPORTED: &str = "sysinfo supports this system";

/// Poll system sensors on an interval and emit a `telemetry` batch each tick.
///
/// Cheap, always-on sensors (CPU usage + per-core, memory, swap, network, host counts/uptime) emit
/// every tick. Expensive ones are demand-gated: the NVML block, per-disk enumeration, the process
/// table refresh and the CPU-frequency refresh only run when a matching sensor is requested (or
/// an explicit consumer asked for `"*"`). CPU usage needs two refreshes spaced apart to be non-zero, so init
/// primes it. NVML is optional: if init fails (no NVIDIA driver) GPU sensors are skipped without
/// erroring. Runs until the app exits.
pub async fn run(t: Telemetry) {
    // sysinfo fails only on systems it doesn't support at all.
    let mut sys = System::new().expect(SUPPORTED);
    sys.refresh_cpu_all(); // primes usage + frequency, and loads static CPU info (brand)
    sys.refresh_memory();
    let networks = Networks::new_with_refreshed_list().expect(SUPPORTED);
    let disks = Disks::new_with_refreshed_list().expect(SUPPORTED);

    // Static host facts, read once.
    let cpu_brand = sys
        .cpus()
        .first()
        .map(|c| c.brand().trim().to_string())
        .filter(|s| !s.is_empty());
    let logical_cores = sys.cpus().len();
    let physical_cores = System::physical_core_count().ok();
    let core_map = thread_cores(
        &core_masks(logical_cores, physical_cores.unwrap_or(0)),
        logical_cores,
    );

    // GPU is best-effort: degrade gracefully on machines without NVML/NVIDIA. The library handle is
    // OWNED by the sampler (not leaked): losing the GPU drops it — `nvmlShutdown` + library unload —
    // before the next re-init, so repeated driver resets can't pile up handles.
    let (nvml, gpu_name) = match acquire_gpu() {
        Ok(Some((nvml, name))) => (Some(nvml), name),
        Ok(None) => (None, None),
        // A Mac's GPU is read elsewhere (macos_sensors.rs) and never has NVML.
        Err(_) if cfg!(target_os = "macos") => (None, None),
        Err(err) => {
            log::warn("sensors", "GPU sensors disabled (NVML init failed)")
                .field("error", err)
                .emit();
            (None, None)
        }
    };
    let gpu_retry_at = nvml
        .is_none()
        .then(|| std::time::Instant::now() + GPU_RETRY);

    let mut sampler = Some(Sampler {
        t: t.clone(),
        sys,
        networks,
        networks_refreshed: None,
        processes_refreshed: None,
        list_times: None,
        disks,
        disk_io_prev: HashMap::new(),
        cpu_brand,
        logical_cores,
        physical_cores,
        core_map,
        nvml,
        gpu_name,
        gpu_retry_at,
        #[cfg(windows)]
        windows_gpu: None,
        #[cfg(windows)]
        windows_gpu_retry_at: None,
        recyclebin_cadence: crate::recyclebin::PollCadence::default(),
        data_use: DataUse::open(t.plugin_config("data_use").ok()),
    });
    // The sample in progress (the sampler's state travels with it and comes back on completion).
    let mut in_flight: Option<tokio::task::JoinHandle<Sampler>> = None;
    let mut overrun = OverrunGuard::default();

    let mut ticker = tokio::time::interval(Duration::from_millis(INTERVAL_MS));
    // A late tick (the runtime was starved, the machine slept) must not be followed by a burst of
    // catch-up ticks: just resume the cadence from now.
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        let nobody = |demand: &Demand| demand.read(system_windows).is_empty();
        let resumed = nobody(&t.demand);
        if resumed {
            t.demand
                .until(|demand| (!nobody(demand)).then_some(()))
                .await;
            ticker.reset_after(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
        } else {
            ticker.tick().await;
        }
        // Sampling is BLOCKING work (sysinfo refreshes, NVML, disk IOCTLs, WMI-ish Win32 queries) and
        // runs on the blocking pool, never on a runtime worker. If the previous sample is still
        // running (a wedged driver call), skip this tick rather than stacking another task.
        let previous_done = in_flight.as_ref().is_none_or(|h| h.is_finished());
        match overrun.plan(previous_done) {
            TickPlan::Skip { log: true } => {
                log::warn("sensors", "sample still running; skipping tick")
                    .field("skipped", overrun.skipped)
                    .emit();
                continue;
            }
            TickPlan::Skip { log: false } => continue,
            TickPlan::Run { recovered_after } => {
                if recovered_after > 0 {
                    log::info("sensors", "sampling recovered")
                        .field("skipped_ticks", recovered_after)
                        .emit();
                }
            }
        }
        if let Some(handle) = in_flight.take() {
            match handle.await {
                Ok(s) => sampler = Some(s),
                Err(err) => {
                    // A panic inside a sensor read took the sampler state with it; stop cleanly
                    // rather than spin (the panic itself is already in the log via the hook).
                    log::error("sensors", "sampler task failed; system sensors stopped")
                        .field("error", err)
                        .emit();
                    return;
                }
            }
        }
        let Some(mut s) = sampler.take() else {
            continue;
        };
        in_flight = Some(tokio::task::spawn_blocking(move || {
            if resumed {
                s.restart();
            } else {
                s.sample_once();
            }
            s
        }));
    }
}

/// Everything one sampling pass needs, bundled so it can move onto the blocking pool and back
/// (`run`). `sample_once` is the former loop body, unchanged.
struct Sampler {
    t: Telemetry,
    sys: System,
    networks: Networks,
    /// When `networks` was last refreshed: its byte deltas span the time since then.
    networks_refreshed: Option<std::time::Instant>,
    /// When the processes were last refreshed: their disk counters span the time since then.
    processes_refreshed: Option<std::time::Instant>,
    list_times: Option<ProcessTimes>,
    disks: Disks,
    /// Previous per-volume I/O counters, keyed by drive letter — disk rates/active-time are deltas.
    disk_io_prev: HashMap<String, DiskIo>,
    cpu_brand: Option<String>,
    logical_cores: usize,
    physical_cores: Option<usize>,
    /// The physical core of each logical processor, when the OS says.
    core_map: Option<Vec<f64>>,
    /// The owned NVML library handle, `Some` only while GPU 0 is acquired. `None` until a successful
    /// init, and again after the GPU was lost — dropping it shuts NVML down and unloads the library,
    /// so a recovery never stacks a second live handle on the old one. The `Device` is re-fetched
    /// from it each pass (a cheap handle lookup) instead of being stored, which is what lets the
    /// sampler own the library rather than leak it to `'static` for the borrow.
    nvml: Option<Nvml>,
    gpu_name: Option<String>,
    /// Earliest time to retry acquiring the GPU while `nvml` is `None`.
    gpu_retry_at: Option<std::time::Instant>,
    /// The card as Windows reads it, while there is no NVML and a widget shows it.
    #[cfg(windows)]
    windows_gpu: Option<crate::windows_gpu::WindowsGpu>,
    #[cfg(windows)]
    windows_gpu_retry_at: Option<std::time::Instant>,
    recyclebin_cadence: crate::recyclebin::PollCadence,
    data_use: DataUse,
}

impl Sampler {
    /// Begin again after nobody looked: CPU load, transfer rates and disk activity cover the time since
    /// the previous reading, which would otherwise be the whole pause.
    fn restart(&mut self) {
        self.sys.refresh_cpu_usage();
        self.networks.refresh(true);
        self.networks_refreshed = Some(std::time::Instant::now());
        self.disk_io_prev.clear();
        self.list_times = None;
        self.recyclebin_cadence = Default::default();
    }

    /// One full sampling pass: refresh, build the batch, emit `telemetry`.
    fn sample_once(&mut self) {
        let Sampler {
            t,
            sys,
            networks,
            networks_refreshed,
            processes_refreshed,
            list_times,
            disks,
            disk_io_prev,
            cpu_brand,
            logical_cores,
            physical_cores,
            core_map,
            nvml,
            gpu_name,
            gpu_retry_at,
            #[cfg(windows)]
            windows_gpu,
            #[cfg(windows)]
            windows_gpu_retry_at,
            recyclebin_cadence,
            data_use,
        } = self;
        let logical_cores = *logical_cores;
        let physical_cores = *physical_cores;

        // Opt-in per-subsystem CPU timing for the Diagnostics panel (inert unless the panel enabled it).
        let timings = &t.timings;

        {
            let _t = timings.start("sensors.base");
            sys.refresh_cpu_usage();
            sys.refresh_memory();
            networks.refresh(true);
        }
        let refreshed = std::time::Instant::now();
        let net_ms = net_interval_ms(networks_refreshed.map(|at| refreshed - at));
        *networks_refreshed = Some(refreshed);

        let ts = now_ms();

        let total_mem = sys.total_memory();
        let used_mem = sys.used_memory();
        let total_swap = sys.total_swap();
        let used_swap = sys.used_swap();

        let (mut down, mut up, mut down_total, mut up_total) = (0u64, 0u64, 0u64, 0u64);
        let mut counters = Vec::new();
        for (name, data) in networks.iter() {
            if counted_interface(&name.to_string_lossy(), cfg!(target_os = "macos")) {
                down += data.received();
                up += data.transmitted();
                down_total += data.total_received();
                up_total += data.total_transmitted();
                counters.push((
                    name.to_string_lossy().into_owned(),
                    [data.total_received(), data.total_transmitted()],
                ));
            }
        }

        let mut batch = vec![
            // CPU
            SensorSample::scalar("cpu.total", ts, f64::from(sys.global_cpu_usage())),
            SensorSample::scalar("cpu.cores.logical", ts, logical_cores as f64),
            // Memory: percent (back-compat) + absolute bytes
            SensorSample::scalar("mem.used", ts, percent(used_mem, total_mem)),
            SensorSample::scalar("mem.total", ts, total_mem as f64),
            SensorSample::scalar("mem.used.bytes", ts, used_mem as f64),
            SensorSample::scalar("mem.available", ts, sys.available_memory() as f64),
            SensorSample::scalar("mem.free", ts, sys.free_memory() as f64),
            // Swap / page file: percent (back-compat) + absolute bytes
            SensorSample::scalar("swap.used", ts, percent(used_swap, total_swap)),
            SensorSample::scalar("swap.total", ts, total_swap as f64),
            SensorSample::scalar("swap.used.bytes", ts, used_swap as f64),
            SensorSample::scalar("swap.free", ts, sys.free_swap() as f64),
            // Network: live rates + cumulative byte counters
            SensorSample::scalar("net.down", ts, rate_per_sec(down, net_ms)),
            SensorSample::scalar("net.up", ts, rate_per_sec(up, net_ms)),
            SensorSample::scalar("net.total", ts, rate_per_sec(down + up, net_ms)),
            SensorSample::scalar("net.down.total", ts, down_total as f64),
            SensorSample::scalar("net.up.total", ts, up_total as f64),
        ];
        batch.extend(data_use.sample(ts, &counters));

        if let Ok(uptime) = System::uptime() {
            batch.push(SensorSample::scalar("host.uptime", ts, uptime as f64));
        }

        if let Some(p) = physical_cores {
            batch.push(SensorSample::scalar("cpu.cores.physical", ts, p as f64));
        }
        if let Some(map) = core_map {
            batch.push(SensorSample {
                sensor: "cpu.cores.map".into(),
                ts_ms: ts,
                value: SensorValue::Series(map.clone()),
            });
        }
        if let Some(brand) = &cpu_brand {
            batch.push(SensorSample::text("cpu.brand", ts, brand.clone()));
        }

        for (i, cpu) in sys.cpus().iter().enumerate() {
            batch.push(SensorSample::scalar(
                core_sensor_id(i),
                ts,
                f64::from(cpu.usage()),
            ));
        }

        // Compute all demand-gates under ONE brief lock, then DROP it before any expensive I/O
        // (NVML, process enumeration, disk refresh, frequency refresh) — the std Mutex must never be
        // held across an await or a blocking driver call.
        #[allow(clippy::type_complexity)]
        let (
            want_gpu,
            want_disks,
            want_disk_io,
            want_procs,
            proc_w,
            proc_watch,
            want_freq,
            want_perf,
            want_cpufreq,
            want_netlink,
            want_conns,
            want_wifi,
            want_recyclebin,
        ) = t.demand.read(|g, reported| {
            let pw = |p: &str| wanted_after_report(g, reported, |id| id.starts_with(p));
            (
                gpu_wanted(g, reported),
                wanted_after_report(g, reported, |id| id.starts_with("disk.")),
                wanted_after_report(g, reported, is_disk_io_id),
                wanted_after_report(g, reported, |id| id == "host.procs"),
                ProcWants {
                    list: wanted_after_report(g, reported, |id| id == "proc.list"),
                    cpu: pw("proc.cpu.top"),
                    mem: pw("proc.mem.top"),
                    disk: pw("proc.disk.top"),
                    gpu: pw("proc.gpu.top"),
                },
                proc_watch_names(g),
                wanted_after_report(g, reported, |id| id == "cpu.freq"),
                wanted_after_report(g, reported, is_perf_id),
                wanted_after_report(g, reported, is_cpufreq_id),
                wanted_after_report(g, reported, is_netlink_id),
                wanted_after_report(g, reported, |id| id.starts_with("net.conn")),
                wanted_after_report(g, reported, is_wifi_id),
                wanted_after_report(g, reported, |id| id.starts_with("recyclebin")),
            )
        });
        let want_proctop = proc_w.any();
        if !proc_w.list {
            *list_times = None;
        }

        // host.idle is a single cheap syscall — always-on, like host.uptime / battery.
        if let Some(secs) = idle_seconds() {
            batch.push(SensorSample::scalar("host.idle", ts, secs as f64));
        }

        if want_freq {
            sys.refresh_cpu_frequency();
            if let Some(cpu) = sys.cpus().first() {
                batch.push(SensorSample::scalar("cpu.freq", ts, cpu.frequency() as f64));
            }
        }

        if want_procs || want_proctop || !proc_watch.is_empty() {
            let _t = timings.start("sensors.process");
            let n = sys.refresh_processes(ProcessesToUpdate::All, true);
            let refreshed = std::time::Instant::now();
            let disk_ms = disk_interval_ms(processes_refreshed.map(|at| refreshed - at));
            *processes_refreshed = Some(refreshed);
            if want_procs {
                batch.push(SensorSample::scalar("host.procs", ts, n as f64));
            }
            // sysinfo's per-process cpu_usage sums across cores (can exceed 100%); divide by the logical
            // core count so it reads as "% of the whole machine", like cpu.total. Shared by top + watch.
            let ncpu = sys.cpus().len().max(1) as f64;

            // Process Watcher: for each watched name, aggregate every matching process (a browser has
            // many) into a running flag + summed CPU% + summed RAM + a count.
            for watched in &proc_watch {
                let mut cpu = 0.0_f64;
                let mut mem = 0.0_f64;
                let mut count = 0u32;
                for proc in sys.processes().values() {
                    if name_matches(&proc.name().to_string_lossy(), watched) {
                        cpu += proc.cpu_usage() as f64 / ncpu;
                        mem += proc.memory() as f64;
                        count += 1;
                    }
                }
                batch.push(SensorSample::scalar(
                    format!("proc.watch.{watched}.running"),
                    ts,
                    if count > 0 { 1.0 } else { 0.0 },
                ));
                batch.push(SensorSample::scalar(
                    format!("proc.watch.{watched}.count"),
                    ts,
                    count as f64,
                ));
                if count > 0 {
                    batch.push(SensorSample::scalar(
                        format!("proc.watch.{watched}.cpu"),
                        ts,
                        cpu,
                    ));
                    batch.push(SensorSample::scalar(
                        format!("proc.watch.{watched}.mem"),
                        ts,
                        mem,
                    ));
                }
            }

            if want_proctop {
                // The busiest process by CPU / RAM / disk I/O — the "what's eating my machine" sensors.
                // One pass builds only the rankings whose widget is mounted (proc_w.*). disk_usage is the
                // read+written bytes since the last refresh.
                let mut by_cpu: Vec<(String, f64)> = Vec::new();
                let mut list = Vec::new();
                let mut cpu_ms = HashMap::new();
                let processors = proc_w.list.then(|| processor_count(logical_cores));
                let mut by_mem: Vec<(String, f64)> = Vec::new();
                let mut by_disk: Vec<(String, f64)> = Vec::new();
                for proc in sys.processes().values() {
                    let name = proc.name().to_string_lossy().to_string();
                    if name.is_empty() {
                        continue;
                    }
                    if proc_w.cpu {
                        by_cpu.push((name.clone(), proc.cpu_usage() as f64 / ncpu));
                    }
                    if let Some(processors) = processors {
                        let id = (proc.pid().as_u32(), proc.start_time());
                        let ms = proc.accumulated_cpu_time();
                        cpu_ms.insert(id, ms);
                        if let Some(pct) =
                            process_share(list_times.as_ref(), refreshed, id, ms, processors)
                        {
                            list.push((name.clone(), pct, proc.memory()));
                        }
                    }
                    if proc_w.mem {
                        by_mem.push((name.clone(), proc.memory() as f64));
                    }
                    if proc_w.disk
                        && let Some(ms) = disk_ms
                    {
                        by_disk.push((name, rate_per_sec(disk_bytes(&proc.disk_usage()), ms)));
                    }
                }
                if proc_w.list {
                    *list_times = Some(ProcessTimes {
                        at: refreshed,
                        cpu_ms,
                    });
                    batch.push(SensorSample {
                        sensor: "proc.list".into(),
                        ts_ms: ts,
                        value: SensorValue::Json(process_list(list)),
                    });
                }
                // Skip the first gated tick's misleading sample: sysinfo CPU% needs two refreshes, so
                // the first reads 0 for every process and top_of would pick an arbitrary one. Emit only
                // once there's a real (>0) busiest process; memory is valid from the first refresh.
                if proc_w.cpu
                    && let Some((name, pct)) = top_of(&by_cpu)
                    && *pct > 0.0
                {
                    batch.push(SensorSample::text("proc.cpu.top.name", ts, name.clone()));
                    batch.push(SensorSample::scalar("proc.cpu.top.pct", ts, *pct));
                }
                if proc_w.mem
                    && let Some((name, bytes)) = top_of(&by_mem)
                {
                    batch.push(SensorSample::text("proc.mem.top.name", ts, name.clone()));
                    batch.push(SensorSample::scalar("proc.mem.top.bytes", ts, *bytes));
                }
                // Like CPU, disk rates need two refreshes — emit only once there's real I/O.
                if proc_w.disk
                    && let Some((name, bytes)) = top_of(&by_disk)
                    && *bytes > 0.0
                {
                    batch.push(SensorSample::text("proc.disk.top.name", ts, name.clone()));
                    batch.push(SensorSample::scalar("proc.disk.top.bytes", ts, *bytes));
                }
            }
        }

        if want_disks || want_disk_io {
            let _t = timings.start("sensors.disk");
            disks.refresh(true);
            for disk in disks.iter() {
                let Some(letter) = shown_disk(disk) else {
                    continue;
                };
                if want_disks {
                    let total = disk.total_space();
                    let avail = disk.available_space();
                    let used = total.saturating_sub(avail);
                    batch.push(SensorSample::scalar(
                        format!("disk.{letter}.total"),
                        ts,
                        total as f64,
                    ));
                    batch.push(SensorSample::scalar(
                        format!("disk.{letter}.free"),
                        ts,
                        avail as f64,
                    ));
                    batch.push(SensorSample::scalar(
                        format!("disk.{letter}.used"),
                        ts,
                        used as f64,
                    ));
                    batch.push(SensorSample::scalar(
                        format!("disk.{letter}.used.pct"),
                        ts,
                        percent(used, total),
                    ));
                }
                // Live I/O needs a previous snapshot for the delta — first sighting just seeds it.
                if want_disk_io && let Some(cur) = read_disk_io(&letter) {
                    if let Some(&prev) = disk_io_prev.get(&letter) {
                        batch.extend(disk_io_samples_for(&letter, ts, prev, cur));
                    }
                    disk_io_prev.insert(letter, cur);
                }
            }
        }

        let now = std::time::Instant::now();
        if want_gpu && nvml.is_none() && gpu_retry_due(*gpu_retry_at, now) {
            // Best-effort recovery: the driver was not ready at autostart, or was updated/reset.
            // `nvml` is `None` here, so any previous library handle was already dropped (shut down).
            *gpu_retry_at = Some(now + GPU_RETRY);
            if let Ok(Some((lib, name))) = acquire_gpu() {
                *nvml = Some(lib);
                *gpu_name = name;
                log::info("sensors", "GPU sensors available").emit();
            }
        }
        let mut lost = false;
        let device = match nvml
            .as_ref()
            .filter(|_| want_gpu)
            .map(|n| n.device_by_index(0))
        {
            Some(Ok(device)) => Some(device),
            Some(Err(err)) => {
                lost = gpu_lost(&err);
                None
            }
            None => None,
        };
        if let Some(device) = &device {
            let _t = timings.start("sensors.gpu");
            match device.utilization_rates() {
                Ok(util) => {
                    batch.push(SensorSample::scalar("gpu.util", ts, f64::from(util.gpu)));
                    batch.push(SensorSample::scalar(
                        "gpu.mem.util",
                        ts,
                        f64::from(util.memory),
                    ));
                }
                Err(err) => lost = gpu_lost(&err),
            }
            if let Ok(mem) = device.memory_info() {
                let used = vram_used(mem.used, mem.reserved);
                batch.push(SensorSample::scalar(
                    "gpu.vram",
                    ts,
                    percent(used, mem.total),
                ));
                batch.push(SensorSample::scalar("gpu.vram.total", ts, mem.total as f64));
                batch.push(SensorSample::scalar("gpu.vram.used", ts, used as f64));
                batch.push(SensorSample::scalar("gpu.vram.free", ts, mem.free as f64));
            }
            if let Ok(temp) = device.temperature(TemperatureSensor::Gpu) {
                batch.push(SensorSample::scalar("gpu.temp", ts, f64::from(temp)));
            }
            if let Ok(mhz) = device.clock_info(Clock::Graphics) {
                batch.push(SensorSample::scalar("gpu.clock.core", ts, f64::from(mhz)));
            }
            if let Ok(mhz) = device.clock_info(Clock::Memory) {
                batch.push(SensorSample::scalar("gpu.clock.mem", ts, f64::from(mhz)));
            }
            // NVML reports power in milliwatts; emit watts. NotSupported on some boards → skip.
            if let Ok(mw) = device.power_usage() {
                batch.push(SensorSample::scalar(
                    "gpu.power",
                    ts,
                    f64::from(mw) / 1000.0,
                ));
            }
            if let Ok(mw) = device.enforced_power_limit() {
                batch.push(SensorSample::scalar(
                    "gpu.power.limit",
                    ts,
                    f64::from(mw) / 1000.0,
                ));
            }
            // fan_speed is a driver setpoint percent; frequently NotSupported on laptop GPUs.
            if let Ok(pct) = device.fan_speed(0) {
                batch.push(SensorSample::scalar("gpu.fan", ts, f64::from(pct)));
            }
            if let Some(name) = &gpu_name {
                batch.push(SensorSample::text("gpu.name", ts, name.clone()));
            }
            if proc_w.gpu {
                // Top process by GPU VRAM. NVML's running-process lists give (pid, used VRAM); the pid
                // → name comes from the process table refreshed above (proc.gpu.top is a `proc.*` id, so
                // want_proctop ran the refresh). Graphics + compute lists are merged (a pid can be in
                // both); the hungriest wins. Util-per-process needs a fragile timestamp API, so VRAM —
                // reliably reported — is the rank.
                use nvml_wrapper::enums::device::UsedGpuMemory;
                let mut procs = device.running_graphics_processes().unwrap_or_default();
                procs.extend(device.running_compute_processes().unwrap_or_default());
                let mut seen: HashSet<u32> = HashSet::new();
                let mut by_vram: Vec<(String, f64)> = Vec::new();
                for p in procs {
                    if !seen.insert(p.pid) {
                        continue;
                    }
                    if let UsedGpuMemory::Used(bytes) = p.used_gpu_memory {
                        let name = sys
                            .process(sysinfo::Pid::from_u32(p.pid))
                            .map(|pr| pr.name().to_string_lossy().to_string())
                            .unwrap_or_else(|| format!("pid {}", p.pid));
                        by_vram.push((name, bytes as f64));
                    }
                }
                if let Some((name, bytes)) = top_of(&by_vram)
                    && *bytes > 0.0
                {
                    batch.push(SensorSample::text("proc.gpu.top.name", ts, name.clone()));
                    batch.push(SensorSample::scalar("proc.gpu.top.bytes", ts, *bytes));
                }
            }
        }
        if lost {
            // The driver went away under us: release this NVML handle (drop → nvmlShutdown + unload)
            // and re-initialize on the retry cadence.
            log::warn("sensors", "GPU lost; retrying NVML").emit();
            *nvml = None;
            *gpu_retry_at = Some(now + GPU_RETRY);
        }

        // Cards without NVML.
        #[cfg(windows)]
        if want_gpu && nvml.is_none() {
            let _t = timings.start("sensors.gpu");
            if windows_gpu.is_none() && gpu_retry_due(*windows_gpu_retry_at, now) {
                *windows_gpu_retry_at = Some(now + GPU_RETRY);
                *windows_gpu = crate::windows_gpu::WindowsGpu::open();
            }
            match windows_gpu.as_ref().map(|gpu| gpu.samples(ts)) {
                Some(Some(samples)) => batch.extend(samples),
                Some(None) => *windows_gpu = None,
                None => {}
            }
        } else {
            *windows_gpu = None;
        }

        #[cfg(target_os = "macos")]
        if want_gpu {
            let _t = timings.start("sensors.gpu");
            batch.extend(crate::macos_sensors::gpu_samples(ts));
        }

        if want_perf {
            let _t = timings.start("sensors.perf");
            batch.extend(perf_info_samples(ts));
        }
        if want_cpufreq {
            let _t = timings.start("sensors.cpufreq");
            batch.extend(cpu_freq_samples(ts, logical_cores));
        }
        if want_netlink {
            let _t = timings.start("sensors.netlink");
            batch.extend(net_link_samples(ts));
        }
        if want_conns {
            let _t = timings.start("sensors.netconn");
            batch.extend(crate::netconn::connection_samples(ts));
        }
        if want_wifi {
            let _t = timings.start("sensors.wifi");
            batch.extend(crate::wifi::wifi_samples(ts));
        }
        if recyclebin_cadence.due(want_recyclebin, std::time::Instant::now()) {
            let _t = timings.start("sensors.recyclebin");
            batch.extend(crate::recyclebin::recyclebin_samples(ts));
        }
        // Battery is cheap + presence-gated (empty on desktops), like host.idle — always-on.
        batch.extend(battery_samples(ts));
        batch.extend(battery_power_samples(ts));

        t.emit_to(&batch, Audience::Windows(&t.demand.read(system_windows)));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::demand::demand_map as active;

    #[test]
    fn system_batches_go_to_the_windows_that_show_one() {
        let windows = |entries| {
            let mut labels = system_windows(&active(entries), true);
            labels.sort();
            labels
        };
        assert!(windows(&[("main", &["ha.light", "net.ping.host.ms", "weather.temp"])]).is_empty());
        assert_eq!(
            windows(&[
                ("main", &["ha.light"]),
                ("overlay-1", &["net.down"]),
                ("overlay-2", &["*"]),
                ("studio", &[LISTS_SENSORS]),
            ]),
            ["overlay-1", "overlay-2", "studio"]
        );
        // Studio is minimized: it reports nothing, and the readings can stop.
        assert!(windows(&[("studio", &[])]).is_empty());
        for id in hardware_sensor_catalog(2, &["c".into()]) {
            assert!(is_system_id(&id), "{id}");
        }
    }

    #[test]
    fn hardware_catalog_discovers_ids_without_samples() {
        let ids = hardware_sensor_catalog(2, &["c", "z", "c"].map(String::from));
        assert!(ids.contains(&"cpu.core.1.freq".to_string()));
        assert!(ids.contains(&"disk.z.read".to_string()));
        assert!(!ids.contains(&"cpu.core.2".to_string()));
        assert_eq!(ids.len(), 18);
        assert!(hardware_sensor_catalog(0, &[]).is_empty());
    }

    #[test]
    fn overrun_guard_skips_while_busy_logs_sparsely_and_reports_recovery() {
        let mut g = OverrunGuard::default();
        assert_eq!(g.plan(true), TickPlan::Run { recovered_after: 0 });
        // A wedged sample: the first skip and every power-of-two skip log, the rest are silent.
        assert_eq!(g.plan(false), TickPlan::Skip { log: true }); // 1
        assert_eq!(g.plan(false), TickPlan::Skip { log: true }); // 2
        assert_eq!(g.plan(false), TickPlan::Skip { log: false }); // 3
        assert_eq!(g.plan(false), TickPlan::Skip { log: true }); // 4
        assert_eq!(g.plan(false), TickPlan::Skip { log: false }); // 5
        // Once it finishes, the run reports how many ticks were lost and the count resets.
        assert_eq!(g.plan(true), TickPlan::Run { recovered_after: 5 });
        assert_eq!(g.plan(true), TickPlan::Run { recovered_after: 0 });
    }

    #[test]
    fn vram_used_counts_the_driver_reserved_share_like_nvml_v1() {
        // 8 GiB card: 3 GiB allocated + 0.5 GiB reserved → v1 "used" was 3.5 GiB.
        assert_eq!(vram_used(3 << 30, 512 << 20), (3 << 30) + (512 << 20));
        assert_eq!(vram_used(u64::MAX, 1), u64::MAX);
    }

    #[test]
    fn percent_is_a_ratio_and_zero_without_a_total() {
        assert_eq!(percent(50, 200), 25.0);
        assert_eq!(percent(5, 0), 0.0);
    }

    #[test]
    fn gpu_recovery_retries_only_dead_handles_on_its_cadence() {
        assert!(gpu_lost(&NvmlError::GpuLost));
        assert!(gpu_lost(&NvmlError::Uninitialized));
        assert!(gpu_lost(&NvmlError::DriverNotLoaded));
        assert!(!gpu_lost(&NvmlError::NotSupported));
        let now = std::time::Instant::now();
        assert!(gpu_retry_due(None, now));
        assert!(gpu_retry_due(Some(now), now));
        assert!(!gpu_retry_due(Some(now + GPU_RETRY), now));
    }

    #[test]
    fn network_rates_divide_by_the_real_refresh_span() {
        assert_eq!(net_interval_ms(None), INTERVAL_MS);
        assert_eq!(net_interval_ms(Some(Duration::from_millis(2_300))), 2_300);
        assert_eq!(net_interval_ms(Some(Duration::ZERO)), 1);
        // 2 MB over a 2 s span (one skipped tick) is 1 MB/s, not 2 MB/s.
        let span = net_interval_ms(Some(Duration::from_secs(2)));
        assert_eq!(rate_per_sec(2_000_000, span), 1_000_000.0);
    }

    #[test]
    fn network_totals_leave_out_loopback_tunnels_and_bridges_on_macos() {
        for real in ["en0", "en12"] {
            assert!(counted_interface(real, true), "{real}");
        }
        for other in ["lo0", "utun4", "bridge0", "awdl0", "llw0", "ipsec0", "en"] {
            assert!(!counted_interface(other, true), "{other}");
        }
        assert!(counted_interface("Ethernet", false));
    }

    #[test]
    fn only_hardware_adapters_describe_the_windows_connection() {
        assert!(physical_adapter(0b01));
        assert!(physical_adapter(0b101), "other flags don't matter");
        assert!(!physical_adapter(0b00), "virtual switch");
        assert!(!physical_adapter(0b11), "filter driver on a real card");
    }

    #[test]
    fn process_disk_rates_skip_the_first_sight_and_a_long_gap() {
        assert_eq!(disk_interval_ms(None), None);
        assert_eq!(
            disk_interval_ms(Some(Duration::from_millis(1500))),
            Some(1500)
        );
        assert_eq!(disk_interval_ms(Some(Duration::from_secs(600))), None);
        let usage = |read_bytes, total_read_bytes| sysinfo::DiskUsage {
            read_bytes,
            total_read_bytes,
            written_bytes: 0,
            total_written_bytes: 0,
        };
        assert_eq!(disk_bytes(&usage(5_000_000_000, 5_000_000_000)), 0);
        assert_eq!(disk_bytes(&usage(300, 5_000_000_000)), 300);
    }

    #[test]
    fn rate_per_sec_scales_to_one_second() {
        assert_eq!(rate_per_sec(1000, 1000), 1000.0);
        assert_eq!(rate_per_sec(2000, 500), 4000.0);
        assert_eq!(rate_per_sec(100, 0), 0.0);
    }

    #[test]
    fn thread_cores_maps_each_thread_to_its_core() {
        // Two cores with two threads each, then two with one (a hybrid CPU).
        let map = thread_cores(&[0b11, 0b1100, 0b1_0000, 0b10_0000], 6);
        assert_eq!(map, Some(vec![0.0, 0.0, 1.0, 1.0, 2.0, 3.0]));
        assert_eq!(thread_cores(&[0b11], 3), None); // one thread unaccounted for
        assert_eq!(thread_cores(&[usize::MAX], 65), None); // beyond one processor group
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn core_masks_pairs_neighbouring_threads() {
        assert_eq!(core_masks(4, 2), vec![0b11, 0b1100]);
        assert_eq!(core_masks(2, 2), vec![0b1, 0b10]);
        assert!(core_masks(5, 2).is_empty());
        assert!(core_masks(4, 0).is_empty());
    }

    #[test]
    fn volume_slugs_name_user_visible_volumes_only() {
        let slug = |path: &str| volume_slug(Path::new(path));
        assert_eq!(slug("/").as_deref(), Some("system"));
        assert_eq!(
            slug("/Volumes/My v1.2 Disk").as_deref(),
            Some("my-v1-2-disk")
        );
        assert_eq!(slug("/System/Volumes/Data"), None);
        assert_eq!(slug("/Volumes/..."), None);
    }

    #[test]
    fn disk_letter_lowercases_the_drive_letter() {
        assert_eq!(disk_letter(Path::new("C:\\")).as_deref(), Some("c"));
        assert_eq!(disk_letter(Path::new("D:\\")).as_deref(), Some("d"));
        // A mount point that doesn't start with a letter has no slug.
        assert_eq!(disk_letter(Path::new("\\\\?\\Volume{abc}")), None);
        assert_eq!(disk_letter(Path::new("/mnt/data")), None);
    }

    #[test]
    fn battery_helpers_decode_win32_sentinels() {
        // Presence: 128 = no battery (desktop), 255 = unknown — both absent.
        assert!(!battery_present(128));
        assert!(!battery_present(255));
        assert!(battery_present(1)); // high
        assert!(battery_present(8)); // charging

        // Percent: 255 is the unknown sentinel.
        assert_eq!(battery_percent(80), Some(80.0));
        assert_eq!(battery_percent(255), None);

        // Seconds remaining: u32::MAX is unknown / on AC.
        assert_eq!(battery_seconds(3600), Some(3600));
        assert_eq!(battery_seconds(u32::MAX), None);

        // State: charging bit wins, then AC line status.
        assert_eq!(battery_state(1, 8), "charging");
        assert_eq!(battery_state(1, 1), "ac");
        assert_eq!(battery_state(0, 1), "discharging");
        assert_eq!(battery_state(255, 1), "unknown");
    }

    #[test]
    fn bytes_from_pages_multiplies_by_page_size() {
        assert_eq!(bytes_from_pages(0, 4096), 0.0);
        assert_eq!(bytes_from_pages(10, 4096), 40960.0);
        // Saturating: a pathological product can't wrap to a small value.
        assert_eq!(bytes_from_pages(usize::MAX, usize::MAX), u64::MAX as f64);
    }

    #[test]
    fn idle_seconds_from_handles_the_tick_wrap() {
        // now 12_000 ms, last input 9_500 ms → 2.5 s → 2 s (integer seconds).
        assert_eq!(idle_seconds_from(12_000, 9_500), 2);
        // GetTickCount (low 32 bits) wrapped since the last input: wrapping_sub recovers the delta.
        let last = u32::MAX - 500; // 500 ms before the wrap
        assert_eq!(idle_seconds_from(1_500, last), 2); // 500 + 1_500 = 2_000 ms → 2 s
    }

    #[test]
    fn busy_pct_is_active_fraction_clamped() {
        // 0.25s idle out of a 1s window → 75% busy.
        assert_eq!(busy_pct(2_500_000, 10_000_000), 75.0);
        // Idle exceeding the window (counter skew) clamps to 0, never negative.
        assert_eq!(busy_pct(12_000_000, 10_000_000), 0.0);
        // No elapsed time → 0 (avoids div-by-zero).
        assert_eq!(busy_pct(0, 0), 0.0);
    }

    #[test]
    fn disk_io_samples_derive_rates_and_busy() {
        // query delta = 10_000_000 ×100ns = 1.0s; idle delta = 4_000_000 ×100ns = 0.4s.
        let prev = DiskIo {
            idle: 0,
            query: 0,
            read: 0,
            written: 0,
        };
        let cur = DiskIo {
            idle: 4_000_000,
            query: 10_000_000,
            read: 2048,
            written: 1024,
        };
        let s = disk_io_samples_for("c", 1, prev, cur);
        assert_eq!(s[0].sensor, "disk.c.busy.pct");
        assert_eq!(s[1].sensor, "disk.c.read");
        assert_eq!(s[2].sensor, "disk.c.write");
        let val = |v: &SensorValue| match v {
            SensorValue::Scalar(x) => *x,
            _ => f64::NAN,
        };
        assert_eq!(val(&s[0].value), 60.0); // 1 - 0.4 = 0.6 → 60%
        assert_eq!(val(&s[1].value), 2048.0); // 2048 B over the 1.0s query delta
        assert_eq!(val(&s[2].value), 1024.0);

        // After a demand-gate gap the query delta widens with real time, so the byte delta is spread
        // over the true elapsed and the rate stays sane — never an N× spike. 5120 B over a 5s gap.
        let gap_prev = DiskIo {
            idle: 0,
            query: 0,
            read: 0,
            written: 0,
        };
        let gap_cur = DiskIo {
            idle: 0,
            query: 50_000_000,
            read: 5120,
            written: 0,
        };
        let g = disk_io_samples_for("c", 1, gap_prev, gap_cur);
        assert_eq!(val(&g[1].value), 1024.0); // 5120 B / 5s, not 5120 B/s
    }

    #[test]
    fn utf16_to_string_stops_at_nul() {
        let buf: Vec<u16> = "Ethernet\0\0\0".encode_utf16().collect();
        assert_eq!(utf16_to_string(&buf), "Ethernet");
        assert_eq!(utf16_to_string(&[]), "");
    }

    #[test]
    fn disk_io_and_netlink_gate_predicates() {
        assert!(is_disk_io_id("disk.c.busy.pct"));
        assert!(is_disk_io_id("disk.c.read"));
        assert!(is_disk_io_id("disk.d.write"));
        // Capacity ids are NOT I/O — they don't trigger the volume-handle/IOCTL path.
        assert!(!is_disk_io_id("disk.c.used.pct"));
        assert!(!is_disk_io_id("disk.c.total"));

        assert!(is_netlink_id("net.linkspeed.rx"));
        assert!(is_netlink_id("net.adapter"));
        assert!(is_netlink_id("net.state"));
        assert!(!is_netlink_id("net.down")); // aggregate throughput, always-on
    }

    #[test]
    fn perf_and_cpufreq_gate_predicates() {
        assert!(is_perf_id("mem.commit.used"));
        assert!(is_perf_id("mem.commit.limit"));
        assert!(is_perf_id("mem.cached"));
        assert!(is_perf_id("mem.kernel.nonpaged"));
        assert!(is_perf_id("host.handles"));
        assert!(is_perf_id("host.threads"));
        assert!(!is_perf_id("mem.used"));
        assert!(!is_perf_id("host.procs"));

        assert!(is_cpufreq_id("cpu.freq.current"));
        assert!(is_cpufreq_id("cpu.freq.max"));
        assert!(is_cpufreq_id("cpu.core.5.freq"));
        assert!(!is_cpufreq_id("cpu.freq")); // the sysinfo base-clock sensor, gated separately
        assert!(!is_cpufreq_id("cpu.core.5")); // per-core usage, not frequency
    }

    #[test]
    fn gpu_is_read_only_for_a_window_that_reported_a_gpu_id() {
        assert!(!gpu_wanted(&active(&[("main", &["gpu.util"])]), false));
        assert!(!gpu_wanted(&active(&[("main", &["cpu.total"])]), true));
        assert!(gpu_wanted(&active(&[("main", &["gpu.clock.core"])]), true));
    }

    #[test]
    fn proc_watch_helpers_parse_and_match() {
        // Name extraction tolerates dots in the process name + every suffix.
        assert_eq!(
            proc_watch_name_of("proc.watch.chrome.exe.running"),
            Some("chrome.exe")
        );
        assert_eq!(proc_watch_name_of("proc.watch.obs64.cpu"), Some("obs64"));
        assert_eq!(proc_watch_name_of("proc.watch.steam.mem"), Some("steam"));
        assert_eq!(proc_watch_name_of("proc.watch..running"), None);
        assert_eq!(proc_watch_name_of("proc.cpu.top.name"), None);

        let a = active(&[
            (
                "main",
                &["proc.watch.chrome.exe.running", "proc.watch.chrome.exe.cpu"],
            ),
            (
                "overlay-1",
                &["proc.watch.Spotify.exe.running", "cpu.total"],
            ),
        ]);
        assert_eq!(proc_watch_names(&a), vec!["Spotify.exe", "chrome.exe"]);

        // Matching is case-insensitive + ".exe"-tolerant on either side, but exact on the base name.
        assert!(name_matches("chrome.exe", "chrome"));
        assert!(name_matches("chrome.exe", "Chrome.exe"));
        assert!(name_matches("Discord.exe", "discord.exe"));
        assert!(!name_matches("chromedriver.exe", "chrome"));
        assert!(!name_matches("notepad.exe", "wordpad"));
    }

    #[test]
    fn process_share_keeps_new_instances_for_memory_but_excludes_pid_zero() {
        let at = std::time::Instant::now();
        let previous = ProcessTimes {
            at,
            cpu_ms: HashMap::from([((42, 1), 200), ((0, 1), 0)]),
        };
        let share = |id, ms, elapsed| {
            process_share(
                Some(&previous),
                at + Duration::from_millis(elapsed),
                id,
                ms,
                128,
            )
        };
        // The second renderer has no previous sample, but its memory already counts.
        let rows = [(42, 3200, 10), (43, 300, 20)]
            .into_iter()
            .filter_map(|(pid, ms, bytes)| {
                share((pid, 1), ms, 1500).map(|pct| ("web".to_owned(), pct, bytes))
            });
        assert_eq!(
            process_list(rows),
            serde_json::json!([{"name":"web", "pct":1.5625, "bytes":30}])
        );
        assert_eq!(process_share(None, at, (42, 1), 200, 128), Some(0.0));
        assert_eq!(share((42, 1), 3200, 1500), Some(1.5625));
        assert_eq!(share((42, 1), 200, 5000), Some(0.0));
        assert_eq!(share((42, 1), 199, 1000), Some(0.0));
        assert_eq!(share((42, 1), 300, 0), Some(0.0));
        assert_eq!(share((42, 1), 300, 5001), Some(0.0));
        assert_eq!(share((42, 2), 300, 1000), Some(0.0));
        assert_eq!(share((0, 1), 80000, 1000), None);
    }

    #[test]
    fn process_list_merges_before_ranking_and_counts_idle_instances_memory() {
        assert_eq!(
            process_list([("web".into(), 80.0, 2), ("web".into(), 21.0, 3)]),
            serde_json::json!([{"name":"web", "pct":100.0, "bytes":5}])
        );
        let rows = [
            ("web", 3.0, 10),
            ("app", 5.0, 20),
            ("web", 3.0, 30),
            ("web", 0.0, 40),
            ("idle", 0.0, 50),
            ("audio", 2.0, 60),
            ("edit", 2.0, 70),
            ("mail", 1.5, 80),
            ("chat", 1.0, 90),
        ];
        let list = process_list(rows.map(|(name, pct, bytes)| (name.to_owned(), pct, bytes)));
        assert_eq!(
            list,
            serde_json::json!([
                {"name":"web", "pct":6.0, "bytes":80},
                {"name":"app", "pct":5.0, "bytes":20},
                {"name":"audio", "pct":2.0, "bytes":60},
                {"name":"edit", "pct":2.0, "bytes":70},
                {"name":"mail", "pct":1.5, "bytes":80}
            ])
        );
        assert_eq!(
            process_list([("idle".to_owned(), 0.0, 50)]),
            serde_json::json!([])
        );
        assert!(
            ProcWants {
                list: true,
                ..Default::default()
            }
            .any()
        );
    }

    #[test]
    fn top_of_picks_the_max_and_handles_empty() {
        let items = vec![
            ("a.exe".to_string(), 3.0),
            ("b.exe".to_string(), 9.5),
            ("c.exe".to_string(), 1.0),
        ];
        assert_eq!(top_of(&items).map(|(n, _)| n.as_str()), Some("b.exe"));
        assert!(top_of(&[]).is_none());
    }
}
