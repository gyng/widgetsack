//! The brightness of a monitor. An external one takes it over the video cable (DDC/CI, ddc.rs); a laptop's
//! own screen through Windows (WMI). Both are slow and can block, so commands run on a blocking thread.
//! Client: lib/ddc/brightness.ts.

/// MCCS VCP code "Luminance".
#[cfg(windows)]
const VCP_BRIGHTNESS: u8 = 0x10;

/// PURE SEAM: what a monitor said (`now` of `most`) as a percentage. `None`: it said nonsense.
#[cfg_attr(not(windows), allow(dead_code))]
fn percent(now: u32, most: u32) -> Option<u32> {
    (most > 0).then(|| (now.min(most) * 100 + most / 2) / most)
}

/// PURE SEAM: `percent` in the unit of a monitor that goes to `most`.
#[cfg_attr(not(windows), allow(dead_code))]
fn raw(percent: u32, most: u32) -> u32 {
    (percent.min(100) * most + 50) / 100
}

/// PURE SEAM: whether a WMI instance (`DISPLAY\LGD05E5\4&2c&0&UID8388688_0`) is the monitor with this
/// durable identity (`LGD05E5-UID8388688`, display.rs).
#[cfg_attr(not(windows), allow(dead_code))]
fn same_panel(instance: &str, stable: &str) -> bool {
    let Some((model, unit)) = stable.split_once('-') else {
        return false;
    };
    let parts: Vec<&str> = instance.split('\\').collect();
    let [_, found, place] = parts[..] else {
        return false;
    };
    found.eq_ignore_ascii_case(model)
        && place
            .rsplit('&')
            .next()
            .and_then(|end| end.split('_').next())
            .is_some_and(|end| end.eq_ignore_ascii_case(unit))
}

