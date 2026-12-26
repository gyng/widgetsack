//! The battery of Bluetooth headphones, mice, keyboards and controllers, as the system last heard it.
//! Emits `bluetooth.devices` (a list) and `bluetooth.lowest` (% of the emptiest connected one).

use serde::Serialize;

use crate::samples::{SensorSample, SensorValue};

/// Mirrors `BluetoothDevice` in client/src/lib/core/bluetooth.ts.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct BluetoothDevice {
    pub name: String,
    pub battery: u8,
    pub connected: bool,
}

/// One entry of Windows' device tree. A device has several: one for itself and one for each service,
/// and the battery can be on any of them. They share the `container`.
#[derive(Clone, Debug, Default)]
struct Node {
    container: [u8; 16],
    name: String,
    /// The entry for the device itself, which has its real name and knows whether it is connected.
    itself: bool,
    battery: Option<u8>,
    connected: bool,
}

/// The devices with a battery: the connected ones first, then by name. Pure.
fn devices(nodes: &[Node]) -> Vec<BluetoothDevice> {
    let mut devices: Vec<BluetoothDevice> = Vec::new();
    let mut seen = Vec::new();
    for node in nodes {
        if seen.contains(&node.container) {
            continue;
        }
        seen.push(node.container);
        let same = || nodes.iter().filter(|n| n.container == node.container);
        let Some(battery) = same().filter_map(|n| n.battery).find(|b| *b <= 100) else {
            continue;
        };
        let Some(itself) = same().find(|n| n.itself && !n.name.is_empty()) else {
            continue;
        };
        devices.push(BluetoothDevice {
            name: itself.name.clone(),
            battery,
            connected: same().any(|n| n.itself && n.connected),
        });
    }
    devices.sort_by(|a, b| (!a.connected, &a.name).cmp(&(!b.connected, &b.name)));
    devices
}

fn to_samples(devices: &[BluetoothDevice], ts: u64) -> Vec<SensorSample> {
    let list = serde_json::to_value(devices).unwrap_or_default();
    let mut out = vec![SensorSample {
        sensor: "bluetooth.devices".into(),
        ts_ms: ts,
        value: SensorValue::Json(list),
    }];
    let connected = devices.iter().filter(|d| d.connected);
    if let Some(lowest) = connected.map(|d| d.battery).min() {
        out.push(SensorSample::scalar(
            "bluetooth.lowest",
            ts,
            f64::from(lowest),
        ));
    }
    out
}

/// Read them now. Takes some tens of milliseconds (on a Mac, half a second): call it from a blocking thread.
#[cfg(not(target_os = "macos"))]
pub fn samples(ts: u64) -> Vec<SensorSample> {
    to_samples(&devices(&nodes()), ts)
}

/// Nothing when they can't be read.
#[cfg(target_os = "macos")]
pub fn samples(ts: u64) -> Vec<SensorSample> {
    let report = std::process::Command::new("/usr/sbin/system_profiler")
        .args(["-json", "SPBluetoothDataType"])
        .output();
    match report {
        Ok(report) => reported(&report.stdout).map_or_else(Vec::new, |d| to_samples(&d, ts)),
        Err(_) => Vec::new(),
    }
}

/// PURE SEAM: the devices with a battery in a report of a Mac's `system_profiler`. Earphones have one on
/// each side: the emptier one counts, and the one of their case doesn't.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn reported(json: &[u8]) -> Option<Vec<BluetoothDevice>> {
    let report: serde_json::Value = serde_json::from_slice(json).ok()?;
    let mut found = Vec::new();
    for controller in report["SPBluetoothDataType"].as_array()? {
        for (list, connected) in [("device_connected", true), ("device_not_connected", false)] {
            let devices = controller[list].as_array().into_iter().flatten();
            for (name, facts) in devices.filter_map(|d| d.as_object()).flatten() {
                let battery = ["Main", "Left", "Right"]
                    .into_iter()
                    .filter_map(|part| facts[format!("device_batteryLevel{part}")].as_str())
                    .filter_map(|level| level.trim_end_matches('%').trim().parse().ok())
                    .filter(|level| *level <= 100)
                    .min();
                if let Some(battery) = battery {
                    found.push(BluetoothDevice {
                        name: name.clone(),
                        battery,
                        connected,
                    });
                }
            }
        }
    }
    found.sort_by(|a, b| (!a.connected, &a.name).cmp(&(!b.connected, &b.name)));
    Some(found)
}

#[cfg(not(any(windows, target_os = "macos")))]
fn nodes() -> Vec<Node> {
    Vec::new()
}

#[cfg(windows)]
fn nodes() -> Vec<Node> {
    use windows::core::w;
    [w!("BTHENUM"), w!("BTHLE")]
        .into_iter()
        .flat_map(tree::ids)
        .filter_map(|id| tree::node(&id))
        .collect()
}

#[cfg(windows)]
mod tree {
    use super::Node;
    use windows::Win32::Devices::DeviceAndDriverInstallation::{
        CM_GETIDLIST_FILTER_ENUMERATOR, CM_GETIDLIST_FILTER_PRESENT, CM_Get_DevNode_PropertyW,
        CM_Get_Device_ID_List_SizeW, CM_Get_Device_ID_ListW, CM_LOCATE_DEVNODE_NORMAL,
        CM_Locate_DevNodeW, CR_SUCCESS,
    };
    use windows::Win32::Devices::Properties::DEVPROPTYPE;
    use windows::Win32::Foundation::DEVPROPKEY;
    use windows::core::{GUID, PCWSTR};

