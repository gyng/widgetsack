//! Native webview crash handling. A dead renderer can leave a perfectly valid window,
//! so window enumeration (and a refit event sent to JavaScript) cannot detect it. The overlays recover
//! together, Studio on its own.
use std::collections::BTreeMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};
use tauri::Manager;

/// Seconds before each attempt, and then the last again and again: a computer that is out of memory can take
/// many minutes to let a window open again.
const BACKOFF: [u64; 5] = [1, 3, 10, 30, 120];
const QUIET: Duration = Duration::from_secs(120);

#[derive(Debug, PartialEq)]
enum Action {
    Reload(Vec<String>),
    Rebuild,
}

const STUDIO: &str = "studio";

fn overlay(label: &str) -> bool {
    label == "main" || label.starts_with("overlay-")
}

// A shared browser failure can notify every monitor. Charge one attempt per batch,
// retaining the budget across webview recreation and successful page loads.
#[derive(Default)]
struct Recovery {
    pending: BTreeMap<String, bool>,
    ticket: u64,
    rebuilding: bool,
    attempts: usize,
    last_failure: Option<Instant>,
}

impl Recovery {
    fn ignore_exit(&self, now: Instant) -> bool {
        self.rebuilding
            && !self.last_failure.is_some_and(|last| {
                self.attempts == BACKOFF.len() && now.duration_since(last) >= QUIET
            })
    }

    fn begin_rebuild(&mut self) -> u64 {
        self.rebuilding = true;
        self.ticket += 1;
        self.ticket
    }

    fn should_spawn(&self, ticket: u64) -> bool {
        self.rebuilding && self.ticket == ticket
    }

    fn ready(&mut self, label: &str) {
        if matches!(label, "main" | STUDIO) && self.rebuilding {
            self.rebuilding = false;
            self.pending.clear();
        }
    }

    fn reset(&mut self) {
        self.pending.clear();
        self.attempts = 0;
        self.last_failure = None;
    }

    fn fail(&mut self, label: &str, browser: bool, now: Instant) -> Option<(u64, Duration)> {
        if self
            .last_failure
            .is_some_and(|last| now.duration_since(last) >= QUIET)
        {
            self.reset();
        }
        self.last_failure = Some(now);
        if !self.pending.is_empty() {
            *self.pending.entry(label.into()).or_default() |= browser;
            return None;
        }
        let delay = BACKOFF[self.attempts.min(BACKOFF.len() - 1)];
        self.attempts = (self.attempts + 1).min(BACKOFF.len());
        self.ticket += 1;
        self.pending
            .insert(label.into(), browser || self.rebuilding);
        Some((self.ticket, Duration::from_secs(delay)))
    }

    fn closed(&mut self, label: &str) {
        // A late Destroyed after a teardown timeout must not cancel the
        // scheduled replacement of the primary reconciliation driver.
        if !self.rebuilding {
            self.pending.remove(label);
        }
    }

    fn take(&mut self, ticket: u64) -> Option<Action> {
        if self.ticket != ticket || self.pending.is_empty() {
            return None;
        }
        let pending = std::mem::take(&mut self.pending);
        Some(if pending.values().any(|browser| *browser) {
            Action::Rebuild
        } else {
            Action::Reload(pending.into_keys().collect())
        })
    }
}

static RECOVERY: LazyLock<Mutex<Recovery>> = LazyLock::new(Mutex::default);
static STUDIO_RECOVERY: LazyLock<Mutex<Recovery>> = LazyLock::new(Mutex::default);

fn recovery_of(label: &str) -> &'static Mutex<Recovery> {
    if overlay(label) {
        &RECOVERY
    } else {
        &STUDIO_RECOVERY
    }
}

pub fn rebuilding() -> bool {
    RECOVERY.lock().unwrap().rebuilding
}

pub fn closed(label: &str) {
    recovery_of(label).lock().unwrap().closed(label);
}

