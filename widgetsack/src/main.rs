#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]
// Many pure seams only have a Windows caller so far; they stay compiled and tested everywhere. The
// Windows lint still reports genuinely dead code.
#![cfg_attr(not(windows), allow(dead_code))]

use state::SessionRecord;
use std::collections::HashMap;
use tauri::async_runtime::Mutex;
use tauri::menu::{CheckMenuItemBuilder, IsMenuItem, MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, State};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tokio::sync::mpsc;
use widgetsack_core::{bridge, log};
use widgetsack_telemetry::Telemetry;

use crate::command::sessions::get_initial_sessions;
use crate::event::emit_to_bridge;
use crate::state::updater;

mod app_sensors;
mod apps;
pub mod art;
pub mod audio;
pub mod audio_mixer;
pub mod autostart;
mod awake;
mod brightness;
mod browser_watch;
pub mod clickthrough;
pub mod command;
pub mod control;
pub mod custom_html;
pub mod ddc;
pub mod desktop_layer;
pub mod desktop_picture;
#[cfg(target_os = "macos")]
mod desktop_picture_macos;
#[cfg(windows)]
mod desktop_picture_windows;
pub mod diag;
pub mod display;
pub mod displaywatch;
pub mod event;
#[cfg(windows)]
mod frameless;
mod fullscreen;
pub mod hotkey;
mod icon_image;
pub mod keepalive;
mod layout_grants;
mod layout_switch;
pub mod listener;
pub mod llm;
mod lyrics;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
mod macos_audio;
#[cfg(target_os = "macos")]
mod macos_tap;
pub mod mcp;
pub mod media;
#[cfg(target_os = "macos")]
mod media_macos;
pub mod media_model;
#[cfg(windows)]
mod media_windows;
#[cfg(target_os = "macos")]
mod menubar;
pub mod navguard;
pub mod overlay_diag;
mod overlay_recovery;
pub mod process_diag;
#[cfg(windows)]
mod process_job;
pub mod service_health;
#[cfg(windows)]
mod shell_identity;
pub mod state;
mod streamdeck;
pub mod telemetry;
mod tray_items;
mod tray_words;
pub mod update;
pub mod watchdog;
pub mod windowmgr;

pub struct AppState {
    pub sessions: Mutex<HashMap<usize, SessionRecord>>,
}

fn tray_tooltip(app: &tauri::AppHandle, awake: bool) -> String {
    // A dev or extra instance says so, like the studio's "dev" badge.
    format!(
        "widgetsack v{}{}: {}",
        app.package_info().version,
        if is_dev_instance() { " (dev)" } else { "" },
        if awake {
            tray_words::say("keeping the computer awake")
        } else {
            tray_words::say("click to open studio")
        }
    )
}

/// The tray says while the computer is kept awake. On a Mac the icon does too (menubar.rs).
fn show_awake_in_tray(app: &tauri::AppHandle, awake: bool) {
    let Some(tray) = app.tray_by_id("main") else {
        return;
    };
    let _ = tray.set_tooltip(Some(tray_tooltip(app, awake)));
}

/// Open the studio window, or focus it if already open. Always built HERE, never delegated to the
/// primary `main` overlay's JS: that `open_studio` listener is registered only at the very end of
/// main's init (after sources that can wait seconds on an unreachable integration), never if init
/// throws, and not at all while `main` is destroyed (renderer reclaim) or its renderer has crashed —
/// any of which used to leave the tray "Open studio", the tray left-click and the single-instance
/// second launch doing nothing. Runs on the main thread (its callers are tray/single-instance
/// handlers on the event loop).
fn open_or_focus_studio(app: &tauri::AppHandle) {
    overlay_diag::log_snapshot(app, "before studio open");
    overlay_diag::log_after(app, "after studio open");
    if let Some(w) = app.get_webview_window("studio") {
        // A minimized (or hidden) studio can't take focus — restore it first.
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    build_studio_window(app);
}

/// Open the studio from a thread that isn't the main one, or for a second launch: once the plugin's
/// callback has returned. On Windows the callback
/// runs inside the `WM_COPYDATA` message the second process is waiting on, and creating a WebView2
/// there can hang the main thread for good. `run_on_main_thread` runs at once when it is called on
/// the main thread, so another thread has to queue it.
fn open_studio_from_any_thread(app: &tauri::AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let handle = app.clone();
        if let Err(err) = app.run_on_main_thread(move || open_or_focus_studio(&handle)) {
            log::warn("studio", "failed to open studio for a second launch")
                .field("error", err)
                .emit();
        }
    });
}

/// What Studio opened at until 0.0.86, too narrow for its list of widgets to have a column of its own.
const OLD_STUDIO_SIZE: (f64, f64) = (980.0, 680.0);

/// Studio's first size: all its columns, which need 1400 px, as far as the screen's free area allows.
fn studio_size(free: Option<(f64, f64)>) -> (f64, f64) {
    let (width, height) = free.unwrap_or(OLD_STUDIO_SIZE);
    ((width - 32.0).min(1440.0), (height - 32.0).min(900.0))
}

/// How far from the start of `free` something of this size starts, to be in the middle.
fn centred(free: f64, size: f64) -> f64 {
    ((free - size) / 2.0).max(0.0)
}

/// A monitor's free area, without the taskbar or menu bar, in logical pixels.
fn free_area(monitor: tauri::Monitor) -> (f64, f64) {
    let size = monitor
        .work_area()
        .size
        .to_logical::<f64>(monitor.scale_factor());
    (size.width, size.height)
}

