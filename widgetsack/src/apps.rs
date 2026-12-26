//! For the Launcher widget: the apps on this computer, and the icon of an app, file or folder.
//! Starting one is `command/open.rs`.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use serde::Serialize;

/// Enough for the largest launcher there can be, a few dozen KB each.
const MAX_KEPT: usize = 128;
/// Sharp at the largest size a launcher shows, also on a scaled monitor.
const PIXELS: u32 = 128;

/// Mirrors `InstalledApp` in client/src/lib/core/launcher.ts.
#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct InstalledApp {
    pub name: String,
    /// What `open_target` opens.
    pub target: String,
}

/// PNG data URLs by target.
#[derive(Default)]
pub struct Icons(Mutex<HashMap<String, Arc<str>>>);

/// PURE SEAM: whether to ask the system about `target`'s icon. Never for a computer on the network: that
/// would sign in to one named by a layout from someone else. Nor for a web address, which has none.
fn may_look_up(target: &str) -> bool {
    let shell_folder = target
        .get(..6)
        .is_some_and(|start| start.eq_ignore_ascii_case("shell:"));
    !target.is_empty()
        && !target.contains(['\0', '%'])
        && !target.starts_with('\\')
        && (cfg!(target_os = "macos") || !target.starts_with('/'))
        && (shell_folder || !target.contains(':') || target.as_bytes().get(1) == Some(&b':'))
}

/// The apps in the Start menu (on a Mac, in the Applications folders), by name.
#[tauri::command(async)]
pub fn installed_apps() -> Result<Vec<InstalledApp>, String> {
    let mut apps = os::apps()?;
    apps.sort_by_cached_key(|app| (app.name.to_lowercase(), app.target.clone()));
    apps.dedup_by(|a, b| a.name == b.name && a.target == b.target);
    Ok(apps)
}

/// The icon of what `target` opens, as a PNG data URL.
#[tauri::command(async)]
pub fn app_icon(icons: tauri::State<'_, Icons>, target: String) -> Option<Arc<str>> {
    let target = target.trim();
    if !may_look_up(target) {
        return None;
    }
    let kept = || icons.0.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(icon) = kept().get(target) {
        return Some(icon.clone());
    }
    // Without one it is asked for again the next time: an app can be installed later.
    let icon: Arc<str> = os::icon(target)?.into();
    let mut all = kept();
    if all.len() >= MAX_KEPT {
        all.clear();
    }
    all.insert(target.to_string(), icon.clone());
    Some(icon)
}

#[cfg(windows)]
mod os {
    use base64::Engine;
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::Graphics::Gdi::{
        BI_RGB, BITMAP, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS, DeleteObject, GetDC,
        GetDIBits, GetObjectW, HBITMAP, ReleaseDC,
    };
    use windows::Win32::System::Com::{
        COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoInitializeEx, CoTaskMemFree,
        CoUninitialize,
    };
    use windows::Win32::UI::Shell::{
        BHID_EnumItems, IEnumShellItems, IShellItem, IShellItemImageFactory,
        SHCreateItemFromParsingName, SIGDN, SIGDN_NORMALDISPLAY, SIGDN_PARENTRELATIVEPARSING,
        SIIGBF_ICONONLY,
    };
    use windows::core::{HSTRING, Result, w};

    use super::{InstalledApp, PIXELS};

    /// The virtual folder with everything that the Start menu lists.
    const APPS: &str = r"shell:AppsFolder\";