/// The brightness of `target` (a durable identity or a GDI name; blank = the primary monitor), 0-100.
#[tauri::command]
pub async fn monitor_brightness(target: String) -> Result<u32, String> {
    tokio::task::spawn_blocking(move || read(&target))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn set_monitor_brightness(target: String, percent: u32) -> Result<(), String> {
    tokio::task::spawn_blocking(move || write(&target, percent.min(100)))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(windows)]
pub fn read(target: &str) -> Result<u32, String> {
    let monitor = crate::ddc::find(target)?;
    match crate::ddc::read_vcp(&monitor, VCP_BRIGHTNESS) {
        Ok((now, most)) => {
            percent(now, most).ok_or_else(|| "The monitor gave no brightness".into())
        }
        Err(error) => panel::read(&monitor.stable).ok_or(error),
    }
}

#[cfg(windows)]
pub fn write(target: &str, percent: u32) -> Result<(), String> {
    let monitor = crate::ddc::find(target)?;
    // Its own scale is read each time: it is not always 100, and this is about as slow as the write.
    match crate::ddc::read_vcp(&monitor, VCP_BRIGHTNESS) {
        Ok((_, most)) if most > 0 => {
            crate::ddc::write_vcp(&monitor, VCP_BRIGHTNESS, raw(percent, most))
        }
        Ok(_) => Err("The monitor gave no brightness".into()),
        Err(error) => panel::write(&monitor.stable, percent).unwrap_or(Err(error)),
    }
}

#[cfg(not(windows))]
pub fn read(_target: &str) -> Result<u32, String> {
    Err("Monitor brightness works on Windows only".into())
}

#[cfg(not(windows))]
pub fn write(_target: &str, _percent: u32) -> Result<(), String> {
    Err("Monitor brightness works on Windows only".into())
}

/// A laptop's own screen.
#[cfg(windows)]
mod panel {
    use windows::Win32::System::Com::{
        CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx,
        CoSetProxyBlanket, CoUninitialize, EOAC_NONE, RPC_C_AUTHN_LEVEL_CALL,
        RPC_C_IMP_LEVEL_IMPERSONATE,
    };
    use windows::Win32::System::Rpc::{RPC_C_AUTHN_WINNT, RPC_C_AUTHZ_NONE};
    use windows::Win32::System::Variant::{VAR_CHANGE_FLAGS, VARIANT, VT_I4, VariantChangeType};
    use windows::Win32::System::Wmi::{
        IWbemClassObject, IWbemLocator, IWbemServices, WBEM_FLAG_FORWARD_ONLY,
        WBEM_FLAG_RETURN_IMMEDIATELY, WBEM_INFINITE, WbemLocator,
    };
    use windows::core::{BSTR, HSTRING, PCWSTR, Result, w};

    /// COM for this thread, released when dropped.
    struct Com(bool);
    impl Com {
        fn start() -> Self {
            // SAFETY: balanced in `drop`, on the same thread.
            Self(unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok())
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

    /// `None`: this monitor is not such a screen.
    pub fn read(stable: &str) -> Option<u32> {
        let _com = Com::start();
        let services = connect().ok()?;
        let screen = instance(&services, "WmiMonitorBrightness", stable)?;
        number(&screen, w!("CurrentBrightness"))
    }

    pub fn write(stable: &str, percent: u32) -> Option<std::result::Result<(), String>> {
        let _com = Com::start();
        let services = connect().ok()?;
        let screen = instance(&services, "WmiMonitorBrightnessMethods", stable)?;
        Some(set(&services, &screen, percent).map_err(|error| error.to_string()))
    }

    fn connect() -> Result<IWbemServices> {
        // SAFETY: plain COM calls with arguments that outlive them.
        unsafe {
            let locator: IWbemLocator = CoCreateInstance(&WbemLocator, None, CLSCTX_INPROC_SERVER)?;
            let none = BSTR::new();
            let services = locator.ConnectServer(
                &BSTR::from(r"ROOT\WMI"),
                &none,
                &none,
                &none,
                0,
                &none,
                None,
            )?;
            CoSetProxyBlanket(
                &services,
                RPC_C_AUTHN_WINNT,
                RPC_C_AUTHZ_NONE,
                PCWSTR::null(),
                RPC_C_AUTHN_LEVEL_CALL,
                RPC_C_IMP_LEVEL_IMPERSONATE,
                None,
                EOAC_NONE,
            )?;
            Ok(services)
        }
    }

    fn instance(services: &IWbemServices, class: &str, stable: &str) -> Option<IWbemClassObject> {
        let query = BSTR::from(format!("SELECT * FROM {class} WHERE Active = TRUE"));
        // SAFETY: as above; `found` has the length that is given.
        unsafe {
            let all = services
                .ExecQuery(
                    &BSTR::from("WQL"),
                    &query,
                    WBEM_FLAG_FORWARD_ONLY | WBEM_FLAG_RETURN_IMMEDIATELY,
                    None,
                )
                .ok()?;
            loop {
                let mut found = [None];
                let mut count = 0;
                // A desktop has none, which is an error here.
                all.Next(WBEM_INFINITE, &mut found, &mut count).ok().ok()?;
                let screen = found[0].take()?;
                if text(&screen, w!("InstanceName"))
                    .is_some_and(|name| super::same_panel(&name, stable))
                {
                    return Some(screen);
                }
            }
        }
    }

    fn value(object: &IWbemClassObject, name: PCWSTR) -> Option<VARIANT> {
        let mut value = VARIANT::default();
        // SAFETY: `value` is a local that outlives the call, and frees what it holds.
        unsafe { object.Get(name, 0, &mut value, None, None) }.ok()?;
        Some(value)
    }

    fn text(object: &IWbemClassObject, name: PCWSTR) -> Option<String> {
        Some(BSTR::try_from(&value(object, name)?).ok()?.to_string())
    }

    fn number(object: &IWbemClassObject, name: PCWSTR) -> Option<u32> {
        let mut number = VARIANT::default();
        // SAFETY: both are locals.
        unsafe {
            VariantChangeType(
                &mut number,
                &value(object, name)?,
                VAR_CHANGE_FLAGS(0),
                VT_I4,
            )
        }
        .ok()?;
        i32::try_from(&number).ok()?.try_into().ok()
    }

    fn set(services: &IWbemServices, screen: &IWbemClassObject, percent: u32) -> Result<()> {
        // SAFETY: as above.
        unsafe {
            let mut class = None;
            services.GetObject(
                &BSTR::from("WmiMonitorBrightnessMethods"),
                Default::default(),
                None,
                Some(&mut class),
                None,
            )?;
            let mut takes = None;
            let class = class.ok_or_else(windows::core::Error::empty)?;
            class.GetMethod(w!("WmiSetBrightness"), 0, &mut takes, std::ptr::null_mut())?;
            let with = takes
                .ok_or_else(windows::core::Error::empty)?
                .SpawnInstance(0)?;
            // Seconds until it applies, then the percentage.
            with.Put(w!("Timeout"), 0, &VARIANT::from(0i32), 0)?;
            with.Put(w!("Brightness"), 0, &VARIANT::from(percent as u8), 0)?;
            let path = text(screen, w!("__PATH")).unwrap_or_default();
            services.ExecMethod(
                &BSTR::from_wide(&HSTRING::from(path)),
                &BSTR::from("WmiSetBrightness"),
                Default::default(),
                None,
                &with,
                None,
                None,
            )
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_monitor_has_its_own_scale() {
        assert_eq!(percent(50, 100), Some(50));
        assert_eq!(percent(127, 255), Some(50));
        assert_eq!(percent(120, 100), Some(100));
        assert_eq!(percent(0, 0), None);
        assert_eq!(raw(50, 100), 50);
        assert_eq!(raw(100, 255), 255);
        assert_eq!(raw(150, 80), 80);
        assert!((0..=100).all(|p| percent(raw(p, 255), 255) == Some(p)));
    }

    #[test]
    fn finds_the_screen_by_its_identity() {
        let instance = r"DISPLAY\LGD05E5\4&2c3a&0&UID8388688_0";
        assert!(same_panel(instance, "LGD05E5-UID8388688"));
        assert!(!same_panel(instance, "LGD05E5-UID838868"));
        assert!(!same_panel(instance, "DEL05E5-UID8388688"));
        assert!(!same_panel(instance, ""));
        assert!(!same_panel("odd", "LGD05E5-UID8388688"));
    }

    /// Changes the brightness of the primary monitor for a moment.
    #[cfg(windows)]
    #[test]
    #[ignore = "changes the brightness of a real monitor"]
    fn a_real_monitor_changes_and_changes_back() {
        let was = read("").unwrap();
        let other = if was > 50 { was - 10 } else { was + 10 };
        write("", other).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(400));
        let changed = read("");
        write("", was).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(400));
        assert_eq!((changed, read("")), (Ok(other), Ok(was)));
    }
}