/// Studio gets back the size it had last time. One that nobody changed grows to the new first size, on
/// the monitor it is on. A maximized one waits until it is restored: its old size comes back then.
fn outgrow_old_studio_size(window: &tauri::WebviewWindow) {
    let grow = |window: &tauri::WebviewWindow| {
        let Ok(size) = window.inner_size() else {
            return;
        };
        let now = size.to_logical::<f64>(window.scale_factor().unwrap_or(1.0));
        if is_old_studio_size(now.width, now.height) {
            let Ok(Some(monitor)) = window.current_monitor() else {
                return;
            };
            let (area, scale) = (*monitor.work_area(), monitor.scale_factor());
            let (width, height) = studio_size(Some(free_area(monitor)));
            // First its place: one that reached over to another monitor would grow onto that one.
            let place = |start: i32, free: u32, size: f64| {
                start + centred(f64::from(free), size * scale) as i32
            };
            let _ = window.set_position(tauri::PhysicalPosition::new(
                place(area.position.x, area.size.width, width),
                place(area.position.y, area.size.height, height),
            ));
            let _ = window.set_size(tauri::LogicalSize::new(width, height));
        }
    };
    if !window.is_maximized().unwrap_or(false) {
        return grow(window);
    }
    let done = std::sync::atomic::AtomicBool::new(false);
    let studio = window.clone();
    window.on_window_event(move |event| {
        use std::sync::atomic::Ordering::Relaxed;
        if matches!(event, tauri::WindowEvent::Resized(_))
            && !done.load(Relaxed)
            && !studio.is_maximized().unwrap_or(true)
            && !studio.is_minimized().unwrap_or(true)
        {
            done.store(true, Relaxed);
            grow(&studio);
        }
    });
}

/// Build the studio webview window (mirrors studioWindow.ts `openStudio`). Split out of
/// `open_or_focus_studio` so the `--studio` startup launch can build it without the focus/restore
/// handling or the overlay diagnostics.
fn build_studio_window(app: &tauri::AppHandle) {
    if app.get_webview_window("studio").is_some() {
        return;
    }
    let (width, height) = studio_size(app.primary_monitor().ok().flatten().map(free_area));
    let built = tauri::WebviewWindowBuilder::new(app, "studio", tauri::WebviewUrl::App("/".into()))
        .title("widgetsack studio")
        .inner_size(width, height)
        .center()
        .resizable(true)
        .decorations(false)
        .disable_drag_drop_handler()
        // Same WebView2 args as every other window (shared user-data folder) — see mcp::browser_args.
        .additional_browser_args(&mcp::app_browser_args(app))
        .build();
    match built {
        Ok(window) => {
            outgrow_old_studio_size(&window);
            #[cfg(windows)]
            shell_identity::sharpen_icon(&window);
        }
        Err(err) => {
            log::warn("studio", "failed to open studio window from backend")
                .field("error", err)
                .emit();
        }
    }
}

/// Scaled sizes are whole pixels, so they come back a little off.
fn is_old_studio_size(width: f64, height: f64) -> bool {
    (width - OLD_STUDIO_SIZE.0).abs() < 1.0 && (height - OLD_STUDIO_SIZE.1).abs() < 1.0
}

/// Whether this process was launched to open the designer. The Start Menu / desktop shortcuts and the
/// installer's "Run widgetsack" checkbox pass `--studio`, so starting the app manually shows the
/// studio window instead of just the silent (and, on a fresh install, empty) overlay. Autostart at
/// login passes no flag and stays silent.
///
/// A macOS app opened from Finder gets no arguments at all, so there it works the other way round: the
/// bundled app shows the studio unless the login item (which does pass a flag) started it.
fn launched_for_studio() -> bool {
    let bundled = cfg!(target_os = "macos")
        && std::env::current_exe()
            .is_ok_and(|exe| exe.to_string_lossy().contains(".app/Contents/MacOS/"));
    wants_studio(std::env::args(), bundled)
}

/// Passed by the macOS login item.
const AUTOSTART_FLAG: &str = "--autostart";

/// PURE SEAM behind `launched_for_studio`.
fn wants_studio(args: impl Iterator<Item = String>, bundled_mac_app: bool) -> bool {
    let args: Vec<String> = args.collect();
    let has = |flag: &str| args.iter().any(|arg| arg == flag);
    has("--studio") || (bundled_mac_app && !has(AUTOSTART_FLAG))
}

#[cfg(test)]
mod launch_tests {
    use super::*;

    #[test]
    fn studio_opens_with_all_its_columns_where_they_fit() {
        assert_eq!(studio_size(Some((1920.0, 1032.0))), (1440.0, 900.0));
        assert_eq!(studio_size(Some((1440.0, 860.0))), (1408.0, 828.0));
        assert_eq!(studio_size(Some((1280.0, 672.0))), (1248.0, 640.0));
        assert_eq!(studio_size(Some((640.0, 400.0))), (608.0, 368.0));
        assert_eq!(studio_size(None), (948.0, 648.0));
        assert_eq!(centred(1920.0, 1440.0), 240.0);
        assert_eq!(centred(600.0, 640.0), 0.0); // never off the screen
    }

    #[test]
    fn only_the_old_default_size_is_replaced() {
        assert!(is_old_studio_size(980.0, 680.0));
        assert!(is_old_studio_size(980.0, 680.67)); // at 150 %
        assert!(!is_old_studio_size(1000.0, 680.0));
        assert!(!is_old_studio_size(980.0, 900.0));
    }

