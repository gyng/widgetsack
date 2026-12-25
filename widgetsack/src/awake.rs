//! Keeps the computer awake for the Keep awake widget (client: KeepAwakeHost.tsx). The request belongs to
//! the app, not to a window: it holds while no widget is on screen, and ends with the app.

use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use widgetsack_core::{bridge, log};
use widgetsack_telemetry::samples::SensorSample;

/// The clock is read this often at least: a timer alone would stand still while the computer sleeps.
const CHECK: Duration = Duration::from_secs(30);
/// A week. Longer than that is "until turned off".
const MAX_MINUTES: u32 = 7 * 24 * 60;

/// Mirrors `AwakeStatus` in client/src/lib/core/awake.ts.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize)]
pub struct Status {
    active: bool,
    /// The screen stays on too.
    screen: bool,
    /// When it ends, in Unix milliseconds. Without one it lasts until turned off.
    until_ms: Option<u64>,
}

#[derive(Default)]
struct State {
    status: Status,
    request: Option<platform::Request>,
    /// Counts the changes, so an old timer cannot end a newer request.
    turn: u64,
}

#[derive(Default)]
pub struct Awake(Mutex<State>);

impl Awake {
    pub fn status(&self) -> Status {
        self.lock().status
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, State> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

impl Status {
    /// As sensors. Without an end there is no time left to tell.
    pub fn samples(&self, now: u64) -> Vec<SensorSample> {
        let left = self.until_ms.map_or(0, |until| until.saturating_sub(now)) / 1000;
        vec![
            SensorSample::scalar("awake.on", now, f64::from(u8::from(self.active))),
            SensorSample::scalar("awake.left", now, left as f64),
        ]
    }
}

/// PURE SEAM: when a request made at `now` ends. Zero minutes never do.
fn end(now: u64, minutes: u32) -> Option<u64> {
    (minutes > 0).then(|| now + u64::from(minutes.min(MAX_MINUTES)) * 60_000)
}

/// PURE SEAM: how long to wait before looking at the clock again. None once `until` has passed.
fn wait(now: u64, until: u64) -> Option<Duration> {
    let left = Duration::from_millis(until.checked_sub(now)?);
    (!left.is_zero()).then(|| left.min(CHECK))
}

#[tauri::command]
pub fn keep_awake_status(awake: tauri::State<Awake>) -> Status {
    awake.status()
}

#[tauri::command]
pub fn set_keep_awake(
    app: AppHandle,
    on: bool,
    minutes: u32,
    screen: bool,
) -> Result<Status, String> {
    set(app, on, minutes, screen)
}

#[cfg(target_os = "macos")]
pub fn is_on(app: &AppHandle) -> bool {
    app.state::<Awake>().lock().status.active
}

/// Turn it on (for `minutes`, or 0 for until turned off) or off. Every window hears the new state.
pub fn set(app: AppHandle, on: bool, minutes: u32, screen: bool) -> Result<Status, String> {
    let status = if on {
        Status {
            active: true,
            screen,
            until_ms: end(now_ms(), minutes),
        }
    } else {
        Status::default()
    };
    let turn = {
        let awake = app.state::<Awake>();
        let mut state = awake.lock();
        // The new request is made before the old one is dropped, so there is no gap.
        state.request = if on {
            Some(platform::Request::new(screen)?)
        } else {
            None
        };
        state.status = status;
        state.turn += 1;
        state.turn
    };
    announce(&app, status);
    if let Some(until) = status.until_ms {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            while let Some(pause) = wait(now_ms(), until) {
                tokio::time::sleep(pause).await;
                if app.state::<Awake>().lock().turn != turn {
                    return;
                }
            }
            {
                let awake = app.state::<Awake>();
                let mut state = awake.lock();
                if state.turn != turn {
                    return;
                }
                state.request = None;
                state.status = Status::default();
            }
            announce(&app, Status::default());
        });
    }
    Ok(status)
}

fn announce(app: &AppHandle, status: Status) {
    log::info("awake", "keep awake changed")
        .field("active", status.active)
        .field("screen", status.screen)
        .emit();
    let _ = app.emit(bridge::AWAKE_CHANGED_EVENT, status);
    crate::show_awake_in_tray(app, status.active);
    #[cfg(target_os = "macos")]
    crate::menubar::awake_changed(app);
}

#[cfg(target_os = "macos")]
mod platform {
    use objc2_core_foundation::CFString;

    #[link(name = "IOKit", kind = "framework")]
    unsafe extern "C" {
        fn IOPMAssertionCreateWithName(
            kind: &CFString,
            level: u32,
            name: &CFString,
            id: *mut u32,
        ) -> i32;
        fn IOPMAssertionRelease(id: u32) -> i32;
    }
    const LEVEL_ON: u32 = 255; // kIOPMAssertionLevelOn

    /// A power assertion, listed by `pmset -g assertions`.
    pub struct Request(u32);

