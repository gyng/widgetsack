//! Background update check. The app ships NO auto-updater (a signed updater was declined), so this
//! only *tells* the user a newer GitHub release exists: a task polls the releases API 30 s after
//! boot and then every 6 h, keeps the latest `AppUpdate` in managed state (`get_app_update` for a
//! studio that opens later), pushes each result to the webview as an `app_update` event, and
//! relabels the tray's "Update available: vX.Y.Z" item — which opens the release page through
//! `open_url` (ShellExecuteW, restricted to the project's own https://github.com/ URLs).
//!
//! The manual About-panel check (`command::application::check_app_update`) funnels through `publish` too, so
//! the tray + studio badge reflect whichever check ran last. Pure seams (`tray_label`,
//! `url_allowed`, `parse_prefs`) hold the logic and the tests.
//!
//! The background check is on unless the `update_check` preference in `<config>/prefs.json` is false
//! (Settings → General → "Check for updates automatically"). It asks GitHub for the latest release and
//! sends nothing about the user. The manual check always works.

use std::collections::BTreeSet;
use std::sync::Mutex;
use std::time::Duration;

use tauri::menu::MenuItem;
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::command::application::{AppUpdate, fetch_app_update};
use widgetsack_core::log;

/// Tauri event carrying the latest successful `AppUpdate` to every webview. Mirrored in
/// client/src/lib/bridge/contract.ts (`EVENTS.appUpdate`) — keep both in sync (AGENTS.md §5).
pub const APP_UPDATE_EVENT: &str = "app_update";

/// Tray menu item id for the update entry (main.rs builds the item and routes its click here).
pub const TRAY_ITEM_ID: &str = "update";

/// Delay before the first background check (let boot settle; the network may not be up yet).
const FIRST_CHECK_DELAY: Duration = Duration::from_secs(30);
/// Interval between background checks. Releases are infrequent; 6 h keeps well clear of the
/// unauthenticated GitHub API quota (60 req/h) even across several instances.
const CHECK_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);

/// Only the project's own release pages may be opened from the tray / studio "open release"
/// affordance: the URL comes back from the GitHub API (untrusted input), so it is pinned to https on
/// github.com under the repo path rather than handed to the shell verbatim.
const ALLOWED_URL_PREFIX: &str = "https://github.com/gyng/widgetsack";

/// Managed state: the last successful check + the tray item the checker relabels.
#[derive(Default)]
pub struct UpdateState {
    latest: Mutex<Option<AppUpdate>>,
    tray_item: Mutex<Option<MenuItem<Wry>>>,
    tray_label: Mutex<Option<TrayLabel>>,
}

/// App-level preferences persisted in `<config>/prefs.json`. Mirrors `AppPrefs` in
/// client/src/lib/core/updateNotice.ts. Unknown fields are ignored; missing ones take the defaults,
/// so an older/partial file never fails to load.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(default)]
pub struct AppPrefs {
    /// Poll GitHub for a newer release in the background (the manual check is unaffected).
    pub update_check: bool,
    /// The global edit-mode accelerator (`"Ctrl+Alt+E"` by default, `"Off"` for none) — see
    /// hotkey.rs, which validates and registers it.
    pub edit_hotkey: String,
    /// Widgets' icons and menu items that Settings keeps out of the tray (tray_items.rs `hide_key`).
    pub tray_hidden: BTreeSet<String>,
    /// Widgets that are only in the tray.
    pub tray_widgets: Vec<crate::tray_items::TrayWidget>,
    /// When which saved layout shows (layout_switch.rs).
    pub layout_rules: Vec<crate::layout_switch::LayoutRule>,
    /// macOS: Claude Code's login may be read from the Keychain (claude_keychain_macos.rs).
    pub claude_keychain: bool,
    /// The Stream Deck plugin may connect (streamdeck.rs).
    pub stream_deck: bool,
}

impl Default for AppPrefs {
    fn default() -> Self {
        Self {
            update_check: true,
            edit_hotkey: crate::hotkey::DEFAULT_EDIT_HOTKEY.to_string(),
            tray_hidden: BTreeSet::new(),
            tray_widgets: Vec::new(),
            layout_rules: Vec::new(),
            claude_keychain: false,
            stream_deck: false,
        }
    }
}

