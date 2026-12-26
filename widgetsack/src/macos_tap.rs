//! What the Mac plays, for the spectrum, tempo, pitch and level widgets: a Core Audio process tap (macOS
//! 14.2). macOS asks the user the first time; until they agree, and if they don't, it hears silence.
//! A tap gives sound only through an aggregate device, which here is private to the app.

use std::ffi::c_void;
use std::ptr::null_mut;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use objc2::rc::{Allocated, Retained};
use objc2::runtime::AnyObject;
use objc2::{class, msg_send};
use objc2_foundation::{NSArray, NSDictionary, NSNumber, NSString, NSUUID};

use crate::macos_audio::{self, ObjectId, check};

const TAP_FORMAT: u32 = u32::from_be_bytes(*b"tfmt");
/// How often to look whether the user switched outputs.
const DEFAULT_CHECK: Duration = Duration::from_secs(1);
/// About a second of stereo: more than this was never read.
const MOST_WAITING: usize = 96_000;

/// `AudioStreamBasicDescription`.
#[repr(C)]
#[derive(Default)]
struct Format {
    rate: f64,
    id: u32,
    flags: u32,
    bytes_per_packet: u32,
    frames_per_packet: u32,
    bytes_per_frame: u32,
    channels: u32,
    bits: u32,
    reserved: u32,
}

/// `AudioBuffer`.
#[repr(C)]
struct Buffer {
    channels: u32,
    bytes: u32,
    data: *const f32,
}

/// `AudioBufferList`; there are `count` buffers.
#[repr(C)]
struct Buffers {
    count: u32,
    first: [Buffer; 1],
}

type IoProc = unsafe extern "C-unwind" fn(
    ObjectId,
    *const c_void,
    *const Buffers,
    *const c_void,
    *mut c_void,
    *const c_void,
    *mut c_void,
) -> i32;
type IoProcId = *mut c_void;

#[link(name = "CoreAudio", kind = "framework")]
unsafe extern "C" {
    fn AudioHardwareCreateProcessTap(description: *const AnyObject, tap: *mut ObjectId) -> i32;
    fn AudioHardwareDestroyProcessTap(tap: ObjectId) -> i32;
    fn AudioHardwareCreateAggregateDevice(description: *const c_void, device: *mut ObjectId)
    -> i32;
    fn AudioHardwareDestroyAggregateDevice(device: ObjectId) -> i32;
    fn AudioDeviceCreateIOProcID(
        device: ObjectId,
        proc: IoProc,
        client: *mut c_void,
        id: *mut IoProcId,
    ) -> i32;
    fn AudioDeviceDestroyIOProcID(device: ObjectId, id: IoProcId) -> i32;
    fn AudioDeviceStart(device: ObjectId, id: IoProcId) -> i32;
    fn AudioDeviceStop(device: ObjectId, id: IoProcId) -> i32;
}

type Waiting = Mutex<Vec<f32>>;

/// Called on Core Audio's own thread: only copies.
unsafe extern "C-unwind" fn heard(
    _device: ObjectId,
    _now: *const c_void,
    input: *const Buffers,
    _input_time: *const c_void,
    _output: *mut c_void,
    _output_time: *const c_void,
    client: *mut c_void,
) -> i32 {
    // SAFETY: `client` is the `Waiting` that `Tap` keeps until this can no longer be called, and Core Audio
    // passes `count` buffers of the sizes they say.
    unsafe {
        if input.is_null() || (*input).count == 0 {
            return 0;
        }
        // An output that also has a microphone puts that first; the tap comes after it.
        let buffers = std::slice::from_raw_parts((*input).first.as_ptr(), (*input).count as usize);
        let tapped = &buffers[buffers.len() - 1];
        if !tapped.data.is_null() {
            let samples =
                std::slice::from_raw_parts(tapped.data, tapped.bytes as usize / size_of::<f32>());
            let waiting = &*client.cast::<Waiting>();
            let mut waiting = waiting.lock().unwrap_or_else(|e| e.into_inner());
            if waiting.len() < MOST_WAITING {
                waiting.extend_from_slice(samples);
            }
        }
    }
    0
}

/// The sound of every app but this one's own. Ends when dropped.
pub struct Tap {
    tap: ObjectId,
    device: ObjectId,
    proc: IoProcId,
    waiting: Arc<Waiting>,
    channels: usize,
    rate: u32,
    /// The output it was opened on.
    output: Option<String>,
    checked: Instant,
}

