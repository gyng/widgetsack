//! Items that widgets put in the tray menu (on a Mac, the menu bar icon's right-click menu). Each desktop
//! overlay sends the whole list of its widgets' items (client: lib/tray/). A click goes back to it. A
//! switch can have an icon of its own in the tray or menu bar instead, which a click turns on or off.
//!
//! Everything here runs on the main thread, where menus live and where Tauri runs these callers.

use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::image::Image;
use tauri::menu::{CheckMenuItemBuilder, Menu, MenuItemBuilder, MenuItemKind, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::update;
use widgetsack_core::{bridge, log};

/// Items go below "Open studio", between lines of their own.
const POSITION: usize = 1;
const MAX_ITEMS: usize = 20;
const MAX_LABEL: usize = 60;
const MAX_ICONS: usize = 4;
const MAX_SAVED: usize = 1_000_000;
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
    /// It is an icon of its own, not in the menu: a PNG data URL, or "" for a cup.
    #[serde(default)]
    icon: Option<String>,
}

impl TrayItem {
    #[cfg(target_os = "macos")]
    pub fn switch(id: &str, label: &str, on: bool, icon: Option<String>) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            checked: Some(on),
            icon,
        }
    }
}

#[derive(Default)]
struct State {
    menu: Option<Menu<Wry>>,
    windows: BTreeMap<String, Vec<TrayItem>>,
    /// By `hide_key`; kept in prefs.json.
    hidden: BTreeSet<String>,
    shown: Vec<MenuItemKind<Wry>>,
    /// By tray id, with the item each one shows now.
    icons: BTreeMap<String, (TrayIcon<Wry>, TrayItem)>,
}

#[derive(Default)]
pub struct TrayItems(Mutex<State>);

/// PURE SEAM: only desktop overlays have widgets that act for the user outside their window.
pub fn may_add(window: &str) -> bool {
    window == "main" || window.starts_with("overlay-")
}

/// How prefs.json names an item that Settings hides. Its icon and its line in the menu are apart.
fn hide_key(id: &str, icon: bool) -> String {
    format!("{}:{id}", if icon { "icon" } else { "menu" })
}

/// PURE SEAM: what widgets ask to have in the menu, in order, or with `icons` as icons of their own.
fn listed(windows: &BTreeMap<String, Vec<TrayItem>>, icons: bool) -> Vec<(&str, &TrayItem)> {
    let mut shared = HashSet::new();
    windows
        .iter()
        .flat_map(|(window, items)| items.iter().map(move |item| (window.as_str(), item)))
        .filter(|(_, item)| item.icon.is_some() == icons)
        .filter(|(_, item)| !item.id.starts_with(SHARED) || shared.insert(item.id.as_str()))
        .collect()
}

/// PURE SEAM: those of `listed` to draw.
fn visible(state: &State, icons: bool) -> Vec<(&str, &TrayItem)> {
    let mut items = listed(&state.windows, icons);
    items.retain(|(_, item)| !state.hidden.contains(&hide_key(&item.id, icons)));
    items.truncate(if icons { MAX_ICONS } else { MAX_ITEMS });
    items
}

/// One thing widgets have for the tray now, for Settings. Mirrors `ActiveTrayItem` in
/// client/src/lib/core/trayItems.ts.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Active {
    id: String,
    label: String,
    /// An icon of its own, not a line of the menu.
    icon: bool,
    /// Settings does not hide it.
    shown: bool,
}

/// PURE SEAM: what there is now, icons first, with what Settings hides.
fn active(state: &State) -> Vec<Active> {
    [true, false]
        .into_iter()
        .flat_map(|icon| {
            listed(&state.windows, icon)
                .into_iter()
                .map(move |(_, item)| Active {
                    id: item.id.clone(),
                    label: item.label.clone(),
                    icon,
                    shown: !state.hidden.contains(&hide_key(&item.id, icon)),
                })
        })
        .collect()
}

#[tauri::command]
pub fn list_tray_items(items: tauri::State<TrayItems>) -> Vec<Active> {
    active(&items.0.lock().unwrap_or_else(|e| e.into_inner()))
}

/// A widget that is only in the tray, added in Settings. The main overlay runs it (client:
/// TrayWidgets.tsx), so it does all that one on the desktop does. Mirrors `TrayWidget` in
/// client/src/lib/core/trayItems.ts.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct TrayWidget {
    id: String,
    r#type: String,
    #[serde(default)]
    config: serde_json::Map<String, serde_json::Value>,
}

