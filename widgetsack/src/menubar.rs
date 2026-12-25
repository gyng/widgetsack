//! macOS menu bar: live readings beside the tray icon, and a panel of widgets under it.
//!
//! Set up in Studio (client: MenuBarSettings.tsx), which saves `menubar.json` in the config folder. The
//! defaults below apply without one. It is read at startup and each time the panel opens. The text is
//! made here rather than in a webview so an idle menu bar costs no renderer. The panel is an ordinary
//! webview window (client: MenuBarPanel.tsx) created on first use and hidden, not destroyed, after.

use std::collections::{BTreeMap, HashSet};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::image::Image;
use tauri::window::{Effect, EffectState, EffectsBuilder};
use tauri::{AppHandle, Emitter, Manager, Rect, WebviewUrl, WindowEvent};

use crate::awake;
use crate::icon_image::{MAX_IMAGE, decode};
use crate::tray_items::{self, TrayItem};
use widgetsack_core::{bridge, log};
use widgetsack_telemetry::Telemetry;
use widgetsack_telemetry::samples::{SensorSample, SensorValue};

pub const PANEL: &str = "menubar";
pub const TRAY: &str = "main";
const PANEL_WIDTH: f64 = 320.0;
/// Must match MenuBarPanel.css.
const PANEL_PADDING: f64 = 12.0;
const PANEL_GAP: f64 = 8.0;
const PANEL_FOOTER: f64 = 36.0;
/// Clicking the icon while the panel is open first takes its focus (which hides it), then arrives as a
/// click. Within this long, that click means "close", not "open again".
const REOPEN_GUARD: Duration = Duration::from_millis(300);

/// Mirrors `MenuBarConfig` in client/src/lib/core/menuBar.ts.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(default)]
pub struct Config {
    enabled: bool,
    items: Vec<Item>,
    widgets: Vec<PanelWidget>,
    look: Look,
}

/// Mirrors `MenuBarLook` in client/src/lib/core/menuBar.ts.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(default)]
struct Look {
    /// A name in `built_in_icon`, "custom" for `image`, or "none".
    icon: String,
    /// The user's own: a PNG data URL, already scaled down by Studio.
    image: String,
    /// Draw `image` in the menu bar's own colour, by its shape alone.
    tint: bool,
    /// "system" or "mono".
    font: String,
    /// Points; 0 is the menu bar's own.
    size: f64,
    /// "regular", "medium" or "bold".
    weight: String,
    /// Between two readings.
    separator: String,
    /// The panel's, in points.
    width: f64,
    /// The panel's theme, or empty to match macOS. Read by its page.
    theme: String,
}

impl Default for Look {
    fn default() -> Self {
        Look {
            icon: "cat".into(),
            image: String::new(),
            tint: true,
            font: "system".into(),
            size: 0.0,
            weight: "regular".into(),
            separator: "  ".into(),
            width: PANEL_WIDTH,
            theme: String::new(),
        }
    }
}

impl Look {
    fn panel_width(&self) -> f64 {
        self.width.clamp(240.0, 640.0)
    }
}

/// One-colour glyphs, drawn from the paths in client/src/lib/widgets/Icon.tsx. The menu bar tints them.
fn built_in_icon(name: &str) -> Option<Image<'static>> {
    Some(match name {
        "cat" => tauri::include_image!("icons/menubar.png"),
        "cat-awake" => tauri::include_image!("icons/menubar-awake.png"),
        "cup" => tauri::include_image!("icons/menubar/cup.png"),
        "gauge" => tauri::include_image!("icons/menubar/gauge.png"),
        "chart" => tauri::include_image!("icons/menubar/chart.png"),
        "chip" => tauri::include_image!("icons/menubar/chip.png"),
        "wave" => tauri::include_image!("icons/menubar/wave.png"),
        "bolt" => tauri::include_image!("icons/menubar/bolt.png"),
        _ => return None,
    })
}

