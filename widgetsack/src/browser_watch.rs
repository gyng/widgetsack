//! Notices when WebView2's browser process or a page has stopped without exiting, and ends it.
//!
//! All windows share one browser process. If it or a page's own process exits, WebView2 says so and
//! overlay_recovery.rs brings the windows back. But they can also stop where they are: on 2026-12-26, with
//! the computer out of memory, all threads of the browser process were suspended for good. Every window
//! stood still, nothing was reported, and the app's own main thread was fine, so watchdog.rs saw nothing.
//! Ending the process turns that into the exit that is already handled.
//!
//! WebView2 has a notice for a page that hangs, but it did not come for one in an endless loop, and a
//! reload does not reach such a page either. So the pages are asked here too, with more patience: they are
//! rightly silent while a `confirm()` waits for the user.

#[cfg_attr(not(windows), allow(dead_code))]
mod judge {
    use std::collections::BTreeMap;
    use std::time::Duration;

    pub const EVERY: Duration = Duration::from_secs(10);
    /// Looks without any answer before the process counts as stopped. A computer that is short of
    /// memory can be this slow and still recover.
    pub const PATIENCE: u32 = 3;
    /// The same for a page.
    pub const PAGE_PATIENCE: u32 = 6;

    /// The computer slept, and nobody had more time to answer than we had to ask.
    pub fn slept(since: Duration) -> bool {
        since > EVERY * 3
    }

    /// PURE SEAM: how many looks in a row found no answer.
    #[derive(Default)]
    pub struct Silence(u32);

    impl Silence {
        /// Look for an answer. `since` is the time since the last look.
        pub fn look(&mut self, answered: bool, since: Duration) -> bool {
            if answered || slept(since) {
                self.0 = 0;
                return false;
            }
            self.0 += 1;
            if self.0 < PATIENCE {
                return false;
            }
            self.0 = 0;
            true
        }
    }

    /// PURE SEAM: how many questions each window's page has left open in a row.
    #[derive(Default)]
    pub struct Pages(BTreeMap<String, u32>);

    impl Pages {
        pub fn asked(&mut self, label: &str) {
            *self.0.entry(label.into()).or_default() += 1;
        }

        /// Also a late answer counts.
        pub fn answered(&mut self, label: &str) {
            self.0.remove(label);
        }

        /// The pages that hang, each named once.
        pub fn hung(&mut self, open: impl Fn(&str) -> bool, since: Duration) -> Vec<String> {
            if slept(since) {
                self.0.clear();
            }
            self.0.retain(|label, _| open(label));
            let hung = |silent: &u32| *silent >= PAGE_PATIENCE;
            let labels: Vec<String> = self
                .0
                .iter()
                .filter(|(_, silent)| hung(silent))
                .map(|(label, _)| label.clone())
                .collect();
            self.0.retain(|_, silent| !hung(silent));
            labels
        }
    }
}

#[cfg(not(windows))]
pub fn run(_app: tauri::AppHandle) {}

#[cfg(windows)]
pub fn run(app: tauri::AppHandle) {
    let started = std::thread::Builder::new()
        .name("browser-watch".into())
        .spawn(move || native::watch(&app));
    if let Err(error) = started {
        widgetsack_core::log::warn("overlay", "a stopped browser process will not be noticed")
            .field("error", error)
            .emit();
    }
}

