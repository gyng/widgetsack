//! Which overlays have a full-screen app in front of them, so they can hide and stop working while a
//! game or video has the monitor.
//!
//! An app counts once it has been the foreground window while it fills its whole monitor, and until it
//! no longer does. Listing every monitor-sized window instead would also find the invisible overlays
//! that graphics drivers and chat apps keep over the screen, and hide the widgets for good.
//!
//! Windows only: on a Mac a full-screen app has a Space of its own.

use std::collections::BTreeSet;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::Manager;

/// The labels of the overlays that are covered now, and whether any monitor is.
#[derive(Default)]
pub struct Covered(Mutex<BTreeSet<String>>, AtomicBool);

/// Whether an app fills a monitor now, one with widgets or not.
pub fn any(app: &tauri::AppHandle) -> bool {
    app.state::<Covered>().1.load(Ordering::Relaxed)
}

#[tauri::command]
pub fn covered_overlays(state: tauri::State<'_, Covered>) -> BTreeSet<String> {
    state.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

#[cfg_attr(not(windows), allow(dead_code))]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Edges {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}

/// PURE SEAM: does a window fill `monitor`? With the taskbar set to hide itself a maximized window
/// covers the whole monitor too, but it still has its title bar.
#[cfg_attr(not(windows), allow(dead_code))]
fn fills(window: Edges, monitor: Edges, maximized: bool, title_bar: bool) -> bool {
    window.left <= monitor.left
        && window.top <= monitor.top
        && window.right >= monitor.right
        && window.bottom >= monitor.bottom
        && !(maximized && title_bar)
}

/// Looks, a second apart, before an app counts: a screenshot tool covers the screen for a moment too.
#[cfg_attr(not(windows), allow(dead_code))]
const LOOKS: u8 = 3;

/// A window that fills its monitor.
#[cfg_attr(not(windows), allow(dead_code))]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Filling {
    window: isize,
    monitor: isize,
    /// How often it was seen to, up to `LOOKS`.
    looks: u8,
}

/// PURE SEAM: the windows that fill their monitor, after a look at the foreground window. `fills` says
/// which monitor a window fills now, if any.
#[cfg_attr(not(windows), allow(dead_code))]
fn follow(
    known: &[Filling],
    foreground: Option<isize>,
    fills: impl Fn(isize) -> Option<isize>,
) -> Vec<Filling> {
    let newcomer = foreground.filter(|window| !known.iter().any(|k| k.window == *window));
    known
        .iter()
        .map(|k| (k.window, k.looks))
        .chain(newcomer.map(|window| (window, 0)))
        .filter_map(|(window, looks)| {
            Some(Filling {
                window,
                monitor: fills(window)?,
                looks: (looks + 1).min(LOOKS),
            })
        })
        .collect()
}

/// PURE SEAM: whether `monitor` is covered.
#[cfg_attr(not(windows), allow(dead_code))]
fn covered(known: &[Filling], monitor: isize) -> bool {
    known
        .iter()
        .any(|k| k.monitor == monitor && k.looks >= LOOKS)
}

#[cfg(not(windows))]
pub fn run_watcher(_app: tauri::AppHandle) {}

#[cfg(windows)]
pub fn run_watcher(app: tauri::AppHandle) {
    let started = std::thread::Builder::new()
        .name("fullscreen".into())
        .spawn(move || {
            let mut known = Vec::new();
            loop {
                std::thread::sleep(std::time::Duration::from_secs(1));
                known = follow(&known, native::foreground(), native::filled_monitor);
                publish(&app, &known);
            }
        });
    if let Err(error) = started {
        widgetsack_core::log::warn("fullscreen", "watcher did not start")
            .field("error", error)
            .emit();
    }
}

#[cfg(windows)]
fn publish(app: &tauri::AppHandle, known: &[Filling]) {
    use tauri::Emitter;
    let now: BTreeSet<String> = if known.is_empty() {
        BTreeSet::new()
    } else {
        app.webview_windows()
            .into_iter()
            .filter(|(label, _)| crate::tray_items::may_add(label))
            .filter_map(|(label, window)| {
                let monitor = native::monitor_of(window.hwnd().ok()?.0 as isize);
                covered(known, monitor).then_some(label)
            })
            .collect()
    };
    let state = app.state::<Covered>();
    state
        .1
        .store(known.iter().any(|k| k.looks >= LOOKS), Ordering::Relaxed);
    let mut last = state.0.lock().unwrap_or_else(|e| e.into_inner());
    if *last == now {
        return;
    }
    last.clone_from(&now);
    drop(last);
    let _ = app.emit(widgetsack_core::bridge::COVERED_CHANGED_EVENT, now);
}

