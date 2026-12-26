//! macOS output devices, default output, volume and mute, through the CoreAudio HAL's property calls.
//! Device ids on the bridge are CoreAudio UIDs, which (unlike AudioObjectIDs) survive a replug.

use std::ffi::c_void;

use objc2_core_foundation::{CFRetained, CFString};

use crate::audio::{AudioDevice, AudioVolume};

pub(crate) type ObjectId = u32;

#[repr(C)]
struct Address {
    selector: u32,
    scope: u32,
    element: u32,
}

#[link(name = "CoreAudio", kind = "framework")]
unsafe extern "C" {
    fn AudioObjectHasProperty(object: ObjectId, address: *const Address) -> u8;
    fn AudioObjectGetPropertyDataSize(
        object: ObjectId,
        address: *const Address,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: *mut u32,
    ) -> i32;
    fn AudioObjectGetPropertyData(
        object: ObjectId,
        address: *const Address,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: *mut u32,
        data: *mut c_void,
    ) -> i32;
    fn AudioObjectSetPropertyData(
        object: ObjectId,
        address: *const Address,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: u32,
        data: *const c_void,
    ) -> i32;
}

const SYSTEM: ObjectId = 1;
pub(crate) const GLOBAL: u32 = u32::from_be_bytes(*b"glob");
const OUTPUT: u32 = u32::from_be_bytes(*b"outp");
const DEVICES: u32 = u32::from_be_bytes(*b"dev#");
const DEFAULT_OUTPUT: u32 = u32::from_be_bytes(*b"dOut");
const DEVICE_UID: u32 = u32::from_be_bytes(*b"uid ");
const NAME: u32 = u32::from_be_bytes(*b"lnam");
const STREAMS: u32 = u32::from_be_bytes(*b"stm#");
const HIDDEN: u32 = u32::from_be_bytes(*b"hidn");
const VOLUME: u32 = u32::from_be_bytes(*b"vmvc");
const MUTE: u32 = u32::from_be_bytes(*b"mute");

fn address(selector: u32, scope: u32) -> Address {
    Address {
        selector,
        scope,
        element: 0,
    }
}

pub(crate) fn check(status: i32, what: &str) -> Result<(), String> {
    if status == 0 {
        Ok(())
    } else {
        Err(format!("CoreAudio {what} failed ({status})"))
    }
}

/// Read a fixed-size property.
///
/// SAFETY: `T` must be the plain-data type CoreAudio documents for `selector`.
pub(crate) unsafe fn get<T: Default>(
    object: ObjectId,
    selector: u32,
    scope: u32,
) -> Result<T, String> {
    let mut value = T::default();
    let mut size = size_of::<T>() as u32;
    let status = unsafe {
        AudioObjectGetPropertyData(
            object,
            &address(selector, scope),
            0,
            std::ptr::null(),
            &mut size,
            (&raw mut value).cast(),
        )
    };
    check(status, "read").map(|()| value)
}

/// Write a fixed-size property. SAFETY: as for `get`.
unsafe fn set<T>(object: ObjectId, selector: u32, scope: u32, value: T) -> Result<(), String> {
    let status = unsafe {
        AudioObjectSetPropertyData(
            object,
            &address(selector, scope),
            0,
            std::ptr::null(),
            size_of::<T>() as u32,
            (&raw const value).cast(),
        )
    };
    check(status, "write")
}

fn byte_size(object: ObjectId, selector: u32, scope: u32) -> u32 {
    let mut size = 0;
    // SAFETY: queries a size into an owned integer.
    let status = unsafe {
        AudioObjectGetPropertyDataSize(
            object,
            &address(selector, scope),
            0,
            std::ptr::null(),
            &mut size,
        )
    };
    if status == 0 { size } else { 0 }
}

fn string(object: ObjectId, selector: u32) -> Option<String> {
    let mut raw: *const CFString = std::ptr::null();
    let mut size = size_of::<*const CFString>() as u32;
    // SAFETY: these properties return a +1 CFString, which CFRetained takes over.
    unsafe {
        let status = AudioObjectGetPropertyData(
            object,
            &address(selector, GLOBAL),
            0,
            std::ptr::null(),
            &mut size,
            (&raw mut raw).cast(),
        );
        if status != 0 {
            return None;
        }
        let owned = CFRetained::from_raw(std::ptr::NonNull::new(raw.cast_mut())?);
        Some(owned.to_string())
    }
}