fn schedule(app: &tauri::AppHandle, label: &str, browser: bool, reason: &'static str) {
    let recovery = recovery_of(label);
    let mut state = recovery.lock().unwrap();
    let plan = state.fail(label, browser, Instant::now());
    drop(state);
    widgetsack_core::log::warn("overlay", reason)
        .field("label", label)
        .field("rebuild", browser)
        .field("delay_s", plan.map_or(0, |(_, delay)| delay.as_secs()))
        .emit();
    let Some((ticket, delay)) = plan else { return };
    let handle = app.clone();
    // Never tear down a controller inside its own COM callback.
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(delay).await;
        let app = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            let action = recovery.lock().unwrap().take(ticket);
            match action {
                Some(Action::Reload(labels)) => {
                    for label in labels {
                        let Some(window) = app.get_webview_window(&label) else {
                            continue;
                        };
                        reload(&app, &label, &window);
                    }
                }
                Some(Action::Rebuild) if std::ptr::eq(recovery, &*RECOVERY) => rebuild(&app),
                Some(Action::Rebuild) => rebuild_studio(&app),
                None => {}
            }
        });
    });
}

// Tauri's reload() reports dispatch errors only. Check the native result too so a dead controller
// escalates to a full rebuild.
#[cfg(windows)]
fn reload(app: &tauri::AppHandle, label: &str, window: &tauri::WebviewWindow) {
    let handle = app.clone();
    let target = label.to_owned();
    if window
        .with_webview(move |view| {
            let result = unsafe {
                view.controller()
                    .CoreWebView2()
                    .and_then(|core| core.Reload())
            };
            if result.is_err() {
                schedule(&handle, &target, true, "WebView2 reload failed");
            }
        })
        .is_err()
    {
        schedule(app, label, true, "rebuild after reload failure");
    }
}

#[cfg(not(windows))]
fn reload(app: &tauri::AppHandle, label: &str, window: &tauri::WebviewWindow) {
    if window.reload().is_err() {
        schedule(app, label, true, "rebuild after reload failure");
    }
}

pub fn refresh(app: &tauri::AppHandle) {
    RECOVERY.lock().unwrap().reset();
    rebuild(app);
}

// A browser exit invalidates the controllers themselves. Let a fresh hidden main
// run the existing saved-layout reconciliation, including empty-primary reclaim.
fn rebuild(app: &tauri::AppHandle) {
    let ticket = RECOVERY.lock().unwrap().begin_rebuild();
    for (label, window) in app.webview_windows() {
        if overlay(&label)
            && let Err(err) = window.destroy()
        {
            widgetsack_core::log::warn("overlay", "failed to destroy overlay")
                .field("label", label)
                .field("error", err)
                .emit();
        }
    }
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        // Tauri releases labels asynchronously after Destroyed.
        for _ in 0..20 {
            tokio::time::sleep(Duration::from_millis(50)).await;
            if !handle.webview_windows().keys().any(|label| overlay(label)) {
                break;
            }
        }
        let app = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            if !RECOVERY.lock().unwrap().should_spawn(ticket) {
                return;
            }
            if app.webview_windows().keys().any(|label| overlay(label)) {
                schedule(&app, "main", true, "overlay teardown timed out");
                return;
            }
            crate::command::windows::respawn_main_hidden(&app, "overlay refresh");
            if app.get_webview_window("main").is_none() {
                schedule(&app, "main", true, "overlay creation failed");
            }
        });
    });
}

/// Studio writes edits to the layout file as they are made, so a new window has them.
fn rebuild_studio(app: &tauri::AppHandle) {
    let ticket = STUDIO_RECOVERY.lock().unwrap().begin_rebuild();
    if let Some(window) = app.get_webview_window(STUDIO)
        && let Err(err) = window.destroy()
    {
        widgetsack_core::log::warn("studio", "failed to destroy studio")
            .field("error", err)
            .emit();
    }
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        for _ in 0..20 {
            tokio::time::sleep(Duration::from_millis(50)).await;
            if handle.get_webview_window(STUDIO).is_none() {
                break;
            }
        }
        let app = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            // Someone may have opened Studio in the meantime.
            if !STUDIO_RECOVERY.lock().unwrap().should_spawn(ticket) {
                return;
            }
            if app.get_webview_window(STUDIO).is_some() {
                schedule(&app, STUDIO, true, "studio teardown timed out");
                return;
            }
            crate::build_studio_window(&app);
            if app.get_webview_window(STUDIO).is_none() {
                schedule(&app, STUDIO, true, "studio creation failed");
            }
        });
    });
}