#[cfg(windows)]
mod native {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};
    use std::time::Instant;

    use tauri::Manager;
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2;
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_TERMINATE, TerminateProcess};
    use windows::core::{PCWSTR, w};

    use super::judge::{EVERY, Pages, Silence};

    /// The browser process, held open so that its id can't come to mean another one.
    struct Browser {
        id: u32,
        handle: HANDLE,
    }
    // SAFETY: a process handle may be used from any thread.
    unsafe impl Send for Browser {}
    impl Drop for Browser {
        fn drop(&mut self) {
            // SAFETY: ours, and closed once.
            let _ = unsafe { CloseHandle(self.handle) };
        }
    }

    #[derive(Default)]
    struct Ears {
        /// Which browser the last question really went to.
        asked: Mutex<Option<Browser>>,
        /// Any answer since the last look, also a late one.
        heard: AtomicBool,
        pages: Mutex<Pages>,
    }

    fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
        mutex.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn watch(app: &tauri::AppHandle) {
        let ears = Arc::new(Ears::default());
        let mut silence = Silence::default();
        let mut of = 0;
        loop {
            // New questions each time, to windows that are there now: one that closes takes its answer along.
            for (label, window) in app.webview_windows() {
                ask(&label, &window, &ears);
            }
            let asleep = Instant::now();
            std::thread::sleep(EVERY);
            let since = asleep.elapsed();
            let browser = lock(&ears.asked).take();
            let heard = ears.heard.swap(false, Ordering::AcqRel);
            // None: no window, or the main thread hasn't come to it.
            let id = browser.as_ref().map_or(0, |browser| browser.id);
            if id != of {
                of = id;
                silence = Silence::default();
            }
            let Some(browser) = browser else { continue };
            if silence.look(heard, since) {
                // SAFETY: opened for this, and still open.
                let ended = unsafe { TerminateProcess(browser.handle, 1) };
                widgetsack_core::log::warn("overlay", "WebView2 browser stopped; ending it")
                    .field("ended", ended.is_ok())
                    .emit();
                *lock(&ears.pages) = Pages::default();
                continue;
            }
            // Without the browser no page can answer.
            if !heard {
                continue;
            }
            let hung =
                lock(&ears.pages).hung(|label| app.get_webview_window(label).is_some(), since);
            for label in hung {
                widgetsack_core::log::warn("overlay", "page hangs; ending it")
                    .field("window", &label)
                    .emit();
                if let Some(window) = app.get_webview_window(&label) {
                    let _ = window.with_webview(|view| {
                        // SAFETY: on the webview's own thread.
                        if let Ok(core) = unsafe { view.controller().CoreWebView2() } {
                            send(&core, w!("Page.crash"), w!("{}"), || {});
                        }
                    });
                }
            }
        }
    }

    /// Ask the browser for its version, and the page for a sum.
    fn ask(label: &str, window: &tauri::WebviewWindow, ears: &Arc<Ears>) {
        let ears = ears.clone();
        let label = label.to_owned();
        let _ = window.with_webview(move |view| {
            let answer = ears.clone();
            // SAFETY: called on the webview's own thread, and the handle is closed when dropped.
            let browser = unsafe {
                let Ok(core) = view.controller().CoreWebView2() else {
                    return;
                };
                let mut id = 0;
                if core.BrowserProcessId(&mut id).is_err() {
                    return;
                }
                let Ok(handle) = OpenProcess(PROCESS_TERMINATE, false, id) else {
                    return;
                };
                let browser = Browser { id, handle };
                let heard = move || answer.heard.store(true, Ordering::Release);
                if !send(&core, w!("Browser.getVersion"), w!("{}"), heard) {
                    return;
                }
                lock(&ears.pages).asked(&label);
                let answer = ears.clone();
                let sum = w!(r#"{"expression":"1+1"}"#);
                send(&core, w!("Runtime.evaluate"), sum, move || {
                    lock(&answer.pages).answered(&label);
                });
                browser
            };
            *lock(&ears.asked) = Some(browser);
        });
    }

    /// Whether it was sent. On the webview's own thread.
    fn send(
        core: &ICoreWebView2,
        method: PCWSTR,
        parameters: PCWSTR,
        answered: impl FnOnce() + 'static,
    ) -> bool {
        let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |_, _| {
            answered();
            Ok(())
        }));
        // SAFETY: the strings are static, and WebView2 keeps the handler.
        unsafe { core.CallDevToolsProtocolMethod(method, parameters, &handler) }.is_ok()
    }
}

#[cfg(test)]
mod tests {
    use super::judge::{EVERY, PAGE_PATIENCE, PATIENCE, Pages, Silence};

    #[test]
    fn counts_as_stopped_after_a_few_looks_in_a_row() {
        let mut silence = Silence::default();
        for _ in 1..PATIENCE {
            assert!(!silence.look(false, EVERY));
        }
        assert!(silence.look(false, EVERY));
        assert!(!silence.look(false, EVERY), "the next one starts over");
    }

    #[test]
    fn a_late_answer_or_a_sleeping_computer_starts_over() {
        for (answered, since) in [(true, EVERY), (false, EVERY * 60)] {
            let mut silence = Silence::default();
            for _ in 1..PATIENCE {
                silence.look(false, EVERY);
            }
            assert!(!silence.look(answered, since));
            assert!(!silence.look(false, EVERY));
        }
    }

    #[test]
    fn a_page_hangs_when_it_leaves_many_questions_open() {
        let mut pages = Pages::default();
        for _ in 0..PAGE_PATIENCE {
            assert!(pages.hung(|_| true, EVERY).is_empty());
            for label in ["main", "studio", "closed"] {
                pages.asked(label);
            }
            pages.answered("studio");
        }
        assert_eq!(pages.hung(|label| label != "closed", EVERY), ["main"]);
        assert!(pages.hung(|_| true, EVERY).is_empty(), "named once");
        for _ in 0..PAGE_PATIENCE {
            pages.asked("main");
        }
        assert!(pages.hung(|_| true, EVERY * 60).is_empty(), "it slept");
    }
}
