//! macOS hardware readings: battery and GPU from the IORegistry, Wi-Fi from CoreWLAN, idle time from
//! CoreGraphics. No helper process, no special permission. Each reader pulls raw numbers at the edge
//! and hands them to a pure function that shapes the same sensor ids Windows emits.

use std::ffi::{CStr, c_char, c_void};
use std::path::Path;

use objc2::rc::{Retained, autoreleasepool};
use objc2::runtime::{AnyObject, NSObject};
use objc2::{class, msg_send};
use objc2_foundation::{NSDictionary, NSNumber, NSString, NSURL};

use crate::samples::SensorSample;
use crate::wifi::WifiInfo;

type Props = Retained<NSDictionary<NSString, AnyObject>>;

#[link(name = "IOKit", kind = "framework")]
unsafe extern "C" {
    fn IOServiceMatching(name: *const c_char) -> *mut c_void;
    fn IOServiceGetMatchingService(main_port: u32, matching: *mut c_void) -> u32;
    fn IORegistryEntryCreateCFProperties(
        entry: u32,
        properties: *mut *mut c_void,
        allocator: *const c_void,
        options: u32,
    ) -> i32;
    fn IOObjectRelease(object: u32) -> i32;
}

#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGEventSourceSecondsSinceLastEventType(state: i32, event_type: u32) -> f64;
}

#[link(name = "CoreWLAN", kind = "framework")]
unsafe extern "C" {}

#[link(name = "DiskArbitration", kind = "framework")]
unsafe extern "C" {
    fn DASessionCreate(allocator: *const c_void) -> *mut AnyObject;
    fn DADiskCreateFromVolumePath(
        allocator: *const c_void,
        session: *mut AnyObject,
        path: *const NSURL,
    ) -> *mut AnyObject;
    fn DADiskCopyDescription(disk: *mut AnyObject) -> *mut AnyObject;
}

/// Whether the volume mounted at `mount` comes from a disk image (a .dmg). False when unknown.
pub fn is_disk_image(mount: &Path) -> bool {
    autoreleasepool(|_| {
        let url = NSURL::fileURLWithPath(&NSString::from_str(&mount.to_string_lossy()));
        // SAFETY: each call returns a +1 CF object or null, and `Retained` releases it once. NSURL is
        // toll-free bridged to CFURL; the description is a CFDictionary keyed by strings.
        let description: Option<Props> = unsafe {
            let none = std::ptr::null();
            Retained::from_raw(DASessionCreate(none)).and_then(|session| {
                let disk =
                    DADiskCreateFromVolumePath(none, Retained::as_ptr(&session).cast_mut(), &*url);
                let disk = Retained::from_raw(disk)?;
                Retained::from_raw(DADiskCopyDescription(Retained::as_ptr(&disk).cast_mut()).cast())
            })
        };
        description.is_some_and(|d| describes_disk_image(&d))
    })
}

fn describes_disk_image(description: &NSDictionary<NSString, AnyObject>) -> bool {
    ["DADeviceModel", "DADeviceProtocol"].iter().any(|key| {
        description
            .objectForKey(&NSString::from_str(key))
            .and_then(|value| value.downcast::<NSString>().ok())
            .is_some_and(|value| value.to_string().trim() == "Disk Image")
    })
}

/// The properties of the first IORegistry service of `class`.
fn service_properties(class: &CStr) -> Option<Props> {
    // SAFETY: IOServiceGetMatchingService consumes the matching dictionary; the service is released
    // once; the properties come back as a +1 CFDictionary, toll-free bridged to NSDictionary.
    unsafe {
        let service = IOServiceGetMatchingService(0, IOServiceMatching(class.as_ptr()));
        if service == 0 {
            return None;
        }
        let mut raw = std::ptr::null_mut();
        let status = IORegistryEntryCreateCFProperties(service, &mut raw, std::ptr::null(), 0);
        IOObjectRelease(service);
        if status != 0 {
            return None;
        }
        Retained::from_raw(raw.cast())
    }
}