const PREFS_FILE: &str = "prefs.json";

/// Pure seam: `prefs.json` text → prefs. Garbage or a missing file → the defaults.
pub fn parse_prefs(json: &str) -> AppPrefs {
    serde_json::from_str(json).unwrap_or_default()
}

fn prefs_path(app: &AppHandle) -> Option<std::path::PathBuf> {
    crate::config_root(app).ok().map(|d| d.join(PREFS_FILE))
}

/// The persisted preferences (defaults when the file is absent or unreadable).
pub fn load_prefs(app: &AppHandle) -> AppPrefs {
    prefs_path(app)
        .and_then(|p| std::fs::read_to_string(p).ok())
        .map(|s| parse_prefs(&s))
        .unwrap_or_default()
}

/// Serializes every `prefs.json` read-modify-write: two settings saved at once (the update check
/// and the edit hotkey) each loaded the file, changed one field and wrote it back, so the later
/// write silently reverted the other change.
static PREFS_LOCK: Mutex<()> = Mutex::new(());

/// Run `f` holding the prefs lock. The edit hotkey also re-registers inside it, so the persisted
/// and the registered hotkey can't end up from two different requests.
pub(crate) fn with_prefs_lock<T>(f: impl FnOnce() -> T) -> T {
    let _guard = PREFS_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    f()
}

/// Load the prefs at `path`, apply `change`, and write them back. Call under [`with_prefs_lock`].
fn modify_prefs_at(
    path: &std::path::Path,
    change: impl FnOnce(&mut AppPrefs),
) -> Result<AppPrefs, String> {
    let mut prefs = std::fs::read_to_string(path)
        .map(|s| parse_prefs(&s))
        .unwrap_or_default();
    change(&mut prefs);
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(&prefs).map_err(|e| e.to_string())?;
    widgetsack_core::file_io::atomic_write(path, &json)?;
    Ok(prefs)
}

/// Load-modify-save `prefs.json`; returns the saved prefs. Call under [`with_prefs_lock`].
pub(crate) fn modify_prefs(
    app: &AppHandle,
    change: impl FnOnce(&mut AppPrefs),
) -> Result<AppPrefs, String> {
    modify_prefs_at(&prefs_path(app).ok_or("no config dir")?, change)
}

/// Studio: the current preferences.
#[tauri::command(async)]
pub fn get_app_prefs(app: AppHandle) -> AppPrefs {
    load_prefs(&app)
}

/// Studio: turn the background update check on/off. Enabling runs a check right away (so the
/// toggle has a visible effect); disabling relabels the tray to say checks are off.
#[tauri::command]
pub async fn set_update_check(
    window: tauri::WebviewWindow,
    app: AppHandle,
    enabled: bool,
) -> Result<AppPrefs, String> {
    if window.label() != "studio" {
        return Err("set_update_check is only allowed from the studio window".into());
    }
    // The guard is dropped before the check below awaits.
    let prefs = with_prefs_lock(|| modify_prefs(&app, |p| p.update_check = enabled))?;
    if enabled {
        run_check(&app).await;
    } else {
        set_tray(&app, &tray_label_off());
    }
    Ok(prefs)
}

/// Studio, macOS: let AI usage read Claude Code's login from the Keychain, or stop. macOS asks the user
/// before this returns, and the setting is saved only if they agree.
#[cfg(target_os = "macos")]
#[tauri::command]
pub async fn set_claude_keychain(
    window: tauri::WebviewWindow,
    app: AppHandle,
    enabled: bool,
) -> Result<AppPrefs, String> {
    use crate::command::{ai_usage, claude_keychain};
    if window.label() != "studio" {
        return Err("set_claude_keychain is only allowed from the studio window".into());
    }
    if enabled {
        claude_keychain::ask().await?;
    }
    let prefs = with_prefs_lock(|| modify_prefs(&app, |p| p.claude_keychain = enabled))?;
    claude_keychain::allow(enabled);
    ai_usage::forget().await;
    app.state::<widgetsack_telemetry::Telemetry>()
        .ai_usage_changed
        .send_replace(());
    Ok(prefs)
}