    #[test]
    fn only_a_manual_launch_opens_the_studio() {
        let wants = |args: &[&str], mac| wants_studio(args.iter().map(|a| a.to_string()), mac);
        assert!(wants(&["app", "--studio"], false));
        assert!(!wants(&["app"], false));
        assert!(wants(&["app"], true));
        assert!(!wants(&["app", AUTOSTART_FLAG], true));
    }
}

/// Whether this process should run as an independent EXTRA instance — typically a dev/debug build run
/// alongside the installed release. When set, the single-instance lock is skipped (so this process
/// doesn't just focus the already-running one and exit) AND the config dir is isolated to a `multi/`
/// subfolder (see `config_root`), so it never clobbers the release's widgets.json / themes /
/// layouts. Enabled by the `--multi` flag or `WIDGETSACK_MULTI=1`. Memoized — args/env are fixed for
/// the process lifetime.
pub fn multi_instance() -> bool {
    use std::sync::OnceLock;
    static MULTI: OnceLock<bool> = OnceLock::new();
    *MULTI.get_or_init(|| {
        std::env::args().any(|arg| arg == "--multi")
            || std::env::var("WIDGETSACK_MULTI")
                .map(|v| !v.is_empty() && v != "0")
                .unwrap_or(false)
    })
}

/// The app config dir — isolated into a `multi/` subfolder for an extra dev instance
/// (`multi_instance`), so a dev build run alongside the installed release never reads or writes the
/// release's widgets.json / themes / layouts / sacks. The real config dir otherwise. All the
/// config/theme/layout/sack/wallpaper/plugin paths (and their file watchers) go through this.
fn config_root<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> Result<std::path::PathBuf, String> {
    let base = app.path().app_config_dir().map_err(|e| e.to_string())?;
    Ok(if multi_instance() {
        base.join("multi")
    } else {
        base
    })
}

/// Whether this is a dev / extra instance — launched with `--multi` (run alongside the installed
/// release) or built in debug. The studio shows a small "dev" badge by the window controls so it's
/// distinguishable from the real release at a glance.
#[tauri::command]
fn is_dev_instance() -> bool {
    multi_instance() || cfg!(debug_assertions)
}

/// Where window positions are kept, in the app's config folder. The plugin finds that folder itself, so
/// an extra instance needs a name of its own to leave the release's alone.
fn window_state_file(multi: bool) -> &'static str {
    if multi {
        ".window-state-multi.json"
    } else {
        tauri_plugin_window_state::DEFAULT_FILENAME
    }
}

/// The window-state the app persists across runs: size / position / maximized / fullscreen, but NOT
/// decorations or visibility (config + the frontend own those — see the plugin registration). Shared
/// by the plugin (what it saves + restores) AND the studio-close flush below, so both agree.
fn window_state_flags() -> tauri_plugin_window_state::StateFlags {
    tauri_plugin_window_state::StateFlags::all()
        & !tauri_plugin_window_state::StateFlags::DECORATIONS
        & !tauri_plugin_window_state::StateFlags::VISIBLE
}

