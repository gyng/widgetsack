//! Items that widgets put in the tray menu (on a Mac, the menu bar icon's right-click menu). Each desktop
//! overlay sends the whole list of its widgets' items (client: lib/tray/). A click goes back to it.
//!
//! Everything here runs on the main thread, where menus live and where Tauri runs these callers.

use std::collections::{BTreeMap, HashSet};
use std::sync::Mutex;

use serde::Deserialize;
use tauri::menu::{CheckMenuItemBuilder, Menu, MenuItemBuilder, MenuItemKind, PredefinedMenuItem};
use tauri::{AppHandle, Emitter, Manager, Wry};

use widgetsack_core::{bridge, log};

/// Items go below "Open studio", between lines of their own.
const POSITION: usize = 1;
const MAX_ITEMS: usize = 20;
const MAX_LABEL: usize = 60;
/// What every widget of a type shares, such as Keep awake, is listed once however many there are.
const SHARED: &str = "app:";
/// Between the parts of a menu id. No window label or widget id contains it.
const SEPARATOR: char = '\u{1f}';

/// Mirrors `TrayItem` in client/src/lib/core/trayItems.ts.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct TrayItem {
    id: String,
    label: String,
    /// A switch shows whether it is on. A plain item has none.
    #[serde(default)]
    checked: Option<bool>,
}

impl TrayItem {
    #[cfg(target_os = "macos")]
    pub fn switch(id: &str, label: &str, on: bool) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            checked: Some(on),
        }
    }
}

#[derive(Default)]
struct State {
    menu: Option<Menu<Wry>>,
    windows: BTreeMap<String, Vec<TrayItem>>,
    shown: Vec<MenuItemKind<Wry>>,
}

#[derive(Default)]
pub struct TrayItems(Mutex<State>);

/// PURE SEAM: only desktop overlays have widgets that act for the user outside their window.
fn may_add(window: &str) -> bool {
    window == "main" || window.starts_with("overlay-")
}

/// PURE SEAM: what the menu lists, in order.
fn listed(windows: &BTreeMap<String, Vec<TrayItem>>) -> Vec<(&str, &TrayItem)> {
    let mut shared = HashSet::new();
    windows
        .iter()
        .flat_map(|(window, items)| items.iter().map(move |item| (window.as_str(), item)))
        .filter(|(_, item)| !item.id.starts_with(SHARED) || shared.insert(item.id.as_str()))
        .take(MAX_ITEMS)
        .collect()
}

/// PURE SEAM: a label as menus want it: one short line, with "&" not read as an access key.
fn menu_text(label: &str) -> String {
    let line = label.split_whitespace().collect::<Vec<_>>().join(" ");
    let short: String = line.chars().take(MAX_LABEL).collect();
    if short.is_empty() {
        "Widget".into()
    } else {
        short.replace('&', "&&")
    }
}

fn menu_id(window: &str, id: &str) -> String {
    format!("widget{SEPARATOR}{window}{SEPARATOR}{id}")
}

/// PURE SEAM: the window and item of a menu id made by `menu_id`.
fn target(menu_id: &str) -> Option<(&str, &str)> {
    menu_id
        .strip_prefix("widget")?
        .strip_prefix(SEPARATOR)?
        .split_once(SEPARATOR)
}

pub fn init(app: &AppHandle, menu: Menu<Wry>) {
    with_state(app, |state| state.menu = Some(menu));
}

fn with_state(app: &AppHandle, change: impl FnOnce(&mut State)) {
    let items = app.state::<TrayItems>();
    let mut state = items.0.lock().unwrap_or_else(|e| e.into_inner());
    change(&mut state);
    if let Err(err) = redraw(app, &mut state) {
        log::warn("tray", "could not show the widgets' items")
            .field("error", err)
            .emit();
    }
}