/// Every new webview passes through here: note a rebuilt `main` or Studio, then subscribe to its failures.
pub fn watch(webview: tauri::Webview) {
    let label = webview.label().to_owned();
    recovery_of(&label).lock().unwrap().ready(&label);
    #[cfg(windows)]
    {
        if overlay(&label) {
            crate::frameless::watch(&webview);
        }
        subscribe(&webview, label);
    }
}

/// WebKit's renderer-exit hook. There is no shared browser process to lose, so a reload is enough. It
/// replaces Tauri's own, which reloads: Studio and the menu bar panel still need that.
#[cfg(target_os = "macos")]
pub fn renderer_exited(webview: &tauri::Webview) {
    let label = webview.label();
    if !overlay(label) {
        widgetsack_core::log::warn("window", "WebKit content process exited; reloading")
            .field("window", label)
            .emit();
        let _ = webview.reload();
        return;
    }
    if RECOVERY.lock().unwrap().ignore_exit(Instant::now()) {
        return;
    }
    schedule(
        webview.app_handle(),
        label,
        false,
        "WebKit content process exited",
    );
}

#[cfg(windows)]
fn subscribe(webview: &tauri::Webview, label: String) {
    use webview2_com::{Microsoft::Web::WebView2::Win32::*, ProcessFailedEventHandler};
    let app = webview.app_handle().clone();
    if let Err(err) = webview.with_webview(move |view| {
        let handler = ProcessFailedEventHandler::create(Box::new(move |_, args| {
            // Notifications from controllers already being torn down must not
            // supersede the pending rebuild.
            if recovery_of(&label)
                .lock()
                .unwrap()
                .ignore_exit(Instant::now())
            {
                return Ok(());
            }
            if let Some(args) = args {
                let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                unsafe { args.ProcessFailedKind(&mut kind)? };
                match kind {
                    COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED => {
                        schedule(&app, &label, true, "WebView2 browser exited")
                    }
                    COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED => {
                        schedule(&app, &label, false, "WebView2 renderer exited")
                    }
                    _ => {}
                }
            }
            Ok(())
        }));
        // The controller owns the handler until close. Install once per webview, not on reload.
        let mut token = 0;
        let result = unsafe {
            view.controller()
                .CoreWebView2()
                .and_then(|core| core.add_ProcessFailed(&handler, &mut token))
        };
        if let Err(err) = result {
            widgetsack_core::log::warn("overlay", "cannot subscribe to WebView2 failures")
                .field("error", err)
                .emit();
        }
    }) {
        widgetsack_core::log::warn("overlay", "cannot access WebView2 controller")
            .field("error", err)
            .emit();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reloads_only_failed_renderers_once_per_batch() {
        let mut state = Recovery::default();
        let now = Instant::now();
        let (ticket, _) = state.fail("overlay-2", false, now).unwrap();
        assert_eq!(state.fail("overlay-2", false, now), None);
        assert_eq!(state.fail("overlay-3", false, now), None);
        assert_eq!(
            state.take(ticket),
            Some(Action::Reload(vec!["overlay-2".into(), "overlay-3".into()]))
        );
    }

    #[test]
    fn never_gives_up_while_every_attempt_fails() {
        let mut state = Recovery::default();
        let mut now = Instant::now();
        for spent in [true, false] {
            for _ in 0..50 {
                let (ticket, delay) = state.fail("main", true, now).unwrap();
                assert_eq!(state.take(ticket), Some(Action::Rebuild));
                if spent {
                    now += delay;
                }
            }
        }
    }

    #[test]
    fn studio_and_the_overlays_recover_apart() {
        for label in ["main", "overlay-2"] {
            assert!(std::ptr::eq(recovery_of(label), &*RECOVERY));
        }
        assert!(std::ptr::eq(recovery_of(STUDIO), &*STUDIO_RECOVERY));
        // Closing Studio in the meantime means nobody wants it back.
        let mut state = Recovery::default();
        let (ticket, _) = state.fail(STUDIO, true, Instant::now()).unwrap();
        state.closed(STUDIO);
        assert_eq!(state.take(ticket), None);
    }

    #[test]
    fn a_studio_that_is_slow_to_close_is_still_rebuilt() {
        let mut state = Recovery::default();
        let now = Instant::now();
        let rebuild = state.begin_rebuild();
        // The old window outlived the wait, and goes only after the next attempt is scheduled.
        let (ticket, _) = state.fail(STUDIO, true, now).unwrap();
        state.closed(STUDIO);
        assert_eq!(state.take(ticket), Some(Action::Rebuild));
        assert!(!state.should_spawn(rebuild));
        // Opened by hand while a rebuild waits: that window stays.
        let rebuild = state.begin_rebuild();
        state.ready(STUDIO);
        assert!(!state.should_spawn(rebuild));
    }

    #[test]
    fn coalesces_shared_failures_and_drops_closed_windows() {
        let mut state = Recovery::default();
        let now = Instant::now();
        let (ticket, delay) = state.fail("main", false, now).unwrap();
        assert_eq!(delay, Duration::from_secs(1));
        assert_eq!(state.fail("overlay-2", true, now), None);
        state.closed("main");
        assert_eq!(state.take(ticket), Some(Action::Rebuild));
        assert_eq!(state.take(ticket), None);
        let (ticket, _) = state.fail("overlay-2", false, now).unwrap();
        state.closed("overlay-2");
        assert_eq!(state.take(ticket), None);
    }

    #[test]
    fn backs_off_and_starts_over_when_quiet_or_refreshed() {
        let mut state = Recovery::default();
        let now = Instant::now();
        for seconds in BACKOFF {
            let (ticket, delay) = state.fail("main", false, now).unwrap();
            assert_eq!(delay, Duration::from_secs(seconds));
            assert_eq!(
                state.take(ticket),
                Some(Action::Reload(vec!["main".into()]))
            );
        }
        let (_, delay) = state.fail("main", true, now).unwrap();
        assert_eq!(delay, Duration::from_secs(120));
        state.closed("main");
        let later = now + Duration::from_secs(120);
        let (old, delay) = state.fail("main", true, later).unwrap();
        assert_eq!(delay, Duration::from_secs(1));
        state.reset();
        let (fresh, delay) = state.fail("main", false, later).unwrap();
        assert_eq!(delay, Duration::from_secs(1));
        assert_eq!(state.take(old), None);
        assert!(state.take(fresh).is_some());
    }

    #[test]
    fn failed_teardown_does_not_disable_future_crash_detection() {
        let mut state = Recovery::default();
        let now = Instant::now();
        state.begin_rebuild();
        assert!(state.ignore_exit(now));
        for _ in BACKOFF {
            let (ticket, _) = state.fail("main", true, now).unwrap();
            state.take(ticket);
            state.begin_rebuild();
        }
        let later = now + QUIET;
        assert!(!state.ignore_exit(later));
        let (ticket, _) = state.fail("overlay-2", false, later).unwrap();
        assert_eq!(state.take(ticket), Some(Action::Rebuild));
    }

    #[test]
    fn keepalive_cannot_hurry_failed_rebuilds() {
        let mut state = Recovery::default();
        assert!(!state.rebuilding);
        let first = state.begin_rebuild();
        let second = state.begin_rebuild();
        assert!(!state.should_spawn(first));
        assert!(state.should_spawn(second));
        let now = Instant::now();
        for _ in BACKOFF {
            let (ticket, _) = state.fail("main", true, now).unwrap();
            state.closed("main");
            assert_eq!(state.take(ticket), Some(Action::Rebuild));
            state.begin_rebuild();
        }
        let (_, delay) = state.fail("main", true, now).unwrap();
        assert_eq!(delay, Duration::from_secs(120));
        assert!(state.rebuilding);
        state.ready("main");
        assert!(!state.rebuilding);
    }
}
