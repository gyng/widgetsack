//! GPU readings from Windows itself, for cards without NVML (AMD, Intel): the counters Task Manager
//! shows. Load and memory come from PDH, the name and memory size from DXGI, the temperature from the
//! display kernel.

use std::collections::HashMap;

use windows::Wdk::Graphics::Direct3D::{
    D3DKMT_ADAPTER_PERFDATA, D3DKMT_CLOSEADAPTER, D3DKMT_OPENADAPTERFROMLUID,
    D3DKMT_QUERYADAPTERINFO, D3DKMTCloseAdapter, D3DKMTOpenAdapterFromLuid, D3DKMTQueryAdapterInfo,
    KMTQAITYPE_ADAPTERPERFDATA,
};
use windows::Win32::Foundation::LUID;
use windows::Win32::Graphics::Dxgi::{
    CreateDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE, IDXGIFactory1,
};
use windows::Win32::System::Performance::{
    PDH_FMT, PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_HCOUNTER, PDH_HQUERY, PDH_MORE_DATA,
    PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW,
    PdhOpenQueryW,
};
use windows::core::{PCWSTR, w};

use crate::samples::SensorSample;

/// A card with less memory of its own than this shares the computer's.
const OWN_MEMORY: u64 = 1 << 30;

#[derive(Clone, Default)]
struct Adapter {
    luid: LUID,
    name: String,
    own_memory: u64,
    shared_memory: u64,
}

pub(crate) struct WindowsGpu {
    adapter: Adapter,
    query: PDH_HQUERY,
    engines: PDH_HCOUNTER,
    own: PDH_HCOUNTER,
    shared: PDH_HCOUNTER,
}

// SAFETY: PDH handles may be used from any thread, and the sampler uses them from one at a time.
unsafe impl Send for WindowsGpu {}

impl Drop for WindowsGpu {
    fn drop(&mut self) {
        // SAFETY: the query was opened in `open` and is closed once; it owns its counters.
        unsafe { PdhCloseQuery(self.query) };
    }
}

/// How instance names write an adapter: `luid_0x00000000_0x0000D1B5`. Pure.
fn luid_part(luid: LUID) -> String {
    format!("luid_0x{:08X}_0x{:08X}_", luid.HighPart, luid.LowPart)
}

/// The load of the busiest engine, over all processes, like Task Manager. An instance is named
/// `pid_4_luid_0x…_0x…_phys_0_eng_3_engtype_3D`. Pure.
fn busiest_engine(instances: &[(String, f64)], luid: &str) -> f64 {
    let mut engines: HashMap<&str, f64> = HashMap::new();
    for (name, load) in instances {
        if let Some((_, engine)) = name.split_once(luid) {
            *engines.entry(engine).or_default() += load;
        }
    }
    engines.into_values().fold(0.0, f64::max).min(100.0)
}

/// What an adapter's instances add up to. Pure.
fn total(instances: &[(String, f64)], luid: &str) -> f64 {
    let own = instances.iter().filter(|(name, _)| name.contains(luid));
    own.fold(0.0, |sum, (_, value)| sum + value)
}

fn adapters() -> Vec<Adapter> {
    // SAFETY: plain COM calls on objects this function owns.
    let factory: windows::core::Result<IDXGIFactory1> = unsafe { CreateDXGIFactory1() };
    let Ok(factory) = factory else {
        return Vec::new();
    };
    (0..)
        .map_while(|index| unsafe { factory.EnumAdapters1(index) }.ok())
        .filter_map(|adapter| unsafe { adapter.GetDesc1() }.ok())
        .filter(|desc| desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 == 0)
        .map(|desc| Adapter {
            luid: desc.AdapterLuid,
            name: String::from_utf16_lossy(&desc.Description)
                .trim_end_matches('\0')
                .trim()
                .to_string(),
            own_memory: desc.DedicatedVideoMemory as u64,
            shared_memory: desc.SharedSystemMemory as u64,
        })
        .collect()
}

/// The card to show: the one with the most memory of its own. A virtual monitor can add a second copy
/// of a card, which the counters don't have. Pure.
fn main_adapter(adapters: Vec<Adapter>, counted: &[(String, f64)]) -> Option<Adapter> {
    let known = |adapter: &Adapter| {
        let luid = luid_part(adapter.luid);
        counted.iter().any(|(name, _)| name.contains(&luid))
    };
    adapters
        .into_iter()
        .filter(known)
        .max_by_key(|adapter| adapter.own_memory)
}