    impl Request {
        pub fn new(screen: bool) -> Result<Self, String> {
            let kind = CFString::from_static_str(if screen {
                "PreventUserIdleDisplaySleep"
            } else {
                "PreventUserIdleSystemSleep"
            });
            let name = CFString::from_static_str("widgetsack: Keep awake");
            let mut id = 0;
            // SAFETY: both strings live through the call, and `id` is written before it returns.
            match unsafe { IOPMAssertionCreateWithName(&kind, LEVEL_ON, &name, &mut id) } {
                0 => Ok(Self(id)),
                code => Err(format!("macOS refused to stay awake ({code})")),
            }
        }
    }

    impl Drop for Request {
        fn drop(&mut self) {
            // SAFETY: an assertion this process made, released once.
            unsafe { IOPMAssertionRelease(self.0) };
        }
    }
}

#[cfg(windows)]
mod platform {
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::System::Power::{
        POWER_REQUEST_TYPE, PowerCreateRequest, PowerRequestDisplayRequired,
        PowerRequestSystemRequired, PowerSetRequest,
    };
    use windows::Win32::System::SystemServices::POWER_REQUEST_CONTEXT_VERSION;
    use windows::Win32::System::Threading::{
        POWER_REQUEST_CONTEXT_SIMPLE_STRING, REASON_CONTEXT, REASON_CONTEXT_0,
    };
    use windows::core::{PWSTR, w};

    /// A power request, listed by `powercfg /requests`. Closing its handle ends it.
    pub struct Request(HANDLE);
    // SAFETY: a kernel handle may be used and closed from any thread.
    unsafe impl Send for Request {}

    impl Request {
        pub fn new(screen: bool) -> Result<Self, String> {
            let reason = REASON_CONTEXT {
                Version: POWER_REQUEST_CONTEXT_VERSION,
                Flags: POWER_REQUEST_CONTEXT_SIMPLE_STRING,
                Reason: REASON_CONTEXT_0 {
                    SimpleReasonString: PWSTR(w!("widgetsack: Keep awake").as_ptr().cast_mut()),
                },
            };
            let needs: &[POWER_REQUEST_TYPE] = if screen {
                &[PowerRequestSystemRequired, PowerRequestDisplayRequired]
            } else {
                &[PowerRequestSystemRequired]
            };
            // SAFETY: Windows copies the reason, a static string it does not write to. The handle is
            // open until `request` is dropped, on an error here too.
            unsafe {
                let request = Self(PowerCreateRequest(&reason).map_err(|e| e.to_string())?);
                for need in needs {
                    PowerSetRequest(request.0, *need).map_err(|e| e.to_string())?;
                }
                Ok(request)
            }
        }
    }

    impl Drop for Request {
        fn drop(&mut self) {
            // SAFETY: our own handle, closed once.
            let _ = unsafe { CloseHandle(self.0) };
        }
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod platform {
    pub struct Request;
    impl Request {
        pub fn new(_screen: bool) -> Result<Self, String> {
            Err("not supported on this system".into())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn its_sensors_count_down_only_when_it_ends() {
        let status = Status {
            active: true,
            screen: false,
            until_ms: Some(61_000),
        };
        let left = |status: Status| {
            serde_json::to_value(status.samples(1_000)).unwrap()[1]["value"]["value"].clone()
        };
        assert_eq!(left(status), 60.0);
        assert_eq!(
            left(Status {
                until_ms: None,
                ..status
            }),
            0.0
        );
    }

    #[test]
    fn a_request_ends_after_its_minutes_or_never() {
        assert_eq!(end(1_000, 0), None);
        assert_eq!(end(1_000, 15), Some(901_000));
        assert_eq!(end(0, u32::MAX), Some(u64::from(MAX_MINUTES) * 60_000));
    }

    #[test]
    fn the_clock_is_checked_often_and_the_end_is_not_missed() {
        assert_eq!(wait(0, 3_600_000), Some(CHECK));
        assert_eq!(wait(0, 5_000), Some(Duration::from_secs(5)));
        assert_eq!(wait(5_000, 5_000), None);
        // The computer slept past the end.
        assert_eq!(wait(9_000, 5_000), None);
    }

    #[test]
    fn status_serializes_with_the_client_field_names() {
        assert_eq!(
            serde_json::to_value(Status::default()).unwrap(),
            serde_json::json!({ "active": false, "screen": false, "until_ms": null })
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_lists_the_request_until_it_is_dropped() {
        let listed = |pid: &str| {
            let out = std::process::Command::new("/usr/bin/pmset")
                .args(["-g", "assertions"])
                .output()
                .unwrap();
            String::from_utf8_lossy(&out.stdout)
                .lines()
                .any(|line| line.contains(pid) && line.contains("widgetsack: Keep awake"))
        };
        let pid = format!("pid {}(", std::process::id());
        let request = platform::Request::new(false).unwrap();
        assert!(listed(&pid));
        drop(request);
        assert!(!listed(&pid));
    }
}