#[tokio::main]
async fn main() -> Result<(), ()> {
    if std::env::args().any(|arg| arg == "--mcp") {
        let args: Vec<_> = std::env::args().collect();
        let path = args
            .windows(2)
            .find(|pair| pair[0] == "--mcp-descriptor")
            .map(|pair| std::path::PathBuf::from(&pair[1]));
        return mcp::stdio_bridge(path)
            .await
            .map_err(|error| eprintln!("{error}"));
    }
    #[cfg(windows)]
    shell_identity::claim(multi_instance());
    // Tauri would otherwise start a second pool with another worker thread per core.
    tauri::async_runtime::set(tokio::runtime::Handle::current());
    let mut context = tauri::generate_context!();
    let browser_port = mcp::configure_browser(&mut context);

    // Route panics through the logging pipeline (stderr + rotating file + webview) so a panic on
    // any thread is never silent. Installed before anything else, so even a panic during startup
    // (before `log::init` wires the app handle) still hits stderr + the file.
    std::panic::set_hook(Box::new(log::log_panic));

    // `None` (no media source, or it failed to start) skips the listener task in `setup` below.
    let media_source = listener::connect().await;
    // Capacity 16 (was 1): a burst of media events (e.g. a track change firing several
    // SessionUpdateEvents) can't briefly block the media listener task on a full channel.
    let (tx_media, mut rx_media) = mpsc::channel(16);

    // Single-instance MUST be the first plugin (its callback fires synchronously on a second
    // launch, before windows exist). A second launch opens/focuses the running app's studio
    // (`open_or_focus_studio`), then that process exits. SKIPPED for an
    // extra dev instance (`--multi` / WIDGETSACK_MULTI), so it can run alongside the installed
    // release instead of just focusing it — see `multi_instance`.
    let builder = tauri::Builder::default();
    let builder = if multi_instance() {
        eprintln!(
            "[widgetsack] multi-instance: single-instance lock skipped; config isolated to <app config>/multi"
        );
        builder
    } else {
        builder.plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            open_studio_from_any_thread(app);
        }))
    };
    // WebKit reports a dead renderer through this app-wide hook; WebView2 needs a per-webview
    // subscription instead (overlay_recovery::watch).
    //
    // Starting up must not take focus from the app in use (launch at login, a crash restart); the
    // studio takes it itself (macos::webview_ready).
    #[cfg(target_os = "macos")]
    let builder = builder
        .on_web_content_process_terminate(overlay_recovery::renderer_exited)
        .activate_ignoring_other_apps(false);
    let app = builder
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("overlay-recovery")
                .on_webview_ready(|webview| {
                    #[cfg(target_os = "macos")]
                    macos::webview_ready(&webview);
                    overlay_recovery::watch(webview);
                })
                .build(),
        )
        // "Launch at login" support. The Settings toggle enables/disables it via the granted
        // autostart:* commands (overlay.json capability); registering it here just makes them work.
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            cfg!(target_os = "macos").then(|| vec![AUTOSTART_FLAG]),
        ))
        // Persist window size/position, but DO NOT let the plugin manage DECORATIONS or VISIBLE:
        // - DECORATIONS: our overlays are intentionally borderless (config `decorations:false`),
        //   and the default `StateFlags::all()` would restore a stale saved `decorations:true` at
        //   startup — re-adding a title bar/border that our JS never counters (it only re-asserts
        //   shadow).
        // - VISIBLE: the main window is born hidden (config `visible:false`) and only revealed by
        //   the frontend AFTER it has been sized/positioned to fill the primary monitor and the
        //   layout has rendered (overlay.ts `setMainWindowVisible` via `syncPrimaryOverlays`).
        //   Restoring the saved `visible:true` here would un-hide it at its stale boot geometry,
        //   reintroducing the startup flash of mis-placed/blank content this is meant to prevent.
        // Excluding both flags makes config + JS the single source of truth for them.
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(window_state_flags())
                .with_filename(window_state_file(multi_instance()))
                // Don't persist/restore the "main" window's geometry: it is ALWAYS re-filled to
                // the primary monitor at startup (overlay.ts `fillPrimaryMonitor`), so restoring
                // stale saved geometry is pointless and risks a startup flash at the wrong spot.
                // A denylisted window is skipped entirely (no restore AND no save). "studio" still
                // persists (remembering a normal window's size/pos is the point), and dynamic
                // "overlay-N" windows re-assert exact geometry in their created handler. On restore
                // the plugin only re-applies a saved POSITION if it still intersects a CONNECTED
                // monitor (else it lets the OS place the window), so the studio never reopens
                // off-screen on a since-disconnected display.
                .with_denylist(&["main", "menubar"])
                .build(),
        )
        // A `main` page that starts (re)loading is a fresh main — built by Rust's respawn OR by the
        // studio's JS recreateMain — so its predecessor's "layout empty" report is stale.
        .on_page_load(|webview, payload| {
            if webview.label() == "main"
                && matches!(payload.event(), tauri::webview::PageLoadEvent::Started)
            {
                keepalive::main_respawned();
            }
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
                // The page that asked for changes is gone.
                let pictures = webview.state::<desktop_picture::DesktopPictures>();
                pictures.forget_window(webview.label());
                let telemetry = webview.state::<Telemetry>();
                telemetry.forget_shared(webview.label());
            }
        })
        // The window-state plugin only flushes geometry to disk on a clean RunEvent::Exit. An app
        // UPGRADE that force-kills the process (installer / taskkill) would otherwise lose the studio's
        // latest size + position, so flush to disk the moment the studio window closes — its live
        // moves/resizes are already in the plugin's cache. Studio only: overlays + main re-assert exact
        // geometry on launch, so eagerly persisting theirs isn't worth the disk churn.
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                overlay_recovery::closed(window.label());
                keepalive::window_destroyed(window.app_handle(), window.label());
                #[cfg(target_os = "macos")]
                macos::window_destroyed(window.app_handle(), window.label());
                let telemetry = window.app_handle().state::<Telemetry>();
                telemetry.demand.remove(window.label());
                telemetry.forget_shared(window.label());
                // Its interactive rects die with it, or the cursor watcher never idles again.
                let rects = window
                    .app_handle()
                    .state::<clickthrough::InteractiveRects>();
                clickthrough::forget_window(&rects, window.label());
                tray_items::window_destroyed(window.app_handle(), window.label());
                let pictures = window
                    .app_handle()
                    .state::<desktop_picture::DesktopPictures>();
                pictures.forget_window(window.label());
                // A dead HWND must not stay in the desktop layer's Show Desktop set.
                desktop_layer::forget_window(window.label());
                // And its spectrum channel: a destroyed webview never calls `stop_spectrum`, so
                // without this the WASAPI loopback + FFT thread keeps running for a dead consumer.
                let spectrum = window.app_handle().state::<audio::SpectrumState>();
                audio::forget_window(&spectrum, window.label());
            }
            // Flush window geometry to disk when the studio OR an overlay goes away: the overlays'
            // saved rects are the evidence the layout-key migration uses to put a layout back on its
            // monitor after Windows re-numbers displays, and the plugin otherwise only writes on a
            // clean exit (an upgrade's installer kills the process).
            if matches!(event, tauri::WindowEvent::Destroyed)
                && (window.label() == "studio" || window.label().starts_with("overlay-"))
            {
                use tauri_plugin_window_state::AppHandleExt;
                let _ = window.app_handle().save_window_state(window_state_flags());
            }
        })
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        // Every webview's top frame may only navigate to the app's own origin (navguard.rs) — an
        // embedded iframe widget can never steer the overlay/studio (and its IPC bridge) elsewhere.
        .plugin(navguard::init())
        .plugin(telemetry::init())
        .manage(awake::Awake::default())
        .manage(tray_items::TrayItems::default())
        .manage(AppState {
            sessions: Default::default(),
        })
        .manage(command::layouts::LayoutIoState::default())
        // Album-art store: covers are served to the webview over the `art` URI scheme (below)
        // instead of being shipped as JSON byte arrays. See art.rs.
        .manage(art::ArtState::default())
        .manage(desktop_picture::DesktopPictures::default())
        .manage(custom_html::CustomHtmlState::default())
        .manage(clickthrough::InteractiveRects::default())
        .manage(command::windows::OverlayEditState::default())
        .manage(command::windows::SetupTarget::default())
        .manage(hotkey::EditHotkeyState::default())
        .manage(fullscreen::Covered::default())
        .manage(apps::Icons::default())
        .manage(lyrics::Service::default())
        .manage(layout_switch::LayoutSwitch::default())
        .manage(command::windows::QuitFlush::default())
        .manage(control::ControlState::default())
        .manage(streamdeck::StreamDeck::default())
        .manage(mcp::McpState::new(browser_port))
        .manage(llm::LlmState::default())
        .manage(audio::SpectrumState::default())
        .manage(process_diag::ProcDiag::default())
        // Serve album art from memory over `art` (URL form: local_url.rs).
        // Available to every webview (all overlays + the studio); keep the CSP `img-src` token in
        // tauri.conf.json in sync. The closure just forwards to the tested handler in art.rs.
        .register_uri_scheme_protocol("art", |ctx, request| art::serve_art(ctx, request))
        .register_uri_scheme_protocol(desktop_picture::SCHEME, |ctx, request| {
            desktop_picture::serve(ctx, request)
        })
        .register_uri_scheme_protocol("customhtml", |ctx, request| {
            custom_html::serve(ctx, request)
        })
        .invoke_handler(tauri::generate_handler![
            get_initial_sessions,
            command::runner::run_widget_command,
            custom_html::register_custom_html,
            custom_html::release_custom_html,
            command::ai_usage::read_ai_usage,
            is_dev_instance,
            command::windows::open_setup,
            command::windows::take_setup,
            #[cfg(target_os = "macos")]
            menubar::menubar_config,
            #[cfg(target_os = "macos")]
            menubar::menubar_save,
            #[cfg(target_os = "macos")]
            menubar::menubar_open_studio,
            #[cfg(target_os = "macos")]
            menubar::menubar_local_sensors,
            #[cfg(target_os = "macos")]
            menubar::menubar_readings,
            #[cfg(target_os = "macos")]
            update::claude_needs_keychain,
            #[cfg(target_os = "macos")]
            update::set_claude_keychain,
            command::layouts::load_layout,
            command::layouts::save_layout,
            command::layouts::backup_layout,
            command::layouts::window_state_hints,
            keepalive::main_reclaimed,
            awake::keep_awake_status,
            awake::set_keep_awake,
            tray_items::set_tray_items,
            tray_words::set_tray_words,
            tray_items::list_tray_items,
            tray_items::show_tray_item,
            tray_items::set_tray_widgets,
            command::windows::main_has_work,
            app_sensors::share_widget_sensors,
            command::controls::load_controls,
            command::controls::save_controls,
            windowmgr::list_windows,
            windowmgr::snap_window,
            windowmgr::pointer_probe,
            command::themes::list_themes,
            command::themes::load_theme,
            command::themes::save_theme,
            command::themes::delete_theme,
            command::wallpapers::list_wallpapers,
            command::wallpapers::wallpaper_path,
            command::wallpapers::open_wallpapers_dir,
            command::open::open_target,
            command::sacks::list_sacks,
            command::sacks::read_sack,
            command::sacks::write_sack,
            command::packages::list_plugin_packages,
            command::packages::read_plugin_package_asset,
            command::packages::install_plugin_package,
            command::packages::check_plugin_package_update,
            command::packages::remove_plugin_package,
            command::packages::package_fetch,
            command::packages::set_package_enabled,
            command::layouts::list_layouts,
            command::layouts::read_layout,
            command::layouts::save_layout_as,
            command::layouts::export_layout,
            command::layouts::delete_layout,
            command::windows::open_devtools,
            command::windows::list_window_labels,
            command::windows::open_devtools_for,
            command::windows::set_window_interactive,
            command::windows::set_overlay_focusable,
            command::windows::set_glass,
            command::windows::rescue_windows,
            command::windows::toggle_overlay_edit,
            command::windows::get_overlay_edit,
            command::windows::quit_flushed,
            command::windows::reload_window,
            command::logging::log_diag,
            command::logging::log_client,
            command::application::check_app_update,
            update::get_app_update,
            update::get_app_prefs,
            update::set_update_check,
            hotkey::get_edit_hotkey,
            hotkey::set_edit_hotkey,
            update::open_url,
            diag::log_file_path,
            diag::reveal_log_dir,
            diag::reveal_sacks_dir,
            command::fonts::system_fonts,
            display::list_display_names,
            ddc::list_monitor_inputs,
            ddc::set_monitor_input,
            ddc::set_monitor_volume,
            brightness::monitor_brightness,
            brightness::set_monitor_brightness,
            fullscreen::covered_overlays,
            apps::installed_apps,
            apps::app_icon,
            lyrics::song_lyrics,
            layout_switch::shown_layouts,
            layout_switch::layout_rules,
            layout_switch::set_layout_rules,
            clickthrough::set_interactive_rects,
            clickthrough::current_work_area,
            clickthrough::set_overlay_wallpaper,
            desktop_layer::set_overlay_desktop,
            desktop_picture::desktop_picture,
            desktop_picture::watch_desktop_picture,
            telemetry::set_active_sensors,
            telemetry::get_system_sensor_catalog,
            audio::start_spectrum,
            audio::stop_spectrum,
            audio::list_audio_outputs,
            audio::default_audio_output,
            audio::set_default_audio_output,
            audio::get_audio_volume,
            audio_mixer::get_audio_mixer,
            audio_mixer::set_audio_session,
            audio_mixer::set_microphone_mute,
            service_health::check_service_health,
            audio::set_audio_volume,
            audio::set_audio_mute,
            media::media_control,
            media::media_capabilities,
            command::logging::get_logs,
            telemetry::ha_connect,
            telemetry::ha_disconnect,
            telemetry::list_ha_entities,
            telemetry::ha_registry_snapshot,
            telemetry::ha_call_service,
            telemetry::ha_history,
            telemetry::ha_media_art,
            telemetry::save_ha_config,
            telemetry::ha_config_status,
            telemetry::ha_test_connection,
            telemetry::save_mqtt_config,
            telemetry::mqtt_config_status,
            telemetry::mqtt_connect,
            telemetry::mqtt_disconnect,
            telemetry::mqtt_catalog,
            telemetry::save_stocks_config,
            telemetry::stocks_config_status,
            telemetry::stocks_connect,
            telemetry::stocks_disconnect,
            telemetry::save_weather_config,
            telemetry::weather_config_status,
            telemetry::weather_find_places,
            telemetry::weather_connect,
            telemetry::weather_disconnect,
            telemetry::save_rss_config,
            telemetry::rss_config_status,
            telemetry::rss_connect,
            telemetry::rss_disconnect,
            telemetry::save_agenda_config,
            telemetry::agenda_config_status,
            telemetry::agenda_connect,
            telemetry::agenda_disconnect,
            telemetry::set_subsystem_profiling,
            telemetry::subsystem_timings,
            llm::save_llm_config,
            llm::llm_clear_key,
            llm::set_agent_control,
            llm::llm_config_status,
            llm::llm_test_connection,
            llm::llm_complete,
            llm::llm_list_models,
            llm::llm_stream,
            llm::llm_cancel,
            llm::llm_transcribe,
            llm::llm_synthesize,
            mcp::mcp_status,
            mcp::webview_browser_args,
            mcp::mcp_set_preferences,
            mcp::mcp_studio_claim,
            mcp::mcp_studio_reply,
            control::control_start,
            control::control_stop,
            streamdeck::set_stream_deck,
            streamdeck::install_stream_deck_plugin,
            process_diag::process_diagnostics,
            autostart::get_autostart_enabled,
            autostart::set_autostart_enabled
        ])
        .setup(|app| {
            // Wire structured logging to the app so records also stream to the webview (`log` event).
            command::logging::init(app.handle());

            // Re-assert "launch at login" from the durable preference. The NSIS uninstaller wipes
            // the OS Run key on every manual upgrade, so this is what makes the setting survive an
            // install (autostart.rs).
            autostart::reconcile(app.handle());

            // `--studio` (shortcuts + installer "Run") opens the designer on a manual launch, so the
            // app shows a window instead of just the silent overlay.
            if launched_for_studio() {
                build_studio_window(app.handle());
            }

            // Spawn the media listener ONLY when a source connected (see `main`). Otherwise `tx_media`
            // is never moved into a listener task and drops at the end of `setup`, closing the channel
            // so the consumer loop below exits cleanly instead of spinning.
            if let Some(source) = media_source {
                tauri::async_runtime::spawn(listener::run(app.handle().clone(), source, tx_media));
            }

            let app_handle = app.handle().clone();

            tauri::async_runtime::spawn(async move {
                // `while let` (not `loop { if let Some(..) }`): once the sender is dropped — which
                // happens immediately when the listener above was never spawned (no media source) —
                // `recv()` returns `None` and the loop EXITS, instead of hot-spinning forever on a
                // permanently-closed channel.
                while let Some(event) = rx_media.recv().await {
                    let state: State<AppState> = app_handle.state();
                    let mut sessions = state.sessions.lock().await;
                    let delta = updater(&mut sessions, event);
                    // Register the cover BEFORE emitting so the webview's immediate fetch of the
                    // serialized `url` finds the bytes (art.rs); a media update is the only delta
                    // that carries one.
                    if let Some(record) = &delta.1 {
                        art::register_cover(&app_handle, record);
                    }
                    emit_to_bridge(&app_handle, delta);
                }
            });

            let mcp_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                mcp::restore(mcp_handle).await;
            });
            // Agent-control server: OPT-IN (off unless LlmConfig.agent_control is true). Started on
            // demand so a fresh install never opens a port.
            let control_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let state = control_handle.state::<control::ControlState>();
                control::start_if_enabled(control_handle.clone(), &state).await;
            });

            tauri::async_runtime::spawn(streamdeck::start(app.handle().clone()));

            if let Err(err) = command::layouts::watch_layout(app.handle().clone()) {
                log::error("startup", "failed to start layout watcher")
                    .field("error", err)
                    .emit();
            }

            // Control remaps (controls.json): live-reload on external edits / cross-window saves.
            if let Err(err) = command::controls::watch_controls(app.handle().clone()) {
                log::error("startup", "failed to start controls watcher")
                    .field("error", err)
                    .emit();
            }

            // Themes (Phase 7c): seed example themes on first run + watch the folder.
            command::themes::seed_themes(&app.handle().clone());
            if let Err(err) = command::themes::watch_themes(app.handle().clone()) {
                log::error("startup", "failed to start themes watcher")
                    .field("error", err)
                    .emit();
            }

            clickthrough::run_clickthrough_watcher(app.handle().clone());
            fullscreen::run_watcher(app.handle().clone());

            // Live drag-to-zone (MVP2): a SetWinEventHook message-pump thread emitting
            // win_drag_start / win_drag_end; the overlay highlights + snaps. Own thread (the
            // clickthrough watcher has no message pump). No-op off Windows.
            windowmgr::run_drag_watcher(app.handle().clone());

            // Display-change watcher: a message-pump thread that respawns `main` the instant a
            // monitor comes back (DDC input switch / replug) when `main` is absent, and refits
            // surviving overlays on display-on/resume too. No-op off Windows.
            displaywatch::run_display_watcher(app.handle().clone());

            // Main-thread stall watchdog: logs when the UI thread stops answering (the 2026-09-18
            // HDMI-switch hang left no trace — WER saw it, the app log didn't). See watchdog.rs.
            watchdog::run_main_thread_watchdog(app.handle().clone());
            browser_watch::run(app.handle().clone());

            // Background update check (no auto-install): polls GitHub releases 30s after boot, then
            // every 6h; feeds the tray "Update available" item + the studio badge. See update.rs.
            update::init(app.handle().clone());

            // Tray menu (right-click): open the studio, overlay utilities, a launch-at-login
            // toggle, then Quit (separated). Edit mode is NOT here — it lives on Ctrl+E and the global
            // hotkey; a tray toggle for it read as confusing chrome.
            let designer_item = MenuItemBuilder::with_id("designer", "Open studio").build(app)?;
            // Snap every open window that matches a zone widget's rule into that zone (overlays handle it).
            let arrange_item = MenuItemBuilder::with_id("arrange", "Arrange windows").build(app)?;
            // Re-fit overlays to the current display layout — for when monitors are moved/added/removed
            // at runtime (no per-window scale-change event fires for that, so overlays go stale).
            let refit_item =
                MenuItemBuilder::with_id("refit", "Re-fit overlays to monitors").build(app)?;
            let refresh_item =
                MenuItemBuilder::with_id("refresh", "Refresh overlays").build(app)?;
            // "Launch at login" — a check item mirroring the Settings toggle (the durable HKCU pref). Read
            // the current state for the initial check; the handler flips it via the same autostart path.
            let autostart_on =
                autostart::get_autostart_enabled(app.handle().clone()).unwrap_or(false);
            let autostart_item = CheckMenuItemBuilder::with_id("autostart", "Launch at login")
                .checked(autostart_on)
                .build(app)?;
            // "Update available: vX.Y.Z" — disabled until the background check (update.rs) finds a
            // newer release; clicking opens that release's GitHub page. There is no auto-installer.
            let update_item = MenuItemBuilder::with_id(
                update::TRAY_ITEM_ID,
                "Update checks off (Settings → General)",
            )
            .enabled(false)
            .build(app)?;
            update::set_tray_item(app.handle(), update_item.clone());
            let quit_item = MenuItemBuilder::with_id("quit", "Quit").build(app)?;
            #[cfg_attr(not(target_os = "macos"), expect(unused_mut))]
            let mut said = vec![
                (designer_item.kind(), "Open studio"),
                (arrange_item.kind(), "Arrange windows"),
                (refit_item.kind(), "Re-fit overlays to monitors"),
                (refresh_item.kind(), "Refresh overlays"),
                (autostart_item.kind(), "Launch at login"),
                (quit_item.kind(), "Quit"),
            ];
            #[cfg(target_os = "macos")]
            said.extend(macos::install_menu(app)?);
            app.manage(tray_words::Items(said));
            let tray_menu = MenuBuilder::new(app).item(&designer_item);
            // Window zones are Windows-only.
            let tray_menu = if cfg!(target_os = "macos") {
                tray_menu
            } else {
                tray_menu.item(&arrange_item)
            };
            let tray_menu = tray_menu
                .item(&refit_item)
                .item(&refresh_item)
                .item(&autostart_item)
                .separator()
                .item(&update_item)
                .item(&quit_item)
                .build()?;
            let tray = TrayIconBuilder::with_id("main");
            // The macOS menu bar takes one-colour glyphs, which it tints to suit the desktop picture.
            #[cfg(target_os = "macos")]
            let tray = tray.icon_templated(tauri::include_image!("icons/menubar.png"));
            #[cfg(not(target_os = "macos"))]
            let tray = tray.icon(app.default_window_icon().unwrap().clone());
            let _tray = tray
                .tooltip(tray_tooltip(app.handle(), false))
                .menu(&tray_menu)
                // The menu is RIGHT-click only; left-click opens the studio (on_tray_icon_event below).
                // Tauri's default ALSO pops the menu on left-click, so a left-click would do both — off.
                .show_menu_on_left_click(false)
                .on_menu_event(move |app, event| match event.id().as_ref() {
                    "designer" => {
                        // Opens (or focuses) the studio.
                        open_or_focus_studio(app);
                    }
                    "arrange" => {
                        // Each overlay snaps the windows matching ITS monitor's zone rules.
                        let _ = app.emit(bridge::ARRANGE_ZONES_EVENT, ());
                    }
                    "refresh" => overlay_recovery::refresh(app),
                    "refit" => {
                        overlay_diag::log_snapshot(app, "before tray refit");
                        overlay_diag::log_after(app, "after tray refit");
                        // An empty primary layout destroys `main`. If a secondary also disappeared,
                        // there may be no overlay left to reconcile it from this event. Recreate the
                        // hidden primary driver; its startup reconciles secondaries and then reclaims
                        // itself again when the primary layout is still empty.
                        if app.get_webview_window("main").is_none() {
                            command::windows::respawn_main_hidden(app, "tray refit");
                        }
                        // Re-fit every surviving overlay to the current display layout.
                        let _ = app.emit(bridge::REFIT_OVERLAYS_EVENT, ());
                    }
                    "autostart" => {
                        // Flip launch-at-login via the same durable-pref path as Settings, then reflect the
                        // applied state on the check item (clicking a check item doesn't auto-toggle it).
                        let now = autostart::get_autostart_enabled(app.clone()).unwrap_or(false);
                        let applied =
                            autostart::set_autostart_enabled(app.clone(), !now).unwrap_or(now);
                        let _ = autostart_item.set_checked(applied);
                    }
                    update::TRAY_ITEM_ID => {
                        // Open the last-known newer release's page in the default browser.
                        update::open_release_page(app);
                    }
                    "quit" => command::windows::quit_after_flush(app),
                    id => {
                        let _ = tray_items::clicked(app, id) || layout_switch::clicked(app, id);
                    }
                })
                // Left-click (primary button release) opens the designer; right-click still shows
                // the menu above. Match on the button-up edge so a single click fires once.
                .on_tray_icon_event(|tray, event| {
                    // macOS menus open on the press, and the panel decides what the press means.
                    #[cfg(target_os = "macos")]
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state,
                        rect,
                        ..
                    } = event
                    {
                        if button_state == MouseButtonState::Down
                            && !menubar::toggle_panel(tray.app_handle(), rect)
                        {
                            open_or_focus_studio(tray.app_handle());
                        }
                        return;
                    }
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        open_or_focus_studio(tray.app_handle());
                    }
                })
                .build(app)?;
            tray_items::init(app.handle(), tray_menu.clone());
            layout_switch::init(app.handle(), tray_menu);
            #[cfg(target_os = "macos")]
            {
                app.manage(menubar::MenuBar::default());
                menubar::init(app.handle());
            }

            // Global hotkey: toggle edit mode from anywhere (a passive click-through
            // overlay receives no in-app keys). Flips the backend-owned edit state and broadcasts
            // it (same path as Ctrl+E), so every monitor's overlay lands in the same mode. The chord
            // is the user's `edit_hotkey` pref (default Ctrl+Alt+E, or "Off" — AltGr is Ctrl+Alt on
            // Windows, so the default eats AltGr+E on some layouts); a registration failure is
            // logged and leaves no edit hotkey rather than failing startup. See hotkey.rs.
            hotkey::init_edit_hotkey(app.handle(), &update::load_prefs(app.handle()).edit_hotkey);

            // Rescue hotkey (Ctrl+Alt+Shift+E): make EVERY window interactive again and bring it
            // forward. The backend "panic button" for an overlay you can't reach — a click-through
            // window, or one whose webview crashed so its own JS can no longer drop click-through.
            // Handled entirely in Rust, so it works even when the target window's JS is dead.
            let rescue_shortcut = hotkey::rescue_shortcut();
            if let Err(err) =
                app.global_shortcut()
                    .on_shortcut(rescue_shortcut, |app, _shortcut, event| {
                        if event.state() == ShortcutState::Pressed {
                            command::windows::rescue_all(app);
                        }
                    })
            {
                log::error("startup", "failed to register rescue shortcut")
                    .field("error", err)
                    .emit();
            }

            Ok(())
        })
        .build(context)
        .expect("error while running tauri application");

    // No Dock icon for a desktop overlay; opening the studio brings one up (macos.rs). This has to be
    // set before the event loop starts: macOS activates an app that finishes launching as a regular one.
    #[cfg(target_os = "macos")]
    let app = {
        let mut app = app;
        app.set_activation_policy(tauri::ActivationPolicy::Accessory);
        app
    };

    app
        // Tray app: zero windows is a VALID state and must not end the process. It is reached by
        // design — an empty-primary `main` self-destructs to reclaim its renderer, so a layout
        // whose widgets all sit on one secondary monitor lives on a single overlay window; if that
        // window fails to spawn (monitor not yet enumerated at logon, WebView2 hiccup, monitor
        // DDC-switched away), Tauri's default would exit silently ("didn't autostart",
        // 2026-07-10). Prevent it and let keepalive respawn `main` to retry the reconcile cycle.
        // Tray Quit still works: app.exit(0) arrives as `code: Some(0)` and passes through.
        .run(|app, event| {
            // Opening the already-running app from Finder, Spotlight or the Dock.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = &event {
                open_or_focus_studio(app);
            }
            if let tauri::RunEvent::ExitRequested { code, api, .. } = &event
                && keepalive::should_prevent_exit(*code)
            {
                api.prevent_exit();
                keepalive::on_zero_windows(app);
            }
        });

    Ok(())
}