fn redraw(app: &AppHandle, state: &mut State) -> tauri::Result<()> {
    let Some(menu) = &state.menu else {
        return Ok(());
    };
    for old in state.shown.drain(..) {
        menu.remove(&old)?;
    }
    let items = listed(&state.windows);
    if items.is_empty() {
        return Ok(());
    }
    let line = || PredefinedMenuItem::separator(app).map(MenuItemKind::Predefined);
    let mut new = vec![line()?];
    for (window, item) in items {
        let (id, text) = (menu_id(window, &item.id), menu_text(&item.label));
        new.push(match item.checked {
            Some(on) => MenuItemKind::Check(
                CheckMenuItemBuilder::with_id(id, text)
                    .checked(on)
                    .build(app)?,
            ),
            None => MenuItemKind::MenuItem(MenuItemBuilder::with_id(id, text).build(app)?),
        });
    }
    new.push(line()?);
    for (i, item) in new.into_iter().enumerate() {
        menu.insert(&item, POSITION + i)?;
        state.shown.push(item);
    }
    Ok(())
}

/// Replace what this window's widgets show in the tray menu.
#[tauri::command]
pub fn set_tray_items(
    app: AppHandle,
    window: tauri::Window,
    items: Vec<TrayItem>,
) -> Result<(), String> {
    if !may_add(window.label()) {
        return Err("only widgets on the desktop can add to the tray menu".into());
    }
    with_state(&app, |state| {
        state.windows.insert(window.label().to_string(), items);
    });
    Ok(())
}

/// The same for what the menu bar panel holds, which is there without its window (menubar.rs).
#[cfg(target_os = "macos")]
pub fn set_menu_bar_items(app: &AppHandle, items: Vec<TrayItem>) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        with_state(&handle, |state| {
            state.windows.insert(crate::menubar::PANEL.into(), items);
        });
    });
}

pub fn window_destroyed(app: &AppHandle, window: &str) {
    if may_add(window) {
        with_state(app, |state| {
            state.windows.remove(window);
        });
    }
}

/// A menu item was clicked. False when it is not a widget's.
pub fn clicked(app: &AppHandle, id: &str) -> bool {
    let Some((window, item)) = target(id) else {
        return false;
    };
    // Windows ticks a switch by itself. Draw what the widget last said; it reports any change.
    with_state(app, |_| ());
    #[cfg(target_os = "macos")]
    if window == crate::menubar::PANEL {
        crate::menubar::tray_item_clicked(app, item);
        return true;
    }
    let _ = app.emit_to(window, bridge::TRAY_ITEM_EVENT, item);
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_click_finds_its_way_back_to_the_widget() {
        let id = menu_id("overlay-2", "timer:a/b");
        assert_eq!(target(&id), Some(("overlay-2", "timer:a/b")));
        assert_eq!(target("quit"), None);
        assert_eq!(target("widget"), None);
    }

    #[test]
    fn labels_become_one_short_line() {
        assert_eq!(menu_text("  Tea\n timer "), "Tea timer");
        assert_eq!(menu_text("Salt & pepper"), "Salt && pepper");
        assert_eq!(menu_text(" "), "Widget");
        assert_eq!(menu_text(&"x".repeat(200)).len(), MAX_LABEL);
    }

    #[test]
    fn a_shared_item_is_listed_once_and_others_each_time() {
        let item = |id: &str| TrayItem {
            id: id.into(),
            label: id.into(),
            checked: None,
        };
        let windows = BTreeMap::from([
            ("main".to_string(), vec![item("app:awake"), item("button")]),
            (
                "overlay-1".to_string(),
                vec![item("app:awake"), item("button")],
            ),
        ]);
        let ids: Vec<_> = listed(&windows)
            .into_iter()
            .map(|(window, item)| (window, item.id.as_str()))
            .collect();
        assert_eq!(
            ids,
            [
                ("main", "app:awake"),
                ("main", "button"),
                ("overlay-1", "button")
            ]
        );
    }

    #[test]
    fn only_overlays_may_add_items() {
        assert!(may_add("main") && may_add("overlay-1"));
        assert!(!may_add("studio") && !may_add("menubar"));
    }

    #[test]
    fn an_item_without_a_state_is_a_plain_one() {
        let items: Vec<TrayItem> = serde_json::from_str(
            r#"[{ "id": "a", "label": "Lights" }, { "id": "b", "label": "Awake", "checked": true }]"#,
        )
        .unwrap();
        assert_eq!(items[0].checked, None);
        assert_eq!(items[1].checked, Some(true));
    }
}