/// PURE SEAM: what Studio may save.
fn check(widgets: &[TrayWidget]) -> Result<(), String> {
    if widgets.len() > MAX_ITEMS {
        return Err(format!("at most {MAX_ITEMS} in the tray"));
    }
    if let Some(other) = widgets
        .iter()
        .find(|w| !["keepawake", "button"].contains(&w.r#type.as_str()))
    {
        return Err(format!("{} can't be in the tray", other.r#type));
    }
    let size = serde_json::to_string(widgets).map_or(usize::MAX, |json| json.len());
    if size > MAX_SAVED {
        return Err("the icons are too large".into());
    }
    Ok(())
}

#[tauri::command(async)]
pub fn set_tray_widgets(
    app: AppHandle,
    window: tauri::WebviewWindow,
    widgets: Vec<TrayWidget>,
) -> Result<(), String> {
    if window.label() != "studio" {
        return Err("set_tray_widgets is only allowed from the studio window".into());
    }
    check(&widgets)?;
    update::with_prefs_lock(|| update::modify_prefs(&app, |prefs| prefs.tray_widgets = widgets))?;
    crate::command::windows::ensure_main(&app);
    app.emit_to("main", bridge::TRAY_WIDGETS_EVENT, ())
        .map_err(|e| e.to_string())
}

/// Studio: show or hide one icon or menu item, whatever its widget asks for. Returns the new list.
#[tauri::command]
pub fn show_tray_item(
    app: AppHandle,
    window: tauri::WebviewWindow,
    id: String,
    icon: bool,
    shown: bool,
) -> Result<Vec<Active>, String> {
    if window.label() != "studio" {
        return Err("show_tray_item is only allowed from the studio window".into());
    }
    let key = hide_key(&id, icon);
    let prefs = update::with_prefs_lock(|| {
        update::modify_prefs(&app, |prefs| {
            if shown {
                prefs.tray_hidden.remove(&key);
            } else {
                prefs.tray_hidden.insert(key);
            }
        })
    })?;
    with_state(&app, |state| state.hidden = prefs.tray_hidden);
    Ok(list_tray_items(app.state()))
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
    let hidden = update::load_prefs(app).tray_hidden;
    with_state(app, |state| {
        state.menu = Some(menu);
        state.hidden = hidden;
    });
}

fn with_state(app: &AppHandle, change: impl FnOnce(&mut State)) {
    let items = app.state::<TrayItems>();
    let mut state = items.0.lock().unwrap_or_else(|e| e.into_inner());
    change(&mut state);
    let _ = app.emit_to("studio", bridge::TRAY_CHANGED_EVENT, active(&state));
    if let Err(err) = redraw(app, &mut state).and_then(|()| redraw_icons(app, &mut state)) {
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
    let items = visible(state, false);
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

/// PURE SEAM: what pointing at an icon says.
fn icon_tooltip(item: &TrayItem) -> String {
    let name: String = item.label.trim().chars().take(MAX_LABEL).collect();
    let on = item.checked == Some(true);
    format!("{name}: {}", if on { "on" } else { "off" })
}

/// A cup, filled while on. The menu bar tints a one-colour picture; the Windows tray does not, so there
/// it is white with a dark edge, for light and dark taskbars.
fn icon_image(on: bool) -> Image<'static> {
    #[cfg(target_os = "macos")]
    return if on {
        tauri::include_image!("icons/tray/cup-on-mac.png")
    } else {
        tauri::include_image!("icons/tray/cup-off-mac.png")
    };
    #[cfg(not(target_os = "macos"))]
    if on {
        tauri::include_image!("icons/tray/cup-on.png")
    } else {
        tauri::include_image!("icons/tray/cup-off.png")
    }
}

/// The picture for an item, and whether the menu bar gives it its colour.
fn picture(item: &TrayItem) -> (Image<'static>, bool) {
    let own = item.icon.as_deref().filter(|url| !url.is_empty());
    match own.map(crate::icon_image::decode) {
        Some(Ok(image)) => {
            #[cfg(target_os = "macos")]
            let tint = crate::icon_image::is_glyph(image.rgba());
            #[cfg(not(target_os = "macos"))]
            let tint = false;
            (image, tint)
        }
        Some(Err(err)) => {
            log::warn("tray", "could not read a widget's icon")
                .field("error", err)
                .emit();
            (icon_image(item.checked == Some(true)), true)
        }
        None => (icon_image(item.checked == Some(true)), true),
    }
}

fn redraw_icons(app: &AppHandle, state: &mut State) -> tauri::Result<()> {
    let wanted: BTreeMap<String, TrayItem> = visible(state, true)
        .into_iter()
        .map(|(window, item)| (menu_id(window, &item.id), item.clone()))
        .collect();
    state.icons.retain(|id, _| {
        let keep = wanted.contains_key(id);
        if !keep {
            app.remove_tray_by_id(id.as_str());
        }
        keep
    });
    for (id, item) in wanted {
        if state
            .icons
            .get(&id)
            .is_some_and(|(_, shown)| *shown == item)
        {
            continue;
        }
        let (image, tint) = picture(&item);
        // Only a Mac tints.
        let tint = tint && cfg!(target_os = "macos");
        let tooltip = icon_tooltip(&item);
        if let Some((icon, shown)) = state.icons.get_mut(&id) {
            if tint {
                icon.set_icon_templated(Some(image))?;
            } else {
                icon.set_icon(Some(image))?;
            }
            icon.set_tooltip(Some(tooltip))?;
            *shown = item;
            continue;
        }
        let builder = TrayIconBuilder::with_id(id.clone());
        let builder = if tint {
            builder.icon_templated(image)
        } else {
            builder.icon(image)
        };
        let icon = builder
            .tooltip(tooltip)
            .on_tray_icon_event(|tray, event| {
                if let TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } = event
                {
                    clicked(tray.app_handle(), tray.id().as_ref());
                }
            })
            .build(app)?;
        log::info("tray", "icon added")
            .field("item", &item.id)
            .emit();
        state.icons.insert(id, (icon, item));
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
            icon: None,
        };
        let windows = BTreeMap::from([
            ("main".to_string(), vec![item("app:awake"), item("button")]),
            (
                "overlay-1".to_string(),
                vec![item("app:awake"), item("button")],
            ),
        ]);
        let ids: Vec<_> = listed(&windows, false)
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
    fn an_icon_of_its_own_is_not_in_the_menu_and_there_is_one_for_all_widgets() {
        let item = |icon| TrayItem {
            id: "app:awake".into(),
            label: " Coffee ".into(),
            checked: Some(icon),
            icon: icon.then(String::new),
        };
        let windows = BTreeMap::from([
            ("main".to_string(), vec![item(false)]),
            ("overlay-1".to_string(), vec![item(true)]),
            ("overlay-2".to_string(), vec![item(true)]),
        ]);
        assert_eq!(listed(&windows, false), [("main", &item(false))]);
        assert_eq!(listed(&windows, true), [("overlay-1", &item(true))]);
        assert_eq!(icon_tooltip(&item(true)), "Coffee: on");
        assert_eq!(icon_tooltip(&item(false)), "Coffee: off");
    }

    #[test]
    fn a_hidden_one_is_not_drawn_but_stays_listed_for_settings() {
        let item = |id: &str, icon: Option<&str>| TrayItem {
            id: id.into(),
            label: id.into(),
            checked: Some(true),
            icon: icon.map(Into::into),
        };
        let mut state = State {
            windows: BTreeMap::from([(
                "main".to_string(),
                vec![
                    item("awake", None),
                    item("awake", Some("")),
                    item("tea", None),
                ],
            )]),
            ..State::default()
        };
        let drawn = |state: &State| {
            [true, false].map(|icons| {
                let ids = visible(state, icons).into_iter().map(|(_, i)| i.id.clone());
                ids.collect::<Vec<_>>()
            })
        };
        assert_eq!(drawn(&state), [vec!["awake"], vec!["awake", "tea"]]);
        state.hidden.insert(hide_key("awake", true));
        assert_eq!(drawn(&state), [vec![], vec!["awake", "tea"]]);
        let told = active(&state).into_iter().map(|a| (a.id, a.icon, a.shown));
        assert_eq!(
            told.collect::<Vec<_>>(),
            [
                ("awake".into(), true, false),
                ("awake".into(), false, true),
                ("tea".into(), false, true)
            ]
        );
    }

    #[test]
    fn only_widgets_that_fit_the_tray_are_saved() {
        let widget = |kind: &str, icon: String| -> TrayWidget {
            serde_json::from_value(
                serde_json::json!({ "id": "1", "type": kind, "config": { "iconOn": icon } }),
            )
            .unwrap()
        };
        let awake = widget("keepawake", String::new());
        assert!(check(&[awake.clone(), widget("button", String::new())]).is_ok());
        assert!(check(&[widget("command", String::new())]).is_err());
        assert!(check(&[widget("keepawake", "x".repeat(MAX_SAVED))]).is_err());
        assert!(check(&vec![awake; MAX_ITEMS + 1]).is_err());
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