    /// COM for this thread, released when dropped.
    struct Com(bool);
    impl Com {
        fn start() -> Self {
            // SAFETY: balanced in `drop`, on the same thread.
            Self(
                unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) }
                    .is_ok(),
            )
        }
    }
    impl Drop for Com {
        fn drop(&mut self) {
            if self.0 {
                // SAFETY: acquired in `start`.
                unsafe { CoUninitialize() };
            }
        }
    }

    pub fn apps() -> std::result::Result<Vec<InstalledApp>, String> {
        let _com = Com::start();
        list().map_err(|error| error.to_string())
    }

    fn list() -> Result<Vec<InstalledApp>> {
        // SAFETY: every pointer is to a local that outlives its call.
        unsafe {
            let folder: IShellItem = SHCreateItemFromParsingName(w!("shell:AppsFolder"), None)?;
            let items: IEnumShellItems = folder.BindToHandler(None, &BHID_EnumItems)?;
            let mut found = Vec::new();
            loop {
                let mut next = [None];
                // S_FALSE at the end is not an error.
                if items.Next(&mut next, None).is_err() {
                    break;
                }
                let [Some(item)] = next else { break };
                if let (Some(name), Some(id)) = (
                    text(&item, SIGDN_NORMALDISPLAY),
                    text(&item, SIGDN_PARENTRELATIVEPARSING),
                ) {
                    found.push(InstalledApp {
                        name,
                        target: format!("{APPS}{id}"),
                    });
                }
            }
            Ok(found)
        }
    }

    unsafe fn text(item: &IShellItem, kind: SIGDN) -> Option<String> {
        unsafe {
            let text = item.GetDisplayName(kind).ok()?;
            let owned = text.to_string().ok();
            CoTaskMemFree(Some(text.0.cast()));
            owned.filter(|text| !text.is_empty())
        }
    }

    pub fn icon(target: &str) -> Option<String> {
        let _com = Com::start();
        let path = if target.contains([':', '\\', '/']) {
            target.to_string()
        } else {
            find(target)?
        };
        let png = draw(&path).ok().flatten()?;
        let data = base64::engine::general_purpose::STANDARD.encode(png);
        Some(format!("data:image/png;base64,{data}"))
    }

    /// Where a bare name such as `notepad` or `chrome.exe` is: as Windows itself looks for it.
    fn find(name: &str) -> Option<String> {
        use winreg::RegKey;
        use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
        let file = if name.contains('.') {
            name.to_string()
        } else {
            format!("{name}.exe")
        };
        let key = format!(r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{file}");
        let registered = [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE]
            .into_iter()
            .find_map(|root| {
                let key = RegKey::predef(root).open_subkey(&key).ok()?;
                let path: String = key.get_value("").ok()?;
                Some(path.trim_matches('"').to_string())
            });
        registered.or_else(|| {
            std::env::split_paths(&std::env::var_os("PATH")?)
                .map(|folder| folder.join(&file))
                .find(|path| path.is_file())
                .map(|path| path.to_string_lossy().into_owned())
        })
    }

    fn draw(path: &str) -> Result<Option<Vec<u8>>> {
        // SAFETY: the bitmap is ours to delete, and is deleted once.
        unsafe {
            let item: IShellItemImageFactory =
                SHCreateItemFromParsingName(&HSTRING::from(path), None)?;
            let side = PIXELS as i32;
            // Right after the app starts, Windows may not have an icon ready.
            let mut tries = 0;
            let bitmap = loop {
                match item.GetImage(SIZE { cx: side, cy: side }, SIIGBF_ICONONLY) {
                    Err(_) if tries < 5 => tries += 1,
                    done => break done?,
                }
                std::thread::sleep(std::time::Duration::from_millis(200));
            };
            let png = read(bitmap);
            let _ = DeleteObject(bitmap.into());
            Ok(png)
        }
    }

    unsafe fn read(bitmap: HBITMAP) -> Option<Vec<u8>> {
        let mut shape = BITMAP::default();
        // SAFETY: the buffers are as large as the sizes given with them.
        let pixels = unsafe {
            GetObjectW(
                bitmap.into(),
                size_of::<BITMAP>() as i32,
                Some((&raw mut shape).cast()),
            );
            let (w, h) = (shape.bmWidth, shape.bmHeight);
            if w <= 0 || h <= 0 || w > 1024 || h > 1024 {
                return None;
            }
            let mut info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: w,
                    biHeight: -h, // from the top
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut pixels = vec![0u8; (w * h * 4) as usize];
            let screen = GetDC(None);
            let lines = GetDIBits(
                screen,
                bitmap,
                0,
                h as u32,
                Some(pixels.as_mut_ptr().cast()),
                &mut info,
                DIB_RGB_COLORS,
            );
            ReleaseDC(None, screen);
            if lines != h {
                return None;
            }
            pixels
        };
        super::encode(
            shape.bmWidth as u32,
            shape.bmHeight as u32,
            super::straight(pixels),
        )
    }
}

