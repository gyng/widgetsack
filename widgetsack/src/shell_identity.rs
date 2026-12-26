//! What Windows knows the app by: its id, which joins its windows with its shortcuts on the taskbar, and an
//! icon as sharp as the display asks for.
use windows::Win32::Foundation::{LPARAM, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi};
use windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;
use windows::Win32::UI::WindowsAndMessaging::{
    ICON_BIG, ICON_SMALL, IMAGE_ICON, LR_SHARED, LoadImageW, SM_CXICON, SM_CXSMICON, SendMessageW,
    WM_SETICON,
};
use windows::core::{HSTRING, PCWSTR};

/// `identifier` in tauri.conf.json, which the installer gives the shortcuts.
const APP_ID: &str = "io.github.gyng";
/// The number tauri-build gives the icon in the executable.
const ICON: u16 = 32512;

/// Before any window. Without it a pinned shortcut and the window it opens are two buttons on the
/// taskbar. A second copy for development (`multi`) stays apart from the installed app.
pub fn claim(multi: bool) {
    let id = if multi {
        format!("{APP_ID}.multi")
    } else {
        APP_ID.to_string()
    };
    let _ = unsafe { SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(id)) };
}

/// Tauri gives a window the 32 pixel icon only, which is blurred on a display that is scaled up.
pub fn sharpen_icon(window: &tauri::WebviewWindow) {
    let Ok(hwnd) = window.hwnd() else { return };
    unsafe {
        let Ok(module) = GetModuleHandleW(None) else {
            return;
        };
        let dpi = GetDpiForWindow(hwnd);
        for (which, metric) in [(ICON_BIG, SM_CXICON), (ICON_SMALL, SM_CXSMICON)] {
            let size = GetSystemMetricsForDpi(metric, dpi);
            let name = PCWSTR(ICON as usize as *const u16);
            // Shared: Windows frees it.
            if let Ok(icon) =
                LoadImageW(Some(module.into()), name, IMAGE_ICON, size, size, LR_SHARED)
            {
                let (which, icon) = (WPARAM(which as usize), LPARAM(icon.0 as isize));
                SendMessageW(hwnd, WM_SETICON, Some(which), Some(icon));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::APP_ID;

    #[test]
    fn the_id_is_the_one_the_installer_gives_the_shortcuts() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(config["identifier"], APP_ID);
    }

    /// Upgrades find the installation there, whatever the publisher is called.
    #[test]
    fn the_installer_still_looks_where_older_versions_were_registered() {
        let installer = include_str!("../windows/installer.nsi");
        assert!(installer.contains("!define MANUKEY \"Software\\github\""));
    }
}