fn number(props: &NSDictionary<NSString, AnyObject>, key: &str) -> Option<i64> {
    let value = props.objectForKey(&NSString::from_str(key))?;
    value.downcast::<NSNumber>().ok().map(|n| n.as_i64())
}

fn nested(props: &NSDictionary<NSString, AnyObject>, key: &str) -> Option<Props> {
    let value = props.objectForKey(&NSString::from_str(key))?;
    let dict = value.downcast::<NSDictionary>().ok()?;
    // SAFETY: IORegistry property dictionaries are keyed by strings.
    Some(unsafe { Retained::cast_unchecked(dict) })
}

/// AppleSmartBattery's readings, in its own units.
#[derive(Clone, Copy, Debug, Default)]
struct Battery {
    percent: Option<i64>,
    charging: bool,
    on_ac: bool,
    /// Minutes to empty (or to full while charging); 65535 = still estimating.
    minutes: Option<i64>,
    millivolts: Option<i64>,
    /// Signed: negative while discharging.
    milliamps: Option<i64>,
    full_mah: Option<i64>,
    remaining_mah: Option<i64>,
}

fn read_battery() -> Option<Battery> {
    let props = service_properties(c"AppleSmartBattery")?;
    if number(&props, "BatteryInstalled") == Some(0) {
        return None;
    }
    // The raw mAh figures moved into BatteryData in later releases.
    let data = nested(&props, "BatteryData");
    let either = |key: &str| {
        number(&props, key).or_else(|| data.as_ref().and_then(|data| number(data, key)))
    };
    Some(Battery {
        percent: percent_of(
            number(&props, "CurrentCapacity"),
            number(&props, "MaxCapacity"),
        ),
        charging: number(&props, "IsCharging") == Some(1),
        on_ac: number(&props, "ExternalConnected") == Some(1),
        minutes: number(&props, "TimeRemaining"),
        millivolts: number(&props, "Voltage"),
        milliamps: number(&props, "Amperage"),
        full_mah: either("AppleRawMaxCapacity"),
        remaining_mah: either("AppleRawCurrentCapacity"),
    })
}

/// PURE SEAM: Apple silicon reports these as percentages (of 100), Intel Macs in mAh.
fn percent_of(current: Option<i64>, max: Option<i64>) -> Option<i64> {
    let (current, max) = (current?, max.filter(|max| *max > 0)?);
    Some((100 * current + max / 2) / max)
}

/// PURE SEAM: the `battery.*` ids (watts, watt-hours, seconds). `battery.time` is runtime LEFT, so it
/// is only given while discharging.
fn battery_samples_from(battery: &Battery, ts: u64) -> Vec<SensorSample> {
    let state = match (battery.charging, battery.on_ac) {
        (true, _) => "charging",
        (false, true) => "ac",
        (false, false) => "discharging",
    };
    let mut out = vec![SensorSample::text("battery.state", ts, state)];
    let mut scalar = |id: &str, value: Option<f64>| {
        out.extend(value.map(|value| SensorSample::scalar(id, ts, value)));
    };
    let times_volts = |amount: Option<i64>| {
        amount
            .zip(battery.millivolts)
            .map(|(amount, mv)| amount as f64 * mv as f64 / 1_000_000.0)
    };
    scalar("battery.percent", battery.percent.map(|p| p as f64));
    scalar(
        "battery.time",
        battery
            .minutes
            .filter(|m| state == "discharging" && (0..65_535).contains(m))
            .map(|m| m as f64 * 60.0),
    );
    scalar("battery.rate", times_volts(battery.milliamps));
    scalar("battery.capacity.full", times_volts(battery.full_mah));
    scalar(
        "battery.capacity.remaining",
        times_volts(battery.remaining_mah),
    );
    out
}

pub fn battery_samples(ts: u64) -> Vec<SensorSample> {
    autoreleasepool(|_| read_battery())
        .map(|battery| battery_samples_from(&battery, ts))
        .unwrap_or_default()
}