/// PURE SEAM: blue-green-red pixels with the opacity multiplied in, as Windows draws icons, to a PNG's.
#[cfg_attr(not(windows), allow(dead_code))]
fn straight(mut pixels: Vec<u8>) -> Vec<u8> {
    // Icons from before there was opacity leave it at zero everywhere.
    let opaque = pixels.as_chunks::<4>().0.iter().all(|p| p[3] == 0);
    for p in pixels.as_chunks_mut::<4>().0 {
        p.swap(0, 2);
        if opaque {
            p[3] = 255;
        } else if p[3] != 0 && p[3] != 255 {
            let alpha = u16::from(p[3]);
            for color in &mut p[..3] {
                *color = ((u16::from(*color) * 255 + alpha / 2) / alpha).min(255) as u8;
            }
        }
    }
    pixels
}

#[cfg_attr(not(windows), allow(dead_code))]
fn encode(w: u32, h: u32, rgba: Vec<u8>) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out, w, h);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header().ok()?;
    writer.write_image_data(&rgba).ok()?;
    writer.finish().ok()?;
    Some(out)
}

#[cfg(target_os = "macos")]
mod os {
    use super::InstalledApp;
    use std::path::{Path, PathBuf};

    fn folders() -> Vec<PathBuf> {
        let mut folders: Vec<PathBuf> = [
            "/Applications",
            "/Applications/Utilities",
            "/System/Applications",
            "/System/Applications/Utilities",
        ]
        .map(PathBuf::from)
        .into();
        folders.extend(std::env::home_dir().map(|home| home.join("Applications")));
        folders
    }

    pub fn apps() -> Result<Vec<InstalledApp>, String> {
        Ok(folders()
            .iter()
            .filter_map(|folder| std::fs::read_dir(folder).ok())
            .flatten()
            .filter_map(|entry| {
                let path = entry.ok()?.path();
                (path.extension()? == "app").then_some(())?;
                Some(InstalledApp {
                    name: path.file_stem()?.to_string_lossy().into_owned(),
                    target: path.to_string_lossy().into_owned(),
                })
            })
            .collect())
    }

    pub fn icon(target: &str) -> Option<String> {
        let path = if target.contains('/') {
            PathBuf::from(target)
        } else {
            let file = format!("{}.app", target.trim_end_matches(".app"));
            folders()
                .iter()
                .map(|folder| folder.join(&file))
                .find(|path| path.exists())?
        };
        Path::new(&path).exists().then_some(())?;
        crate::macos::file_icon(&path, super::PIXELS)
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod os {
    pub fn apps() -> Result<Vec<super::InstalledApp>, String> {
        Err("Apps can't be listed on this system".into())
    }
    pub fn icon(_target: &str) -> Option<String> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn icons_are_looked_up_on_this_computer_only() {
        for target in [
            "notepad",
            "a.exe",
            r"C:\Games\a.exe",
            r"shell:AppsFolder\x!App",
        ] {
            assert!(may_look_up(target), "{target}");
        }
        for target in [
            "",
            r"\\server\share\a.exe",
            "https://example.com",
            "steam://rungameid/1",
            "file://server/share",
            r"%SERVER%\a.exe",
            "a\0b",
        ] {
            assert!(!may_look_up(target), "{target}");
        }
        assert_eq!(may_look_up("//server/a"), cfg!(target_os = "macos"));
    }

    #[test]
    fn pixels_become_those_of_a_png() {
        assert_eq!(
            straight(vec![10, 20, 30, 255, 50, 0, 100, 128, 0, 0, 0, 0]),
            [30, 20, 10, 255, 199, 0, 100, 128, 0, 0, 0, 0]
        );
        assert_eq!(straight(vec![1, 2, 3, 0]), [3, 2, 1, 255]);
        let png = encode(1, 1, vec![1, 2, 3, 4]).unwrap();
        assert!(png.starts_with(b"\x89PNG"));
    }

    #[cfg(windows)]
    #[test]
    fn windows_lists_its_apps_and_draws_their_icons() {
        let apps = installed_apps().unwrap();
        assert!(!apps.is_empty());
        assert!(os::icon(r"C:\Windows\explorer.exe").is_some());
        assert!(os::icon(r"C:\Windows").is_some());
        assert!(os::icon(r"C:\no such file.exe").is_none());
    }
}