    const fn key(fmtid: u128, pid: u32) -> DEVPROPKEY {
        DEVPROPKEY {
            fmtid: GUID::from_u128(fmtid),
            pid,
        }
    }
    const NAME: DEVPROPKEY = key(0xb725f130_47ef_101a_a5f1_02608c9eebac, 10);
    const CONTAINER: DEVPROPKEY = key(0x8c7ed206_3f8a_4827_b3ab_ae9e1faefc6c, 2);
    // Not documented, but what Windows' own Bluetooth settings read.
    const BATTERY: DEVPROPKEY = key(0x104ea319_6ee2_4701_bd47_8ddbf425bbe5, 2);
    const CONNECTED: DEVPROPKEY = key(0x83da6326_97a6_4088_9453_a1923f573b29, 15);

    /// The ids of everything present that `enumerator` found, each ending in a 0.
    pub(super) fn ids(enumerator: PCWSTR) -> Vec<Vec<u16>> {
        let flags = CM_GETIDLIST_FILTER_ENUMERATOR | CM_GETIDLIST_FILTER_PRESENT;
        let mut length = 0;
        // SAFETY: valid string and out pointer.
        if unsafe { CM_Get_Device_ID_List_SizeW(&mut length, enumerator, flags) } != CR_SUCCESS {
            return Vec::new();
        }
        let mut buffer = vec![0u16; length as usize];
        // SAFETY: the buffer is as long as it says.
        if unsafe { CM_Get_Device_ID_ListW(enumerator, &mut buffer, flags) } != CR_SUCCESS {
            return Vec::new();
        }
        buffer
            .split_inclusive(|c| *c == 0)
            .filter(|id| id.len() > 1)
            .map(<[u16]>::to_vec)
            .collect()
    }

    fn property(device: u32, key: &DEVPROPKEY) -> Option<Vec<u8>> {
        let mut kind = DEVPROPTYPE::default();
        let mut buffer = vec![0u8; 512];
        let mut length = buffer.len() as u32;
        // SAFETY: the buffer is as long as `length` says, and the call writes no further.
        let read = unsafe {
            CM_Get_DevNode_PropertyW(
                device,
                key,
                &mut kind,
                Some(buffer.as_mut_ptr()),
                &mut length,
                0,
            )
        };
        buffer.truncate(length as usize);
        (read == CR_SUCCESS).then_some(buffer)
    }

    pub(super) fn node(id: &[u16]) -> Option<Node> {
        let mut device = 0;
        let id_ptr = PCWSTR(id.as_ptr());
        // SAFETY: `id` ends in a 0.
        if unsafe { CM_Locate_DevNodeW(&mut device, id_ptr, CM_LOCATE_DEVNODE_NORMAL) }
            != CR_SUCCESS
        {
            return None;
        }
        let name: Vec<u16> = property(device, &NAME)
            .unwrap_or_default()
            .as_chunks::<2>()
            .0
            .iter()
            .map(|b| u16::from_le_bytes(*b))
            .take_while(|c| *c != 0)
            .collect();
        Some(Node {
            container: property(device, &CONTAINER)?.try_into().ok()?,
            name: String::from_utf16_lossy(&name),
            itself: String::from_utf16_lossy(id)
                .to_ascii_uppercase()
                .contains("\\DEV_"),
            battery: property(device, &BATTERY).and_then(|b| b.first().copied()),
            connected: property(device, &CONNECTED).is_some_and(|b| b.first() == Some(&0xff)),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_device_takes_its_battery_from_any_of_its_services() {
        let node = |device: u8, name: &str, itself, battery, connected| Node {
            container: [device; 16],
            name: name.into(),
            itself,
            battery,
            connected,
        };
        let nodes = [
            node(1, "Buds Hands-Free AG", false, Some(87), false),
            node(1, "Buds", true, None, false),
            node(2, "Phone", true, None, true),
            node(3, "Mouse", true, Some(40), true),
            node(4, "Broken", true, Some(255), true),
            node(5, "", true, Some(9), true),
        ];
        let list = devices(&nodes);
        let brief: Vec<_> = list
            .iter()
            .map(|d| (d.name.as_str(), d.battery, d.connected))
            .collect();
        assert_eq!(brief, [("Mouse", 40, true), ("Buds", 87, false)]);
        let samples = to_samples(&list, 1);
        let value = serde_json::to_value(&samples[0].value).unwrap();
        assert_eq!(
            value["value"][0],
            serde_json::json!({ "name": "Mouse", "battery": 40, "connected": true })
        );
        // What is not connected may have an old value: it never counts as the lowest.
        assert_eq!(samples[1].sensor, "bluetooth.lowest");
        assert_eq!(to_samples(&list[1..], 1).len(), 1);
    }

    #[test]
    #[ignore = "reads the real devices"]
    fn reads_the_real_devices() {
        let start = std::time::Instant::now();
        println!("{:?} {:?}", samples(0), start.elapsed());
    }

    #[test]
    fn reads_the_report_of_a_mac() {
        let report = br#"{"SPBluetoothDataType":[{
            "controller_properties":{"controller_state":"attrib_on"},
            "device_connected":[
                {"Mouse":{"device_batteryLevelMain":"62%","device_minorType":"Mouse"}},
                {"Buds":{"device_batteryLevelCase":"5%","device_batteryLevelLeft":"80%","device_batteryLevelRight":"71%"}},
                {"Speaker":{"device_minorType":"Speaker"}}],
            "device_not_connected":[{"Old mouse":{"device_batteryLevelMain":"9 %"}}]}]}"#;
        let found = reported(report).unwrap();
        let facts: Vec<_> = found
            .iter()
            .map(|d| (d.name.as_str(), d.battery, d.connected))
            .collect();
        assert_eq!(
            facts,
            [
                ("Buds", 71, true),
                ("Mouse", 62, true),
                ("Old mouse", 9, false)
            ]
        );
        assert_eq!(reported(b"nothing"), None);
    }
}
