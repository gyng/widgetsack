//! Opens what a widget points at: a headline's page, or the app, folder or address of a button.

/// Only a web page: a headline's address comes from the feed, not from the user.
fn is_web_page(target: &str) -> bool {
    reqwest::Url::parse(target)
        .is_ok_and(|url| matches!(url.scheme(), "http" | "https") && url.host_str().is_some())
}

/// Open `target` the way the system would on a double-click. `link` allows web pages only.
#[tauri::command(async)]
pub fn open_target(target: String, link: bool) -> Result<(), String> {
    let target = target.trim();
    if target.is_empty() || target.contains('\0') {
        return Err("Nothing to open".into());
    }
    if link && !is_web_page(target) {
        return Err("Not a web page".into());
    }
    open(target)
}

#[cfg(windows)]
fn open(target: &str) -> Result<(), String> {
    use windows::Win32::System::Com::{
        COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoInitializeEx, CoUninitialize,
    };
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    use windows::core::{HSTRING, PCWSTR, w};

    let file = HSTRING::from(target);
    // SAFETY: the strings outlive the call, and COM is released only where it was acquired.
    let code = unsafe {
        let com = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
        let code = ShellExecuteW(
            None,
            w!("open"),
            &file,
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        );
        if com.is_ok() {
            CoUninitialize();
        }
        code.0 as usize
    };
    // Values up to 32 are errors.
    match code {
        33.. => Ok(()),
        2 | 3 => Err(format!("There is no app, file or folder called {target}")),
        31 => Err(format!("No app on this computer opens {target}")),
        _ => Err(format!("Windows could not open {target} (error {code})")),
    }
}

#[cfg(not(windows))]
fn open(target: &str) -> Result<(), String> {
    let mut command;
    if cfg!(target_os = "macos") {
        command = std::process::Command::new("/usr/bin/open");
        // A bare name is an app; anything else is a path or an address.
        if !target.contains(['/', ':']) {
            command.arg("-a");
        } else if target.starts_with('-') {
            return Err("Not a path or an address".into());
        }
    } else {
        command = std::process::Command::new("xdg-open");
    }
    let status = command.arg(target).status().map_err(|e| e.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("Could not open {target}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_headline_opens_web_pages_only() {
        assert!(is_web_page("https://example.com/a?b=c"));
        assert!(is_web_page("http://example.com"));
        for target in [
            "file:///C:/Windows/System32/calc.exe",
            "C:\\Windows\\System32\\calc.exe",
            "calc.exe",
            "\\\\host\\share\\x.exe",
            "ms-settings:display",
            "javascript:alert(1)",
        ] {
            assert!(!is_web_page(target), "{target}");
            assert!(open_target(target.into(), true).is_err(), "{target}");
        }
    }

    #[test]
    fn nothing_is_not_opened() {
        assert!(open_target("  ".into(), false).is_err());
        assert!(open_target("a\0b".into(), false).is_err());
    }
}