/// Whether Claude usage waits for that setting: Claude Code is used here, its login is not in a file, and
/// the Keychain is not allowed. Looks for files only, never in the Keychain.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn claude_needs_keychain(app: AppHandle) -> bool {
    let Ok(dir) = app.path().home_dir().map(|home| home.join(".claude")) else {
        return false;
    };
    !load_prefs(&app).claude_keychain && dir.is_dir() && !dir.join(".credentials.json").exists()
}

/// One background check: publish a result, or relabel the tray on failure.
async fn run_check(app: &AppHandle) {
    match fetch_app_update(app).await {
        Ok(update) => publish(app, &update),
        Err(err) => {
            // Offline / rate-limited is routine — info, not warn, so it doesn't pollute the
            // warn+error default view of the logs pane.
            log::info("update", "background update check failed")
                .field("error", &err)
                .emit();
            set_tray(app, &tray_label(Err(&err)));
        }
    }
}

/// Register the managed state and start the background poll. Called once from `setup`; the tray
/// item is attached separately (`set_tray_item`) once main.rs has built the menu. The poll is a
/// no-op tick while the `update_check` preference is off (re-read every tick, so a toggle in the
/// studio takes effect without a restart).
pub fn init(app: AppHandle) {
    app.manage(UpdateState::default());
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_CHECK_DELAY).await;
        loop {
            if load_prefs(&app).update_check {
                run_check(&app).await;
            } else {
                set_tray(&app, &tray_label_off());
            }
            tokio::time::sleep(CHECK_INTERVAL).await;
        }
    });
}

/// The tray item's label while background checks are off (the item is inert; it can't be hidden).
pub fn tray_label_off() -> TrayLabel {
    TrayLabel {
        text: "Update checks off (Settings → General)",
        version: String::new(),
        enabled: false,
    }
}

/// Attach the tray menu item the checker relabels (built by main.rs after `init`).
pub fn set_tray_item(app: &AppHandle, item: MenuItem<Wry>) {
    if let Some(state) = app.try_state::<UpdateState>()
        && let Ok(mut slot) = state.tray_item.lock()
    {
        *slot = Some(item);
    }
}

/// Record a successful check: store it, notify every webview, and relabel the tray item. Also the
/// sink for the manual About-panel check so both paths keep one source of truth.
pub fn publish(app: &AppHandle, update: &AppUpdate) {
    if let Some(state) = app.try_state::<UpdateState>()
        && let Ok(mut latest) = state.latest.lock()
    {
        *latest = Some(update.clone());
    }
    if update.update_available {
        log::info("update", "newer release available")
            .field("current", &update.current)
            .field("latest", &update.latest)
            .emit();
    }
    let _ = app.emit(APP_UPDATE_EVENT, update);
    set_tray(app, &tray_label(Ok(update)));
}

/// The tray's language is another one now.
pub fn say_again(app: &AppHandle) {
    let label = app
        .try_state::<UpdateState>()
        .and_then(|state| state.tray_label.lock().ok()?.clone());
    set_tray(app, &label.unwrap_or_else(tray_label_off));
}

fn set_tray(app: &AppHandle, label: &TrayLabel) {
    if let Some(state) = app.try_state::<UpdateState>()
        && let Ok(slot) = state.tray_item.lock()
        && let Some(item) = slot.as_ref()
    {
        let text = crate::tray_words::say(label.text).replace("{0}", &label.version);
        let _ = item.set_text(text);
        let _ = item.set_enabled(label.enabled);
        if let Ok(mut said) = state.tray_label.lock() {
            *said = Some(label.clone());
        }
    }
}

/// What the tray's update item should read + whether it is clickable. Tauri menu items can't be
/// hidden, so an up-to-date / unknown state is shown disabled with a status label instead.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TrayLabel {
    /// In English, with `{0}` for the version.
    pub text: &'static str,
    pub version: String,
    pub enabled: bool,
}