impl WindowsGpu {
    pub(crate) fn open() -> Option<Self> {
        let mut query = PDH_HQUERY::default();
        // SAFETY: `query` is a valid out pointer.
        if unsafe { PdhOpenQueryW(PCWSTR::null(), 0, &mut query) } != 0 {
            return None;
        }
        // From here on, dropping `gpu` closes the query.
        let mut gpu = WindowsGpu {
            adapter: Adapter::default(),
            query,
            engines: PDH_HCOUNTER::default(),
            own: PDH_HCOUNTER::default(),
            shared: PDH_HCOUNTER::default(),
        };
        let add = |path, counter: &mut PDH_HCOUNTER| {
            // SAFETY: the query is open and `counter` is a valid out pointer.
            unsafe { PdhAddEnglishCounterW(query, path, 0, counter) == 0 }
        };
        let added = add(
            w!("\\GPU Engine(*)\\Utilization Percentage"),
            &mut gpu.engines,
        ) && add(w!("\\GPU Adapter Memory(*)\\Dedicated Usage"), &mut gpu.own)
            && add(w!("\\GPU Adapter Memory(*)\\Shared Usage"), &mut gpu.shared);
        // A load needs two collections: this is the first.
        // SAFETY: the query is open.
        if !added || unsafe { PdhCollectQueryData(query) } != 0 {
            return None;
        }
        gpu.adapter = main_adapter(adapters(), &instances(gpu.own)?)?;
        Some(gpu)
    }

    /// Read again. `None` when the counters stopped working, for example after a driver update.
    pub(crate) fn samples(&self, ts: u64) -> Option<Vec<SensorSample>> {
        // SAFETY: the query is open.
        if unsafe { PdhCollectQueryData(self.query) } != 0 {
            return None;
        }
        let luid = luid_part(self.adapter.luid);
        let mut out = vec![SensorSample::text(
            "gpu.name",
            ts,
            self.adapter.name.clone(),
        )];
        if let Some(engines) = instances(self.engines) {
            out.push(SensorSample::scalar(
                "gpu.util",
                ts,
                busiest_engine(&engines, &luid),
            ));
        }
        let own = instances(self.own).map(|i| total(&i, &luid));
        let shared = instances(self.shared).map(|i| total(&i, &luid));
        if let (Some(own), Some(shared)) = (own, shared) {
            let (used, size) = if self.adapter.own_memory >= OWN_MEMORY {
                (own, self.adapter.own_memory)
            } else {
                (
                    own + shared,
                    self.adapter.own_memory + self.adapter.shared_memory,
                )
            };
            if size > 0 {
                let size = size as f64;
                out.push(SensorSample::scalar("gpu.vram", ts, used / size * 100.0));
                out.push(SensorSample::scalar("gpu.vram.total", ts, size));
                out.push(SensorSample::scalar("gpu.vram.used", ts, used));
                out.push(SensorSample::scalar(
                    "gpu.vram.free",
                    ts,
                    (size - used).max(0.0),
                ));
            }
        }
        if let Some(degrees) = temperature(self.adapter.luid) {
            out.push(SensorSample::scalar("gpu.temp", ts, degrees));
        }
        Some(out)
    }
}

/// Every instance of a wildcard counter with its value.
fn instances(counter: PDH_HCOUNTER) -> Option<Vec<(String, f64)>> {
    // PDH_FMT_NOCAP100, so that adding up engines works on values that were not cut.
    let format = PDH_FMT(PDH_FMT_DOUBLE.0 | 0x8000);
    let (mut bytes, mut count) = (0u32, 0u32);
    // SAFETY: a first call without a buffer asks how large it must be.
    let asked =
        unsafe { PdhGetFormattedCounterArrayW(counter, format, &mut bytes, &mut count, None) };
    if asked != PDH_MORE_DATA {
        return None;
    }
    let item = size_of::<PDH_FMT_COUNTERVALUE_ITEM_W>();
    let mut buffer: Vec<PDH_FMT_COUNTERVALUE_ITEM_W> =
        vec![Default::default(); (bytes as usize).div_ceil(item)];
    // SAFETY: `buffer` holds at least `bytes` bytes, aligned for the items. The names the items point
    // to are in the same buffer.
    let read = unsafe {
        PdhGetFormattedCounterArrayW(
            counter,
            format,
            &mut bytes,
            &mut count,
            Some(buffer.as_mut_ptr()),
        )
    };
    if read != 0 {
        return None;
    }
    let items = buffer[..count as usize].iter();
    Some(
        items
            .filter(|item| item.FmtValue.CStatus <= 1) // valid, or valid and new
            .filter_map(|item| {
                // SAFETY: PDH_FMT_DOUBLE fills `doubleValue`, and the name is a string in `buffer`.
                unsafe {
                    Some((
                        item.szName.to_string().ok()?,
                        item.FmtValue.Anonymous.doubleValue,
                    ))
                }
            })
            .collect(),
    )
}