/// PURE SEAM: the icon to show now, or None for the text alone. The cat is filled in while the computer
/// is kept awake; any other choice makes way for a cup. There is always something to click.
fn icon_now(config: &Config, awake: bool) -> Option<&str> {
    let bare = !config.enabled || config.items.is_empty();
    match config.look.icon.as_str() {
        "none" if !awake && !bare => None,
        "none" if !awake => Some("cat"),
        "cat" => Some(if awake { "cat-awake" } else { "cat" }),
        _ if awake => Some("cup"),
        name => Some(name),
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
struct Item {
    sensor: String,
    #[serde(default)]
    label: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
struct PanelWidget {
    r#type: String,
    height: f64,
    #[serde(default)]
    config: serde_json::Map<String, serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    sensor: Option<String>,
}

impl Default for Config {
    fn default() -> Self {
        let item = |sensor: &str, label: &str| Item {
            sensor: sensor.into(),
            label: label.into(),
        };
        let widget = |r#type: &str, height| PanelWidget {
            r#type: r#type.into(),
            height,
            config: Default::default(),
            sensor: None,
        };
        Config {
            enabled: true,
            items: vec![item("cpu.total", "CPU"), item("mem.used", "MEM")],
            widgets: vec![
                widget("readings", 94.0),
                widget("disks", 80.0),
                widget("battery", 50.0),
                widget("wifi", 60.0),
                widget("volume", 40.0),
                widget("keepawake", 40.0),
            ],
            look: Look::default(),
        }
    }
}

#[derive(Default)]
struct State {
    config: Config,
    values: BTreeMap<String, String>,
    title: String,
    /// What the icon was last drawn from.
    icon: Option<(Option<String>, String, bool)>,
    /// The widest each reading has been, so the text beside the icon keeps its width.
    widths: BTreeMap<String, usize>,
    hidden_at: Option<Instant>,
    /// What the hidden panel showed, kept here so nothing is read for it.
    panel_demand: Option<HashSet<String>>,
}

#[derive(Default)]
pub struct MenuBar(Mutex<State>);

impl MenuBar {
    fn lock(&self) -> std::sync::MutexGuard<'_, State> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// PURE SEAM: a reading short enough for the menu bar. What each id means follows
/// `guessSensorFormat` and `guessSensorUnit` in client/src/lib/core/format.ts. Only our own ids say
/// anything: "ha.sensor.backup" is not a transfer rate.
fn format_value(sensor: &str, value: f64) -> String {
    let (source, name) = sensor.split_once('.').unwrap_or((sensor, ""));
    let ends = |suffixes: &[&str]| suffixes.iter().any(|suffix| sensor.ends_with(suffix));
    match sensor {
        "np.position" | "np.duration" => return clock(value),
        "np.progress" | "audio.volume" => return format!("{value:.0}%"),
        "awake.left" => return duration(value),
        _ if source == "ai" && ends(&[".left"]) => return duration(value),
        _ if source == "ai" => return format!("{value:.0}%"),
        _ => {}
    }
    let hardware = [
        "cpu", "mem", "swap", "gpu", "disk", "net", "host", "battery", "proc",
    ]
    .contains(&source)
        && !name.starts_with("ping.")
        && !name.starts_with("conn.");
    if hardware {
        match sensor {
            "net.down"
            | "net.up"
            | "net.total"
            | "net.linkspeed.rx"
            | "net.linkspeed.tx"
            | "gpu.pcie.rx"
            | "gpu.pcie.tx"
            | "proc.disk.top.bytes" => {
                return format!("{}/s", bytes(value));
            }
            "cpu.total" | "mem.used" | "swap.used" | "gpu.util" | "gpu.vram" | "gpu.mem.util"
            | "gpu.fan" | "battery.percent" | "net.wifi.signal" => return format!("{value:.0}%"),
            "host.uptime" | "host.idle" | "battery.time" => return duration(value),
            "gpu.temp" => return format!("{value:.0}°"),
            "gpu.power" | "gpu.power.limit" => return format!("{value:.0}W"),
            "gpu.clock.core" | "gpu.clock.mem" => return format!("{value:.0}MHz"),
            "net.wifi.rssi" => return format!("{value:.0}dBm"),
            _ if ends(&[".read", ".write"]) => return format!("{}/s", bytes(value)),
            _ if name.starts_with("watch.") && ends(&[".cpu"]) => return format!("{value:.0}%"),
            _ if name.starts_with("watch.") && ends(&[".mem"]) => return bytes(value),
            _ if ends(&[".pct"]) => return format!("{value:.0}%"),
            _ if ends(&[".freq", "cpu.freq.current", "cpu.freq.max"]) => {
                return format!("{value:.0}MHz");
            }
            _ if sensor.starts_with("cpu.core.") => return format!("{value:.0}%"),
            _ if ends(&[".total", ".free", ".available", ".used", ".bytes"])
                || ["mem.commit.", "mem.cached", "mem.kernel."]
                    .iter()
                    .any(|prefix| sensor.starts_with(prefix)) =>
            {
                return bytes(value);
            }
            _ => {}
        }
    }
    if value.fract() == 0.0 {
        format!("{value:.0}")
    } else {
        format!("{value:.1}")
    }
}

/// A track's time: "3:07", "1:02:03".
fn clock(seconds: f64) -> String {
    let seconds = seconds.max(0.0) as u64;
    let (hours, minutes, seconds) = (seconds / 3_600, seconds / 60 % 60, seconds % 60);
    match hours {
        0 => format!("{minutes}:{seconds:02}"),
        _ => format!("{hours}:{minutes:02}:{seconds:02}"),
    }
}

/// The two largest units: "3d 4h", "2h 5m", "45s".
fn duration(seconds: f64) -> String {
    let seconds = seconds.max(0.0) as u64;
    let (days, hours, minutes) = (seconds / 86_400, seconds / 3_600 % 24, seconds / 60 % 60);
    match (days, hours, minutes) {
        (0, 0, 0) => format!("{seconds}s"),
        (0, 0, m) => format!("{m}m"),
        (0, h, m) => format!("{h}h {m}m"),
        (d, h, _) => format!("{d}d {h}h"),
    }
}

fn bytes(value: f64) -> String {
    let mut value = value.max(0.0);
    for unit in ["B", "K", "M", "G"] {
        if value < 1000.0 {
            let decimals = usize::from(value < 10.0 && unit != "B" && unit != "K");
            return format!("{value:.decimals$}{unit}");
        }
        value /= 1024.0;
    }
    format!("{value:.1}T")
}

/// As wide as a digit, where the digits all share one width (`menu_bar_font`).
const FIGURE_SPACE: char = '\u{2007}';

/// PURE SEAM: the text beside the icon. A sensor without a reading yet shows a dash. Each reading is
/// padded to the widest it has been (a percentage to "100%"), or every icon to its left would move
/// whenever a digit came or went.
fn title(
    items: &[Item],
    values: &BTreeMap<String, String>,
    widths: &mut BTreeMap<String, usize>,
    separator: &str,
) -> String {
    items
        .iter()
        .map(|item| {
            let value = values.get(&item.sensor).map_or("–", String::as_str);
            let length = value.chars().count();
            let least = if value.ends_with('%') { 4 } else { 0 };
            let width = widths.entry(item.sensor.clone()).or_default();
            *width = length.max(least).max(*width);
            let pad: String = std::iter::repeat_n(FIGURE_SPACE, *width - length).collect();
            let text = format!("{pad}{value}");
            if item.label.is_empty() {
                text
            } else {
                format!("{} {text}", item.label)
            }
        })
        .collect::<Vec<_>>()
        .join(separator)
}

/// PURE SEAM: fold a telemetry batch into `values`, keeping only the shown sensors.
fn absorb(items: &[Item], values: &mut BTreeMap<String, String>, batch: &[SensorSample]) {
    for sample in batch {
        let sensor = sample.sensor.as_str();
        if !items.iter().any(|item| item.sensor == sensor) {
            continue;
        }
        let text = match &sample.value {
            SensorValue::Scalar(number) if number.is_finite() => format_value(sensor, *number),
            SensorValue::Text(text) => text.chars().take(24).collect(),
            _ => continue,
        };
        values.insert(sensor.to_string(), text);
    }
}

fn panel_height(widgets: &[PanelWidget]) -> f64 {
    let content: f64 = widgets
        .iter()
        .map(|widget| widget.height.clamp(20.0, 600.0) + PANEL_GAP)
        .sum();
    content + 2.0 * PANEL_PADDING + PANEL_FOOTER
}

/// A display in points, the unit all displays share.
#[derive(Clone, Copy, Debug)]
struct Display {
    scale: f64,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl Display {
    fn contains(&self, (x, y): (f64, f64)) -> bool {
        (self.x..self.x + self.width).contains(&x) && (self.y..self.y + self.height).contains(&y)
    }
}

/// PURE SEAM: the panel's top-left, centred under the icon and kept on its display.
fn panel_position(icon: (f64, f64, f64, f64), width: f64, screen: (f64, f64)) -> (f64, f64) {
    let (x, y, w, h) = icon;
    let (left, screen_width) = screen;
    let max = (left + screen_width - width).max(left);
    ((x + w / 2.0 - width / 2.0).clamp(left, max), y + h)
}

fn load(app: &AppHandle) -> Config {
    let Ok(dir) = crate::config_root(app) else {
        return Config::default();
    };
    match std::fs::read_to_string(dir.join("menubar.json")) {
        Ok(text) => serde_json::from_str(&text).unwrap_or_else(|err| {
            log::warn("menubar", "menubar.json is not valid; using the defaults")
                .field("error", err)
                .emit();
            Config::default()
        }),
        Err(_) => Config::default(),
    }
}

/// Adopt `config`: tell the sensor loop what the text needs, and redraw it.
fn apply(app: &AppHandle, config: Config) {
    let demand: HashSet<String> = if config.enabled {
        config
            .items
            .iter()
            .map(|item| item.sensor.clone())
            .collect()
    } else {
        HashSet::new()
    };
    let known = app
        .state::<Telemetry>()
        .set_demand("menubar-text", demand, || true);
    let look = config.look.clone();
    {
        let menubar = app.state::<MenuBar>();
        let mut state = menubar.lock();
        state.config = config;
        // A new reading may not change for hours: start from what its source last said.
        let State { config, values, .. } = &mut *state;
        absorb(&config.items, values, &known);
    }
    if let Some(tray) = app.tray_by_id(TRAY) {
        let _ = tray.with_inner_tray_icon(move |tray| {
            if let Some(item) = tray.ns_status_item() {
                crate::macos::menu_bar_font(&item, look.font == "mono", look.size, &look.weight);
            }
        });
    }
    redraw(app);
    awake_changed(app);
    let _ = app.emit_to("main", bridge::MENUBAR_SENSORS_EVENT, ());
}

/// Keep awake, or what the menu bar shows of it, changed.
pub fn awake_changed(app: &AppHandle) {
    draw_icon(app);
    show_tray_items(app);
}

fn draw_icon(app: &AppHandle) {
    let awake = awake::is_on(app);
    let (name, image, tint) = {
        let menubar = app.state::<MenuBar>();
        let mut state = menubar.lock();
        let name = icon_now(&state.config, awake).map(str::to_string);
        let look = &state.config.look;
        let now = (name, look.image.clone(), look.tint);
        if state.icon.as_ref() == Some(&now) {
            return;
        }
        state.icon = Some(now.clone());
        now
    };
    let Some(tray) = app.tray_by_id(TRAY) else {
        return;
    };
    let custom = name.as_deref() == Some("custom");
    let icon = name.as_deref().map(|name| {
        let own = custom.then(|| decode(&image).ok()).flatten();
        own.map(|image| (image, tint)).unwrap_or_else(|| {
            let icon =
                built_in_icon(name).unwrap_or_else(|| tauri::include_image!("icons/menubar.png"));
            (icon, true)
        })
    });
    let _ = match icon {
        Some((icon, false)) => tray.set_icon(Some(icon)),
        icon => tray.set_icon_templated(icon.map(|(icon, _)| icon)),
    };
}

/// Mirrors `KEEP_AWAKE_ITEM` in client/src/lib/core/awake.ts.
const KEEP_AWAKE_ITEM: &str = "app:keepawake";

#[derive(Debug, PartialEq)]
struct KeepAwake {
    label: String,
    minutes: u32,
    screen: bool,
    /// In the icon's menu too.
    menu: bool,
    /// Has an icon of its own: the pictures while on and off, where "" is a cup.
    icon: Option<[String; 2]>,
}

/// PURE SEAM: the settings of the panel's Keep awake widget, if there is a panel with one.
/// The defaults follow its meta in client/src/lib/core/widget.ts.
fn keep_awake(config: &Config) -> Option<KeepAwake> {
    if !config.enabled {
        return None;
    }
    let config = &config
        .widgets
        .iter()
        .find(|w| w.r#type == "keepawake")?
        .config;
    let flag = |key, or| config.get(key).and_then(|v| v.as_bool()).unwrap_or(or);
    Some(KeepAwake {
        label: config
            .get("label")
            .and_then(|v| v.as_str())
            .filter(|label| !label.trim().is_empty())
            .unwrap_or("Keep awake")
            .into(),
        minutes: config
            .get("minutes")
            .and_then(|v| v.as_f64())
            .unwrap_or(0.0) as u32,
        screen: flag("screen", true),
        menu: flag("tray", true),
        icon: flag("trayIcon", false).then(|| {
            ["iconOn", "iconOff"].map(|key| {
                let own = config.get(key).and_then(|v| v.as_str());
                own.unwrap_or_default().to_string()
            })
        }),
    })
}

/// The panel's Keep awake is in the icon's right-click menu as well, or an icon. The panel's page only runs while it
/// is open, so this is done here.
fn show_tray_items(app: &AppHandle) {
    let found = keep_awake(&app.state::<MenuBar>().lock().config);
    let mut items = Vec::new();
    if let Some(widget) = found {
        let on = awake::is_on(app);
        let item = |icon| TrayItem::switch(KEEP_AWAKE_ITEM, &widget.label, on, icon);
        items.extend(widget.menu.then(|| item(None)));
        items.extend(
            widget
                .icon
                .map(|[lit, dark]| item(Some(if on { lit } else { dark }))),
        );
    }
    tray_items::set_menu_bar_items(app, items);
}

pub fn tray_item_clicked(app: &AppHandle, id: &str) {
    let found = keep_awake(&app.state::<MenuBar>().lock().config);
    let Some(widget) = found.filter(|_| id == KEEP_AWAKE_ITEM) else {
        return;
    };
    let on = !awake::is_on(app);
    if let Err(err) = awake::set(app.clone(), on, widget.minutes, widget.screen) {
        log::warn("menubar", "could not change keep awake")
            .field("error", err)
            .emit();
    }
}

fn redraw(app: &AppHandle) {
    let text = {
        let menubar = app.state::<MenuBar>();
        let mut state = menubar.lock();
        let text = if state.config.enabled {
            let State {
                config,
                values,
                widths,
                ..
            } = &mut *state;
            title(&config.items, values, widths, &config.look.separator)
        } else {
            String::new()
        };
        if text == state.title {
            return;
        }
        state.title.clone_from(&text);
        text
    };
    if let Some(tray) = app.tray_by_id(TRAY) {
        let _ = tray.set_title(Some(text));
    }
}

pub fn init(app: &AppHandle) {
    apply(app, load(app));
}

/// Every batch of every source (hardware, Home Assistant, MQTT, …) passes here on its way to the windows.
pub fn observe(app: &AppHandle, batch: &[SensorSample]) {
    let Some(menubar) = app.try_state::<MenuBar>() else {
        return;
    };
    {
        let mut state = menubar.lock();
        if !state.config.enabled || state.config.items.is_empty() {
            return;
        }
        let State { config, values, .. } = &mut *state;
        absorb(&config.items, values, batch);
    }
    redraw(app);
}

/// Sensors a window makes, not the backend: what plays, and those of packages.
fn made_in_a_window(sensor: &str) -> bool {
    sensor.starts_with("np.") || sensor.starts_with("pkg.")
}

fn local_sensors(config: &Config) -> Vec<String> {
    let shown = config.items.iter().filter(|_| config.enabled);
    let ids = shown.map(|item| item.sensor.clone());
    ids.filter(|id| made_in_a_window(id)).collect()
}

/// The ones the text needs from the main overlay. `MENUBAR_SENSORS_EVENT` says when to ask again.
#[tauri::command]
pub fn menubar_local_sensors(menubar: tauri::State<MenuBar>) -> Vec<String> {
    local_sensors(&menubar.lock().config)
}

/// The main overlay's values for them (client: overlay/useMenuBarReadings.ts).
#[tauri::command]
pub fn menubar_readings(
    app: AppHandle,
    window: tauri::Window,
    values: BTreeMap<String, Reading>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("only the main overlay sends readings".into());
    }
    let samples: Vec<SensorSample> = values
        .into_iter()
        .filter(|(id, _)| made_in_a_window(id))
        .map(|(id, value)| match value {
            Reading::Number(value) => SensorSample::scalar(id, 0, value),
            Reading::Text(value) => SensorSample::text(id, 0, value),
        })
        .collect();
    observe(&app, &samples);
    Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
pub enum Reading {
    Number(f64),
    Text(String),
}

/// The icon was pressed. Returns false when the menu bar is switched off, so the caller can fall back
/// to opening the studio.
pub fn toggle_panel(app: &AppHandle, icon: Rect) -> bool {
    let config = load(app);
    let enabled = config.enabled && !config.widgets.is_empty();
    let height = panel_height(&config.widgets);
    let width = config.look.panel_width();
    apply(app, config);
    if !enabled {
        return false;
    }
    let just_hidden = app
        .state::<MenuBar>()
        .lock()
        .hidden_at
        .is_some_and(|at| at.elapsed() < REOPEN_GUARD);
    let existing = app.get_webview_window(PANEL);
    if just_hidden {
        return true;
    }
    if let Some(panel) = &existing
        && panel.is_visible().unwrap_or(false)
    {
        let _ = panel.hide();
        rest_panel(app);
        return true;
    }
    if let Err(err) = show_panel(app, existing, icon, (width, height)) {
        log::warn("menubar", "could not open the panel")
            .field("error", err)
            .emit();
    }
    true
}

fn show_panel(
    app: &AppHandle,
    existing: Option<tauri::WebviewWindow>,
    icon: Rect,
    (width, height): (f64, f64),
) -> tauri::Result<()> {
    let panel = match existing {
        Some(panel) => panel,
        None => build_panel(app)?,
    };
    // Positions are scaled by the display they are on, which does not compare across displays of
    // different scales. Points do, and the cursor is on the icon that was just pressed.
    let cursor = crate::macos::cursor_position().unwrap_or_default();
    let displays: Vec<Display> = app
        .available_monitors()?
        .iter()
        .map(|m| {
            let scale = m.scale_factor();
            let (at, size) = (m.position(), m.size());
            Display {
                scale,
                x: f64::from(at.x) / scale,
                y: f64::from(at.y) / scale,
                width: f64::from(size.width) / scale,
                height: f64::from(size.height) / scale,
            }
        })
        .collect();
    let display = displays
        .iter()
        .find(|display| display.contains(cursor))
        .or(displays.first())
        .copied()
        .unwrap_or(Display {
            scale: 1.0,
            x: 0.0,
            y: 0.0,
            width: f64::MAX,
            height: f64::MAX,
        });
    let at = icon.position.to_physical::<f64>(1.0);
    let size = icon.size.to_physical::<f64>(1.0);
    let points = |value: f64| value / display.scale;
    // Leave room for the menu bar and a margin; the panel scrolls past that.
    let height = height.min(display.height - 80.0);
    panel.set_size(tauri::LogicalSize::new(width, height))?;
    let (x, y) = panel_position(
        (
            points(at.x),
            points(at.y),
            points(size.width),
            points(size.height),
        ),
        width,
        (display.x, display.width),
    );
    panel.set_position(tauri::LogicalPosition::new(x, y + 4.0))?;
    wake_panel(app, &panel);
    panel.show()?;
    panel.set_focus()
}

/// The panel was hidden: its widgets keep their webview but need no readings.
fn rest_panel(app: &AppHandle) {
    let ids = app.state::<Telemetry>().demand.remove(PANEL);
    let menubar = app.state::<MenuBar>();
    let mut state = menubar.lock();
    state.panel_demand = ids.or(state.panel_demand.take());
}

/// The panel is about to show: ask for its readings again, unless it has just reported them itself.
fn wake_panel(app: &AppHandle, panel: &tauri::WebviewWindow) {
    let Some(ids) = app.state::<MenuBar>().lock().panel_demand.take() else {
        return;
    };
    let telemetry = app.state::<Telemetry>();
    if telemetry.demand.reports(PANEL) {
        return;
    }
    let known = telemetry.set_demand(PANEL, ids, || true);
    if !known.is_empty() {
        let _ = panel.emit_to(PANEL, bridge::TELEMETRY_EVENT, &known);
    }
}

fn build_panel(app: &AppHandle) -> tauri::Result<tauri::WebviewWindow> {
    let panel = tauri::WebviewWindowBuilder::new(app, PANEL, WebviewUrl::App("/".into()))
        .title("widgetsack menu bar")
        .inner_size(PANEL_WIDTH, 100.0)
        .decorations(false)
        .transparent(true)
        .effects(
            EffectsBuilder::new()
                .effect(Effect::Popover)
                .state(EffectState::Active)
                .radius(12.0)
                .build(),
        )
        .resizable(false)
        .visible(false)
        .focused(false)
        .accept_first_mouse(true)
        .build()?;
    let app = app.clone();
    let window = panel.clone();
    panel.on_window_event(move |event| {
        if matches!(event, WindowEvent::Focused(false)) && window.is_visible().unwrap_or(false) {
            let _ = window.hide();
            rest_panel(&app);
            app.state::<MenuBar>().lock().hidden_at = Some(Instant::now());
        }
    });
    Ok(panel)
}

/// The panel's widgets, for its webview.
#[tauri::command]
pub fn menubar_config(app: AppHandle) -> Config {
    load(&app)
}

/// PURE SEAM: what Studio may save. Mirrors the limits in client/src/lib/core/menuBar.ts.
fn check(config: &Config) -> Result<(), String> {
    if config.items.len() > 8 {
        return Err("at most 8 readings".into());
    }
    if config.widgets.len() > 12 {
        return Err("at most 12 widgets".into());
    }
    let look = &config.look;
    if look.image.len() > MAX_IMAGE {
        return Err("the icon is too large".into());
    }
    if look.icon == "custom" {
        decode(&look.image)?;
    }
    if look.separator.chars().count() > 5 {
        return Err("at most 5 characters between readings".into());
    }
    if look.size != 0.0 && !(8.0..=16.0).contains(&look.size) {
        return Err("text size from 8 to 16".into());
    }
    Ok(())
}

/// Write `config`, or go back to the defaults without one. A file that cannot be read was edited by
/// hand, so it is kept as `menubar.json.bak` rather than lost.
fn store(dir: &std::path::Path, config: Option<&Config>) -> Result<(), String> {
    if let Some(config) = config {
        check(config)?;
    }
    let path = dir.join("menubar.json");
    if let Ok(text) = std::fs::read_to_string(&path)
        && serde_json::from_str::<Config>(&text).is_err()
    {
        std::fs::rename(&path, dir.join("menubar.json.bak")).map_err(|e| e.to_string())?;
    }
    match config {
        Some(config) => {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
            let text = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
            widgetsack_core::file_io::atomic_write(&path, &text)
        }
        None => match std::fs::remove_file(&path) {
            Err(err) if err.kind() != std::io::ErrorKind::NotFound => Err(err.to_string()),
            _ => Ok(()),
        },
    }
}

/// Settings → Menu bar: save and apply at once. Returns what is now in use.
#[tauri::command(async)]
pub fn menubar_save(
    app: AppHandle,
    window: tauri::Window,
    config: Option<Config>,
) -> Result<Config, String> {
    if window.label() != "studio" {
        return Err("only Studio can change the menu bar".into());
    }
    store(&crate::config_root(&app)?, config.as_ref())?;
    let config = load(&app);
    apply(&app, config.clone());
    Ok(config)
}

/// The panel's "Open studio" button.
#[tauri::command]
pub async fn menubar_open_studio(app: AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || crate::open_or_focus_studio(&handle));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_is_asked_only_for_what_it_makes_and_only_while_shown() {
        let config = serde_json::json!({ "enabled": true, "items": [
            { "sensor": "np.title", "label": "" }, { "sensor": "cpu.total", "label": "CPU" }
        ]});
        let mut config: Config = serde_json::from_value(config).unwrap();
        assert_eq!(local_sensors(&config), ["np.title"]);
        config.enabled = false;
        assert!(local_sensors(&config).is_empty());
        assert_eq!(format_value("np.position", 187.4), "3:07");
        assert_eq!(format_value("np.duration", 3723.0), "1:02:03");
        assert_eq!(format_value("ai.codex.week", 41.6), "42%");
        assert_eq!(format_value("ai.codex.week.left", 90_000.0), "1d 1h");
    }

    #[test]
    fn an_icon_is_shown_whenever_there_is_nothing_else_to_click() {
        let mut config = Config::default();
        assert_eq!(icon_now(&config, false), Some("cat"));
        assert_eq!(icon_now(&config, true), Some("cat-awake"));
        config.look.icon = "gauge".into();
        assert_eq!(icon_now(&config, false), Some("gauge"));
        assert_eq!(icon_now(&config, true), Some("cup"));
        config.look.icon = "none".into();
        assert_eq!(icon_now(&config, false), None);
        assert_eq!(icon_now(&config, true), Some("cup"));
        config.enabled = false;
        assert_eq!(icon_now(&config, false), Some("cat"));
        config.enabled = true;
        config.items.clear();
        assert_eq!(icon_now(&config, false), Some("cat"));
    }

    #[test]
    fn a_look_is_checked_before_it_is_saved() {
        let with = |look: serde_json::Value| {
            check(&serde_json::from_value(serde_json::json!({ "look": look })).unwrap())
        };
        // 1 × 1, transparent.
        let png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
        assert_eq!(with(serde_json::json!({})), Ok(()));
        assert_eq!(
            with(serde_json::json!({ "icon": "custom", "image": png })),
            Ok(())
        );
        for wrong in [
            serde_json::json!({ "icon": "custom" }),
            serde_json::json!({ "icon": "custom", "image": "data:image/png;base64,AAAA" }),
            serde_json::json!({ "image": "x".repeat(MAX_IMAGE + 1) }),
            serde_json::json!({ "separator": "far too long" }),
            serde_json::json!({ "size": 40 }),
        ] {
            assert!(with(wrong).is_err());
        }
    }

    #[test]
    fn the_icons_menu_has_the_panels_keep_awake() {
        assert_eq!(
            keep_awake(&Config::default()),
            Some(KeepAwake {
                label: "Keep awake".into(),
                minutes: 0,
                screen: true,
                menu: true,
                icon: None
            })
        );
        let with = |config: serde_json::Value| -> Config {
            serde_json::from_value(serde_json::json!({
                "widgets": [{ "type": "keepawake", "height": 40, "config": config }]
            }))
            .unwrap()
        };
        let mut set =
            with(serde_json::json!({ "label": "Coffee", "minutes": 30, "screen": false }));
        assert_eq!(
            keep_awake(&set),
            Some(KeepAwake {
                label: "Coffee".into(),
                minutes: 30,
                screen: false,
                menu: true,
                icon: None
            })
        );
        let own = keep_awake(&with(
            serde_json::json!({ "tray": false, "trayIcon": true }),
        ))
        .unwrap();
        assert_eq!(
            (own.menu, own.icon),
            (false, Some(["", ""].map(String::from)))
        );
        set.enabled = false;
        assert_eq!(keep_awake(&set), None);
    }

    #[test]
    fn values_are_compact_and_carry_the_right_unit() {
        for (sensor, value, text) in [
            ("cpu.total", 12.4, "12%"),
            ("mem.used", 63.0, "63%"),
            ("mem.used.bytes", 9.5 * 1024.0 * 1024.0 * 1024.0, "9.5G"),
            ("net.down", 1_300_000.0, "1.2M/s"),
            ("net.up", 0.0, "0B/s"),
            ("gpu.temp", 61.2, "61°"),
            ("disk.system.used", 2048.0, "2K"),
            ("disk.system.used.pct", 57.0, "57%"),
            ("gpu.util", 33.0, "33%"),
            ("ha.sensor.room", 21.45, "21.4"),
            ("ha.sensor.backup", 3.0, "3"),
            ("mqtt.energy.total", 12.5, "12.5"),
            ("net.ping.1.1.1.1.up", 1.0, "1"),
            ("net.conn.established", 12.0, "12"),
            ("swap.used", 40.0, "40%"),
            ("gpu.vram", 40.0, "40%"),
            ("gpu.power", 87.4, "87W"),
            ("proc.cpu.top.pct", 12.3, "12%"),
            ("proc.watch.node.cpu", 12.3, "12%"),
            (
                "proc.watch.node.mem",
                1.4 * 1024.0 * 1024.0 * 1024.0,
                "1.4G",
            ),
            ("proc.disk.top.bytes", 2048.0, "2K/s"),
            ("proc.mem.top.bytes", 1.4 * 1024.0 * 1024.0 * 1024.0, "1.4G"),
            ("cpu.core.3", 9.0, "9%"),
            ("cpu.core.3.freq", 3200.0, "3200MHz"),
            ("mem.cached", 2048.0, "2K"),
            ("host.uptime", 273_600.0, "3d 4h"),
            ("host.uptime", 7_500.0, "2h 5m"),
            ("battery.time", 1_800.0, "30m"),
            ("host.idle", 45.0, "45s"),
        ] {
            assert_eq!(format_value(sensor, value), text, "{sensor}");
        }
    }

    #[test]
    fn title_shows_each_item_and_a_dash_until_it_reports() {
        let items = Config::default().items;
        let mut values = BTreeMap::new();
        absorb(
            &items,
            &mut values,
            &["cpu.total", "unrelated"].map(|id| SensorSample::scalar(id, 1, 7.0)),
        );
        let widths = &mut BTreeMap::new();
        assert_eq!(
            title(&items, &values, widths, "  "),
            "CPU \u{2007}\u{2007}7%  MEM –"
        );
        assert_eq!(values.len(), 1);
    }

    #[test]
    fn the_title_keeps_its_length_as_digits_come_and_go() {
        let items: Vec<Item> = serde_json::from_str(
            r#"[{ "sensor": "cpu.total", "label": "CPU" }, { "sensor": "net.down" }]"#,
        )
        .unwrap();
        let widths = &mut BTreeMap::new();
        let mut length = |cpu: &str, net: &str| {
            let values = [("cpu.total", cpu), ("net.down", net)]
                .map(|(id, text)| (id.to_string(), text.to_string()));
            title(&items, &values.into(), widths, "  ").chars().count()
        };
        let widest = length("100%", "22.5M/s");
        assert_eq!(length("7%", "0B/s"), widest);
        assert_eq!(length("42%", "831B/s"), widest);
    }

    #[test]
    fn a_partial_file_keeps_the_other_defaults() {
        let config: Config =
            serde_json::from_str(r#"{ "items": [{ "sensor": "gpu.util" }] }"#).unwrap();
        assert!(config.enabled);
        assert_eq!(config.items.len(), 1);
        assert_eq!(config.widgets, Config::default().widgets);
    }

    #[test]
    fn saving_round_trips_and_reset_removes_the_file() {
        let dir = std::env::temp_dir().join(format!("widgetsack-menubar-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let path = dir.join("menubar.json");
        let config: Config = serde_json::from_str(
            r#"{ "items": [{ "sensor": "gpu.util" }],
                 "widgets": [{ "type": "gauge", "height": 90, "sensor": "cpu.total" }] }"#,
        )
        .unwrap();
        store(&dir, Some(&config)).unwrap();
        let read = || serde_json::from_str::<Config>(&std::fs::read_to_string(&path).unwrap());
        assert_eq!(read().unwrap(), config);

        // Broken by hand: kept beside the new file.
        std::fs::write(&path, "{ oops").unwrap();
        store(&dir, Some(&config)).unwrap();
        assert_eq!(read().unwrap(), config);
        assert_eq!(
            std::fs::read_to_string(dir.join("menubar.json.bak")).unwrap(),
            "{ oops"
        );

        store(&dir, None).unwrap();
        store(&dir, None).unwrap();
        assert!(!path.exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_list_that_is_too_long_is_refused() {
        let mut config = Config::default();
        assert_eq!(check(&config), Ok(()));
        config.items = vec![config.items[0].clone(); 9];
        assert!(check(&config).is_err());
        config.items.clear();
        config.widgets = vec![config.widgets[0].clone(); 13];
        assert!(check(&config).is_err());
    }

    #[test]
    fn the_panel_is_centred_and_never_leaves_its_display() {
        let at = |x| panel_position((x, 0.0, 40.0, 24.0), 300.0, (0.0, 1000.0));
        assert_eq!(at(500.0), (370.0, 24.0));
        assert_eq!(at(980.0).0, 700.0);
        assert_eq!(at(10.0).0, 0.0);
    }
}