impl Tap {
    pub fn open() -> Result<Self, String> {
        let output = macos_audio::default_output();
        let mut tap = Tap {
            tap: 0,
            device: 0,
            proc: null_mut(),
            waiting: Arc::default(),
            channels: 2,
            rate: 0,
            output,
            checked: Instant::now(),
        };
        // What was made is taken down by `drop`, also when a later step fails.
        let uuid = NSUUID::UUID();
        // SAFETY: the messages exist since macOS 14.2 and the app needs 14.6; types are as documented.
        unsafe {
            let description: Allocated<AnyObject> = msg_send![class!(CATapDescription), alloc];
            let nobody = NSArray::<NSNumber>::new();
            let description: Retained<AnyObject> =
                msg_send![description, initStereoGlobalTapButExcludeProcesses: &*nobody];
            let () = msg_send![&*description, setUUID: &*uuid];
            let () = msg_send![&*description, setPrivate: true];
            check(
                AudioHardwareCreateProcessTap(&*description, &mut tap.tap),
                "tap",
            )?;
            let format: Format = macos_audio::get(tap.tap, TAP_FORMAT, macos_audio::GLOBAL)?;
            tap.channels = (format.channels as usize).max(1);
            tap.rate = format.rate as u32;
        }
        let text = NSString::from_str;
        let yes = NSNumber::new_bool(true);
        let tapped = NSDictionary::<NSString, AnyObject>::from_slices(
            &[&*text("uid"), &*text("drift")],
            &[&uuid.UUIDString(), &yes],
        );
        let name = text("widgetsack");
        let own = NSUUID::UUID().UUIDString();
        let taps = NSArray::from_slice(&[&*tapped]);
        let mut keys = vec![
            text("name"),
            text("uid"),
            text("private"),
            text("tapautostart"),
            text("taps"),
        ];
        let mut values: Vec<&AnyObject> = vec![&name, &own, &yes, &yes, &taps];
        // The output keeps the time.
        let clock = tap.output.as_deref().map(|uid| {
            let uid = text(uid);
            let part = NSDictionary::<NSString, AnyObject>::from_slices(&[&*text("uid")], &[&uid]);
            (uid, NSArray::from_slice(&[&*part]))
        });
        if let Some((uid, parts)) = &clock {
            keys.extend([text("master"), text("subdevices")]);
            values.extend([&***uid as &AnyObject, &***parts as &AnyObject]);
        }
        let keys: Vec<&NSString> = keys.iter().map(|key| &**key).collect();
        let whole = NSDictionary::<NSString, AnyObject>::from_slices(&keys, &values);
        // SAFETY: an NSDictionary is a CFDictionary, and the ids and the client outlive their use.
        unsafe {
            check(
                AudioHardwareCreateAggregateDevice(
                    Retained::as_ptr(&whole).cast(),
                    &mut tap.device,
                ),
                "aggregate device",
            )?;
            let client = Arc::as_ptr(&tap.waiting).cast_mut().cast();
            check(
                AudioDeviceCreateIOProcID(tap.device, heard, client, &mut tap.proc),
                "listener",
            )?;
            check(AudioDeviceStart(tap.device, tap.proc), "start")?;
        }
        if tap.rate == 0 {
            return Err("Core Audio gave no sample rate".into());
        }
        Ok(tap)
    }

    pub fn channels(&self) -> usize {
        self.channels
    }

    pub fn rate(&self) -> u32 {
        self.rate
    }

    /// What was heard since the last time, interleaved.
    pub fn read(&mut self, into: &mut Vec<f32>) {
        into.append(&mut self.waiting.lock().unwrap_or_else(|e| e.into_inner()));
    }

    /// Whether the user switched outputs since it was opened: it has to be opened again.
    pub fn moved(&mut self) -> bool {
        if self.checked.elapsed() < DEFAULT_CHECK {
            return false;
        }
        self.checked = Instant::now();
        macos_audio::default_output() != self.output
    }
}

impl Drop for Tap {
    fn drop(&mut self) {
        // SAFETY: ids this made and nobody else has. After the listener is destroyed it isn't called again.
        unsafe {
            if !self.proc.is_null() {
                AudioDeviceStop(self.device, self.proc);
                AudioDeviceDestroyIOProcID(self.device, self.proc);
            }
            if self.device != 0 {
                AudioHardwareDestroyAggregateDevice(self.device);
            }
            if self.tap != 0 {
                AudioHardwareDestroyProcessTap(self.tap);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copies_the_tap_and_not_the_microphone_before_it() {
        #[repr(C)]
        struct Two {
            count: u32,
            buffers: [Buffer; 2],
        }
        let (microphone, tapped) = ([9.0f32; 2], [0.5f32, -0.5]);
        let buffer = |samples: &[f32]| Buffer {
            channels: 2,
            bytes: size_of_val(samples) as u32,
            data: samples.as_ptr(),
        };
        let input = Two {
            count: 2,
            buffers: [buffer(&microphone), buffer(&tapped)],
        };
        let waiting = Waiting::default();
        let nothing = std::ptr::null();
        // SAFETY: laid out as Core Audio does.
        unsafe {
            heard(
                0,
                nothing,
                (&raw const input).cast(),
                nothing,
                null_mut(),
                nothing,
                (&raw const waiting).cast_mut().cast(),
            );
            heard(
                0,
                nothing,
                std::ptr::null(),
                nothing,
                null_mut(),
                nothing,
                null_mut(),
            );
        }
        assert_eq!(*waiting.lock().unwrap(), tapped);
    }

    #[test]
    #[ignore = "asks for permission to record the system's audio"]
    fn a_real_tap_opens_and_closes() {
        let mut tap = Tap::open().unwrap();
        std::thread::sleep(Duration::from_millis(500));
        let mut heard = Vec::new();
        tap.read(&mut heard);
        println!(
            "{} Hz, {} channels, {} samples",
            tap.rate(),
            tap.channels(),
            heard.len()
        );
        assert!(tap.rate() >= 8000);
    }
}