/// Degrees Celsius, for drivers that report it.
fn temperature(luid: LUID) -> Option<f64> {
    let mut adapter = D3DKMT_OPENADAPTERFROMLUID {
        AdapterLuid: luid,
        ..Default::default()
    };
    // SAFETY: valid in/out struct; the handle is closed below.
    unsafe { D3DKMTOpenAdapterFromLuid(&mut adapter) }
        .ok()
        .ok()?;
    let mut data = D3DKMT_ADAPTER_PERFDATA::default();
    let mut query = D3DKMT_QUERYADAPTERINFO {
        hAdapter: adapter.hAdapter,
        Type: KMTQAITYPE_ADAPTERPERFDATA,
        pPrivateDriverData: (&raw mut data).cast(),
        PrivateDriverDataSize: size_of_val(&data) as u32,
    };
    // SAFETY: `query` points at `data`, which outlives the call, with its size.
    let read = unsafe { D3DKMTQueryAdapterInfo(&mut query) }.is_ok();
    let close = D3DKMT_CLOSEADAPTER {
        hAdapter: adapter.hAdapter,
    };
    // SAFETY: closes the handle opened above.
    let _ = unsafe { D3DKMTCloseAdapter(&close) };
    // In tenths of a degree; 0 means the driver doesn't say.
    (read && data.Temperature > 0).then(|| f64::from(data.Temperature) / 10.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_load_is_that_of_the_busiest_engine_of_this_card() {
        let luid = luid_part(LUID {
            LowPart: 0xD1B5,
            HighPart: 0,
        });
        assert_eq!(luid, "luid_0x00000000_0x0000D1B5_");
        let on = |pid: u32, card: &str, engine: &str, load: f64| {
            (format!("pid_{pid}_{card}phys_0_{engine}"), load)
        };
        let other = "luid_0x00000000_0x0000FFFF_";
        let instances = [
            on(1, &luid, "eng_0_engtype_3D", 30.0),
            on(2, &luid, "eng_0_engtype_3D", 25.0),
            on(1, &luid, "eng_4_engtype_VideoDecode", 40.0),
            on(1, other, "eng_0_engtype_3D", 99.0),
        ];
        assert_eq!(busiest_engine(&instances, &luid), 55.0);
        assert_eq!(busiest_engine(&[], &luid), 0.0);
        assert_eq!(total(&instances, &luid), 95.0);
    }

    #[test]
    fn a_copy_of_the_card_that_is_not_counted_is_passed_over() {
        let card = |low: u32, own_memory: u64| Adapter {
            luid: LUID {
                LowPart: low,
                HighPart: 0,
            },
            own_memory,
            ..Default::default()
        };
        let counted = [1, 2].map(|low| (format!("{}phys_0", luid_part(card(low, 0).luid)), 0.0));
        let adapters = || vec![card(1, 100), card(2, 800), card(3, 800)];
        assert_eq!(main_adapter(adapters(), &counted).unwrap().luid.LowPart, 2);
        assert!(main_adapter(adapters(), &[]).is_none());
    }

    #[test]
    #[ignore = "reads the real GPU"]
    fn reads_the_real_gpu() {
        let start = std::time::Instant::now();
        let gpu = WindowsGpu::open().expect("a GPU");
        println!("open {:?} {}", start.elapsed(), luid_part(gpu.adapter.luid));
        for _ in 0..3 {
            std::thread::sleep(std::time::Duration::from_secs(1));
            let start = std::time::Instant::now();
            let samples = gpu.samples(0).expect("samples");
            println!("{:?} {samples:?}", start.elapsed());
        }
    }
}