/// GPU load, and the memory it holds. Apple GPUs share system memory, so there is no VRAM total (nor
/// a percentage of one). Temperature, clocks and power need private interfaces and are not reported.
pub fn gpu_samples(ts: u64) -> Vec<SensorSample> {
    autoreleasepool(|_| {
        let Some(props) = service_properties(c"IOAccelerator") else {
            return Vec::new();
        };
        let mut out = Vec::new();
        if let Some(stats) = nested(&props, "PerformanceStatistics") {
            if let Some(util) = number(&stats, "Device Utilization %") {
                out.push(SensorSample::scalar("gpu.util", ts, util as f64));
            }
            if let Some(used) = number(&stats, "In use system memory") {
                out.push(SensorSample::scalar("gpu.vram.used", ts, used as f64));
            }
        }
        let model = props
            .objectForKey(&NSString::from_str("model"))
            .and_then(|model| model.downcast::<NSString>().ok());
        if let Some(model) = model {
            out.push(SensorSample::text("gpu.name", ts, model.to_string()));
        }
        out
    })
}

/// PURE SEAM: `CWPHYMode` → the `DOT11_PHY_TYPE` ordinal wifi.rs decodes.
fn phy_ordinal(mode: isize) -> u32 {
    match mode {
        1 => 4,  // a
        2 => 5,  // b
        3 => 6,  // g
        4 => 7,  // n
        5 => 8,  // ac
        6 => 10, // ax
        7 => 11, // be
        _ => 0,
    }
}

/// PURE SEAM: dBm → 0–100, the inverse of the scale wifi.rs uses to go back.
fn quality_from_rssi(dbm: isize) -> u32 {
    (2 * (dbm + 100)).clamp(0, 100) as u32
}

/// PURE SEAM: `CWChannelBand` → the band label.
fn band_label(band: isize) -> &'static str {
    match band {
        1 => "2.4 GHz",
        2 => "5 GHz",
        3 => "6 GHz",
        _ => "",
    }
}

/// The connected Wi-Fi link. macOS withholds the network NAME without Location access; a generic name
/// stands in, because the widget reads an empty one as "not connected".
pub fn read_wifi() -> Option<WifiInfo> {
    // SAFETY: documented CoreWLAN getters, called with the argument and return types they declare.
    autoreleasepool(|_| unsafe {
        let client: Option<Retained<NSObject>> = msg_send![class!(CWWiFiClient), sharedWiFiClient];
        let interface: Option<Retained<NSObject>> = msg_send![&*client?, interface];
        let interface = interface?;
        let channel: Option<Retained<NSObject>> = msg_send![&*interface, wlanChannel];
        let channel = channel?; // none while not associated
        let rssi: isize = msg_send![&*interface, rssiValue];
        if rssi == 0 {
            return None;
        }
        let ssid: Option<Retained<NSString>> = msg_send![&*interface, ssid];
        let mbps: f64 = msg_send![&*interface, transmitRate];
        let phy: isize = msg_send![&*interface, activePHYMode];
        let number: isize = msg_send![&*channel, channelNumber];
        let band: isize = msg_send![&*channel, channelBand];
        Some(WifiInfo {
            ssid: ssid.map_or_else(|| "Wi-Fi".into(), |s| s.to_string()),
            quality: quality_from_rssi(rssi),
            channel: number.max(0) as u32,
            rx_kbps: 0, // macOS reports the transmit rate only
            tx_kbps: (mbps.max(0.0) * 1000.0) as u32,
            phy: phy_ordinal(phy),
            band: band_label(band),
        })
    })
}