#[cfg(windows)]
mod native {
    use super::{Edges, fills};
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromWindow,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GWL_STYLE, GetClassNameW, GetForegroundWindow, GetWindowLongW, GetWindowRect,
        GetWindowThreadProcessId, IsIconic, IsWindowVisible, IsZoomed, WS_CAPTION,
    };

    const fn handle(window: isize) -> HWND {
        HWND(window as *mut std::ffi::c_void)
    }

    impl From<RECT> for Edges {
        fn from(r: RECT) -> Self {
            Edges {
                left: r.left,
                top: r.top,
                right: r.right,
                bottom: r.bottom,
            }
        }
    }

    /// The window in front, unless it is one of ours or the desktop itself.
    pub fn foreground() -> Option<isize> {
        // SAFETY: plain queries; the buffer and the id outlive the calls that fill them.
        unsafe {
            let window = GetForegroundWindow();
            if window.is_invalid() {
                return None;
            }
            let mut pid = 0;
            GetWindowThreadProcessId(window, Some(&mut pid));
            let mut class = [0u16; 64];
            let n = GetClassNameW(window, &mut class).max(0) as usize;
            let class = String::from_utf16_lossy(&class[..n]);
            let shell = matches!(
                class.as_str(),
                "Progman"
                    | "WorkerW"
                    | "Shell_TrayWnd"
                    | "XamlExplorerHostIslandWindow"
                    | "MultitaskingViewFrame"
                    | "ForegroundStaging"
                    | "Windows.UI.Core.CoreWindow"
            );
            (pid != std::process::id() && !shell).then_some(window.0 as isize)
        }
    }

    pub fn monitor_of(window: isize) -> isize {
        // SAFETY: a plain query; a dead handle gives the nearest monitor.
        unsafe { MonitorFromWindow(handle(window), MONITOR_DEFAULTTONEAREST) }.0 as isize
    }

    /// The monitor `window` fills now. A closed, hidden or minimized window fills none.
    pub fn filled_monitor(window: isize) -> Option<isize> {
        let hwnd = handle(window);
        let mut rect = RECT::default();
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        // SAFETY: plain queries that fail on a dead handle; `rect` and `info` outlive them.
        unsafe {
            if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
                return None;
            }
            GetWindowRect(hwnd, &mut rect).ok()?;
            let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
            GetMonitorInfoW(monitor, &mut info).ok().ok()?;
            let title_bar = GetWindowLongW(hwnd, GWL_STYLE) as u32 & WS_CAPTION.0 == WS_CAPTION.0;
            fills(
                rect.into(),
                info.rcMonitor.into(),
                IsZoomed(hwnd).as_bool(),
                title_bar,
            )
            .then_some(monitor.0 as isize)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MONITOR: Edges = Edges {
        left: 0,
        top: 0,
        right: 1920,
        bottom: 1080,
    };

    #[test]
    fn a_game_or_video_fills_the_monitor() {
        assert!(fills(MONITOR, MONITOR, false, false));
        // Some browsers stay maximized while they play full screen.
        assert!(fills(MONITOR, MONITOR, true, false));
    }

    #[test]
    fn a_maximized_window_does_not() {
        let above_taskbar = Edges {
            left: -8,
            top: -8,
            right: 1928,
            bottom: 1040,
        };
        assert!(!fills(above_taskbar, MONITOR, true, true));
        let taskbar_hides_itself = Edges {
            bottom: 1088,
            ..above_taskbar
        };
        assert!(!fills(taskbar_hides_itself, MONITOR, true, true));
    }

    #[test]
    fn a_full_screen_app_counts_after_a_while_and_until_it_leaves() {
        let game_on_1 = |w| (w == 7).then_some(1);
        let mut known = follow(&[], Some(7), game_on_1);
        assert!(!covered(&known, 1));
        // Working on another monitor leaves the game where it is.
        for foreground in [Some(7), Some(9)] {
            known = follow(&known, foreground, game_on_1);
        }
        assert!(covered(&known, 1));
        assert!(!covered(&known, 2));
        known = follow(&known, None, |w| (w == 7).then_some(2));
        assert!(covered(&known, 2) && !covered(&known, 1));
        assert!(follow(&known, Some(9), |_| None).is_empty());
    }

    #[test]
    fn a_window_that_was_never_in_front_does_not_count() {
        assert!(follow(&[], Some(9), |w| (w == 7).then_some(1)).is_empty());
    }
}