fn device_ids() -> Vec<ObjectId> {
    let mut size = byte_size(SYSTEM, DEVICES, GLOBAL);
    let mut ids = vec![0; size as usize / size_of::<ObjectId>()];
    // SAFETY: the buffer holds exactly `size` bytes of AudioObjectIDs.
    let status = unsafe {
        AudioObjectGetPropertyData(
            SYSTEM,
            &address(DEVICES, GLOBAL),
            0,
            std::ptr::null(),
            &mut size,
            ids.as_mut_ptr().cast(),
        )
    };
    // A device can vanish between the two calls.
    ids.truncate(if status == 0 {
        size as usize / size_of::<ObjectId>()
    } else {
        0
    });
    ids
}

fn default_id() -> Result<ObjectId, String> {
    // SAFETY: an AudioObjectID.
    match unsafe { get::<ObjectId>(SYSTEM, DEFAULT_OUTPUT, GLOBAL) }? {
        0 => Err("there is no audio output".into()),
        id => Ok(id),
    }
}

fn find(uid: &str) -> Option<ObjectId> {
    device_ids()
        .into_iter()
        .find(|&id| string(id, DEVICE_UID).as_deref() == Some(uid))
}

pub fn outputs() -> Vec<AudioDevice> {
    device_ids()
        .into_iter()
        // SAFETY: a UInt32 flag.
        .filter(|&id| unsafe { get::<u32>(id, HIDDEN, GLOBAL) }.unwrap_or(0) == 0)
        .filter(|&id| byte_size(id, STREAMS, OUTPUT) > 0)
        .filter_map(|id| {
            Some(AudioDevice {
                id: string(id, DEVICE_UID)?,
                name: string(id, NAME)?,
            })
        })
        .collect()
}

pub fn default_output() -> Option<String> {
    string(default_id().ok()?, DEVICE_UID)
}

pub fn set_default_output(uid: &str) -> Result<(), String> {
    let id = find(uid).ok_or("that audio output is not connected")?;
    // SAFETY: an AudioObjectID.
    unsafe { set(SYSTEM, DEFAULT_OUTPUT, GLOBAL, id) }
}

/// The default output's volume. `None` for one without a volume control (HDMI, some interfaces).
pub fn volume() -> Option<AudioVolume> {
    let id = default_id().ok()?;
    // SAFETY: Float32 and UInt32 respectively.
    unsafe {
        Some(AudioVolume {
            level: get::<f32>(id, VOLUME, OUTPUT).ok()?,
            muted: get::<u32>(id, MUTE, OUTPUT).unwrap_or(0) != 0,
        })
    }
}

/// `uid` empty = the default output. A saved device that is gone falls back to it, as on Windows.
pub fn set_volume(level: f32, uid: &str) -> Result<(), String> {
    let id = match find(uid) {
        Some(id) if !uid.is_empty() => id,
        _ => default_id()?,
    };
    // SAFETY: a Float32.
    unsafe { set(id, VOLUME, OUTPUT, level.clamp(0.0, 1.0)) }
        .map_err(|_| "this output has no volume control".to_string())
}

pub fn set_mute(muted: bool) -> Result<(), String> {
    let id = default_id()?;
    // SAFETY: HasProperty only reads the address.
    if unsafe { AudioObjectHasProperty(id, &address(MUTE, OUTPUT)) } == 0 {
        return Err("this output has no mute control".into());
    }
    // SAFETY: a UInt32 flag.
    unsafe { set(id, MUTE, OUTPUT, u32::from(muted)) }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Writes the current values back, so nothing audible changes.
    #[test]
    #[ignore = "Needs a real audio output; run with --nocapture to see it"]
    fn live_output_round_trip() {
        let outputs = outputs();
        for device in &outputs {
            println!("{} [{}]", device.name, device.id);
        }
        let current = default_output().expect("default output");
        assert!(outputs.iter().any(|device| device.id == current));
        set_default_output(&current).unwrap();
        assert_eq!(default_output().as_deref(), Some(current.as_str()));
        println!("volume {:?}", volume());
        if let Some(volume) = volume() {
            set_volume(volume.level, "").unwrap();
            set_mute(volume.muted).unwrap();
        }
        assert!(set_default_output("no-such-device").is_err());
    }
}