/// Pure seam: the tray item for a check outcome (`Ok` = a completed check, `Err` = the failure text).
pub fn tray_label(outcome: Result<&AppUpdate, &str>) -> TrayLabel {
    match outcome {
        Ok(u) if u.update_available => TrayLabel {
            text: "Update available: v{0}",
            version: u.latest.clone(),
            enabled: true,
        },
        Ok(u) => TrayLabel {
            text: "Up to date (v{0})",
            version: u.current.clone(),
            enabled: false,
        },
        Err(_) => TrayLabel {
            text: "Update check failed",
            version: String::new(),
            enabled: false,
        },
    }
}

/// Pure seam: whether `url` may be handed to the shell — https, on github.com, under this repo.
pub fn url_allowed(url: &str) -> bool {
    let Some(rest) = url.strip_prefix(ALLOWED_URL_PREFIX) else {
        return false;
    };
    // Exactly the repo root, or a path/query/fragment under it — never a sibling like
    // `widgetsack-evil` or a userinfo/host trick (the prefix already pins scheme + host).
    (rest.is_empty() || rest.starts_with(['/', '?', '#']))
        && !url.chars().any(|c| c.is_control() || c.is_whitespace())
}

/// The last successful background/manual check, or `None` before the first one completes — the
/// studio reads this on mount so the About tab + nav badge don't wait for the next event.
#[tauri::command]
pub fn get_app_update(state: tauri::State<'_, UpdateState>) -> Option<AppUpdate> {
    state.latest.lock().ok().and_then(|l| l.clone())
}

/// Tray click: open the release page of the last known update (no-op when none is known).
pub fn open_release_page(app: &AppHandle) {
    let url = app
        .try_state::<UpdateState>()
        .and_then(|s| s.latest.lock().ok().and_then(|l| l.clone()))
        .filter(|u| u.update_available)
        .map(|u| u.url);
    if let Some(url) = url
        && let Err(err) = open_url_impl(&url)
    {
        log::warn("update", "failed to open release page")
            .field("error", err)
            .emit();
    }
}

/// Open a project release page in the default browser (ShellExecuteW). Refuses anything that isn't
/// an https URL under github.com/gyng/widgetsack — the value comes from the network, not the user.
#[tauri::command(async)]
pub fn open_url(url: String) -> Result<(), String> {
    open_url_impl(&url)
}

fn open_url_impl(url: &str) -> Result<(), String> {
    if !url_allowed(url) {
        return Err(format!("refusing to open non-project URL: {url}"));
    }
    shell_open(url)
}

#[cfg(target_os = "windows")]
fn shell_open(url: &str) -> Result<(), String> {
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    use windows::core::{HSTRING, w};
    let target = HSTRING::from(url);
    // SAFETY: plain FFI with valid, NUL-terminated wide strings that outlive the call; no window
    // handle (None) so the shell picks the default browser.
    let h = unsafe { ShellExecuteW(None, w!("open"), &target, None, None, SW_SHOWNORMAL) };
    // ShellExecuteW returns a pseudo-HINSTANCE: > 32 means success, ≤ 32 is an error code.
    if h.0 as usize > 32 {
        Ok(())
    } else {
        Err(format!("ShellExecuteW failed (code {})", h.0 as usize))
    }
}