pub fn idle_seconds() -> Option<u64> {
    const COMBINED_SESSION: i32 = 0;
    const ANY_INPUT: u32 = !0;
    // SAFETY: a plain query taking two integers.
    let seconds = unsafe { CGEventSourceSecondsSinceLastEventType(COMBINED_SESSION, ANY_INPUT) };
    (seconds >= 0.0).then_some(seconds as u64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::samples::SensorValue;

    fn scalar(samples: &[SensorSample], id: &str) -> Option<f64> {
        samples
            .iter()
            .find(|s| s.sensor == id)
            .and_then(|s| match s.value {
                SensorValue::Scalar(value) => Some(value),
                _ => None,
            })
    }

    #[test]
    fn only_a_disk_image_is_described_as_one() {
        let described = |key: &str, value: &str| {
            let value = NSString::from_str(value);
            let value: &AnyObject = &value;
            describes_disk_image(&NSDictionary::from_slices(
                &[&*NSString::from_str(key)],
                &[value],
            ))
        };
        assert!(described("DADeviceModel", "Disk Image"));
        assert!(described("DADeviceProtocol", "Disk Image"));
        assert!(!described("DADeviceProtocol", "USB"));
        assert!(!described("DAVolumeName", "Disk Image"));
        assert!(!is_disk_image(Path::new("/")));
    }

    #[test]
    #[ignore = "prints this Mac's mounted volumes"]
    fn print_disk_images() {
        for disk in sysinfo::Disks::new_with_refreshed_list().unwrap().iter() {
            let start = std::time::Instant::now();
            let image = is_disk_image(disk.mount_point());
            println!(
                "{:?} read_only={} image={image} {:?}",
                disk.mount_point(),
                disk.is_read_only(),
                start.elapsed()
            );
        }
    }

    #[test]
    fn battery_units_and_signs_match_the_windows_sensors() {
        let battery = Battery {
            percent: Some(50),
            charging: false,
            on_ac: false,
            minutes: Some(120),
            millivolts: Some(12_000),
            milliamps: Some(-1_500),
            full_mah: Some(4_000),
            remaining_mah: Some(2_000),
        };
        let out = battery_samples_from(&battery, 1);
        assert_eq!(scalar(&out, "battery.percent"), Some(50.0));
        assert_eq!(scalar(&out, "battery.time"), Some(7_200.0));
        assert_eq!(scalar(&out, "battery.rate"), Some(-18.0));
        assert_eq!(scalar(&out, "battery.capacity.full"), Some(48.0));
        assert_eq!(scalar(&out, "battery.capacity.remaining"), Some(24.0));
    }

    #[test]
    fn battery_percent_is_a_share_of_the_maximum() {
        assert_eq!(percent_of(Some(87), Some(100)), Some(87));
        assert_eq!(percent_of(Some(4_505), Some(4_700)), Some(96));
        assert_eq!(percent_of(Some(50), Some(0)), None);
        assert_eq!(percent_of(None, Some(100)), None);
    }

    #[test]
    fn battery_time_is_only_runtime_left() {
        let charging = Battery {
            charging: true,
            on_ac: true,
            minutes: Some(60),
            ..Default::default()
        };
        assert_eq!(
            scalar(&battery_samples_from(&charging, 1), "battery.time"),
            None
        );
        let estimating = Battery {
            minutes: Some(65_535),
            ..Default::default()
        };
        assert_eq!(
            scalar(&battery_samples_from(&estimating, 1), "battery.time"),
            None
        );
    }

    #[test]
    fn wifi_values_map_onto_the_shared_scale() {
        assert_eq!(quality_from_rssi(-50), 100);
        assert_eq!(quality_from_rssi(-70), 60);
        assert_eq!(quality_from_rssi(-120), 0);
        assert_eq!(phy_ordinal(6), 10);
        assert_eq!(phy_ordinal(99), 0);
        // Channel 37 exists in 6 GHz only by its reported band; its number alone looks like 5 GHz.
        assert_eq!(band_label(3), "6 GHz");
    }

    /// The registry keys are undocumented, so check them against the real machine on demand.
    #[test]
    #[ignore = "Reads this Mac's hardware; run with --nocapture to see the values"]
    fn live_readings() {
        for sample in [battery_samples(1), gpu_samples(1)].concat() {
            println!("{} = {:?}", sample.sensor, sample.value);
        }
        println!("wifi = {:?}", read_wifi());
        println!("idle = {:?}", idle_seconds());
        assert!(scalar(&gpu_samples(1), "gpu.util").is_some());
    }
}
