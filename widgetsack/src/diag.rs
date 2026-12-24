//! Diagnostics helpers for the studio's Diagnostics tab: where the on-disk log lives and a way to
//! reveal it. The rotating JSON-lines log itself is written by log.rs; this just resolves its
//! path (so the panel can show it / put it in a copied report) and pops the folder in Explorer.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

/// File name of the rotating log under the app log dir (mirrors log.rs's `LOG_FILE_NAME`).
const LOG_FILE_NAME: &str = "widgetsack.log";

/// Absolute path of the app's log file: what log.rs resolved in `init`, or — before it is wired /
/// if the log dir was unavailable then — the same app-log-dir join it would have made.
fn resolve_log_file(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(path) = widgetsack_core::log::log_file_path() {
        return Ok(path);
    }
    let dir = app
        .path()
        .app_log_dir()
        .map_err(|e| format!("no app log dir: {e}"))?;
    Ok(dir.join(LOG_FILE_NAME))
}

/// The directory Explorer should open for a log file path. Pure seam: the parent, or the path
/// itself when it has none (a bare file name).
fn dir_to_reveal(log_file: &Path) -> PathBuf {
    log_file
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .map(Path::to_path_buf)
        .unwrap_or_else(|| log_file.to_path_buf())
}

/// Absolute path of the rotating log file (shown in the Diagnostics tab + the copied report).
#[tauri::command]
pub fn log_file_path(app: AppHandle) -> Result<String, String> {
    Ok(resolve_log_file(&app)?.to_string_lossy().into_owned())
}

#[cfg(target_os = "windows")]
const FOLDER_OPENER: &str = "explorer.exe";
#[cfg(target_os = "macos")]
const FOLDER_OPENER: &str = "/usr/bin/open";
#[cfg(not(any(target_os = "windows", target_os = "macos")))]
const FOLDER_OPENER: &str = "xdg-open";

/// Show `dir` in the system file manager, creating it first.
pub fn open_folder(dir: &std::path::Path) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    std::process::Command::new(FOLDER_OPENER)
        .arg(dir)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Open the log folder in the file manager (creating it first, so a fresh install still has somewhere to
/// land). Best-effort: spawn failure is returned as the error string.
#[tauri::command(async)]
pub fn reveal_log_dir(app: AppHandle) -> Result<(), String> {
    let dir = dir_to_reveal(&resolve_log_file(&app)?);
    open_folder(&dir)
}

/// Open the `sacks/` folder (the exported `<name>.sack.json` bundles, under the app config root —
/// isolated per `--multi` instance like every other config path) in Explorer, creating it first so
/// a fresh install still has somewhere to land. Same best-effort shape as `reveal_log_dir`.
/// Register alongside it in `main.rs` (`diag::reveal_sacks_dir`); the studio's Sacks section calls
/// `invoke("reveal_sacks_dir")` from its "Open sacks folder" button.
#[tauri::command(async)]
pub fn reveal_sacks_dir(app: AppHandle) -> Result<(), String> {
    let dir = crate::config_root(&app)?.join("sacks");
    open_folder(&dir)
}

#[cfg(test)]
mod tests {
    use super::dir_to_reveal;
    use std::path::Path;

    #[test]
    fn dir_to_reveal_is_the_log_files_folder() {
        assert_eq!(
            dir_to_reveal(Path::new(
                "C:/Users/x/AppData/Local/widgetsack/logs/widgetsack.log"
            )),
            Path::new("C:/Users/x/AppData/Local/widgetsack/logs")
        );
        // A bare file name has no usable parent → reveal the path itself rather than "".
        assert_eq!(
            dir_to_reveal(Path::new("widgetsack.log")),
            Path::new("widgetsack.log")
        );
    }
}