/// `url` passed `url_allowed`, so it is an https URL and can't be read as an option or a file.
#[cfg(target_os = "macos")]
fn shell_open(url: &str) -> Result<(), String> {
    let status = std::process::Command::new("/usr/bin/open")
        .arg(url)
        .status()
        .map_err(|e| e.to_string())?;
    status
        .success()
        .then_some(())
        .ok_or_else(|| format!("open failed ({status})"))
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn shell_open(_url: &str) -> Result<(), String> {
    Err("opening URLs is only supported on Windows".to_string())
}

#[cfg(test)]
mod tests {
    use super::{
        AppPrefs, AppUpdate, TrayLabel, modify_prefs_at, parse_prefs, tray_label, tray_label_off,
        url_allowed, with_prefs_lock,
    };

    #[test]
    fn concurrent_prefs_changes_each_keep_the_others_field() {
        let dir = std::env::temp_dir().join(format!(
            "widgetsack-prefs-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let path = dir.join("prefs.json");
        // A missing file loads as the defaults (and the directory is created on save).
        for round in 0..20 {
            let hotkey = format!("Ctrl+Alt+F{}", round % 12 + 1);
            let check = round % 2 == 0;
            let barrier = std::sync::Barrier::new(2);
            std::thread::scope(|scope| {
                scope.spawn(|| {
                    barrier.wait();
                    with_prefs_lock(|| modify_prefs_at(&path, |p| p.update_check = check)).unwrap();
                });
                scope.spawn(|| {
                    barrier.wait();
                    with_prefs_lock(|| modify_prefs_at(&path, |p| p.edit_hotkey = hotkey.clone()))
                        .unwrap();
                });
            });
            let saved = parse_prefs(&std::fs::read_to_string(&path).unwrap());
            assert_eq!(
                saved,
                AppPrefs {
                    update_check: check,
                    edit_hotkey: hotkey,
                    ..AppPrefs::default()
                },
                "round {round}"
            );
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn update(available: bool) -> AppUpdate {
        AppUpdate {
            current: "0.0.55".into(),
            latest: "0.0.56".into(),
            url: "https://github.com/gyng/widgetsack/releases/tag/v0.0.56".into(),
            update_available: available,
        }
    }

    #[test]
    fn prefs_check_for_updates_unless_turned_off() {
        // A missing or unreadable file checks; a saved "off" (from any version) stays off.
        assert_eq!(parse_prefs(""), AppPrefs::default());
        assert_eq!(parse_prefs("{}"), AppPrefs::default());
        assert_eq!(parse_prefs("not json"), AppPrefs::default());
        assert!(AppPrefs::default().update_check);
        assert!(!parse_prefs(r#"{"update_check":false}"#).update_check);
        // Unknown fields (a newer build's prefs) are ignored, not fatal.
        assert!(parse_prefs(r#"{"update_check":true,"future":1}"#).update_check);
        // A prefs file from before the edit-hotkey setting keeps the default.
        assert_eq!(
            parse_prefs(r#"{"update_check":true}"#).edit_hotkey,
            crate::hotkey::DEFAULT_EDIT_HOTKEY
        );
        assert_eq!(parse_prefs(r#"{"edit_hotkey":"Off"}"#).edit_hotkey, "Off");
        assert!(!tray_label_off().enabled);
    }

    #[test]
    fn tray_label_reflects_each_outcome() {
        assert_eq!(
            tray_label(Ok(&update(true))),
            TrayLabel {
                text: "Update available: v{0}",
                version: "0.0.56".into(),
                enabled: true
            }
        );
        assert_eq!(
            tray_label(Ok(&update(false))),
            TrayLabel {
                text: "Up to date (v{0})",
                version: "0.0.55".into(),
                enabled: false
            }
        );
        let failed = tray_label(Err("offline"));
        assert!(!failed.enabled);
        assert_eq!(failed.text, "Update check failed");
    }

    #[test]
    fn url_allowed_pins_scheme_host_and_repo() {
        assert!(url_allowed("https://github.com/gyng/widgetsack"));
        assert!(url_allowed(
            "https://github.com/gyng/widgetsack/releases/tag/v0.0.56"
        ));
        assert!(url_allowed("https://github.com/gyng/widgetsack?tab=readme"));
        // Wrong scheme / host / repo / a look-alike sibling / embedded whitespace.
        assert!(!url_allowed("http://github.com/gyng/widgetsack/releases"));
        assert!(!url_allowed(
            "https://github.com.evil.example/gyng/widgetsack"
        ));
        assert!(!url_allowed(
            "https://github.com/gyng/widgetsack-evil/releases"
        ));
        assert!(!url_allowed("https://github.com/other/widgetsack"));
        assert!(!url_allowed("https://github.com/gyng/widgetsack/x y"));
        assert!(!url_allowed("https://github.com/gyng/widgetsack/\n"));
        assert!(!url_allowed(""));
    }
}
