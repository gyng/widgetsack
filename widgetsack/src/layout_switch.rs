//! Shows a saved layout in place of a monitor's own while something is true: a time of day, an app that
//! is open, a full-screen app, or because the user asked with a shortcut or in the tray.
//!
//! Nothing is written over. widgets.json stays the user's own layout, which Studio and edit mode always
//! open; overlays ask here which saved layout to show instead (client: lib/bridge/layoutSwitch.ts).

use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Condvar, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::menu::{CheckMenuItem, CheckMenuItemBuilder, Submenu, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager, Wry};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::{command, fullscreen, hotkey, update, windowmgr};
use widgetsack_core::{bridge, log};

const MAX_RULES: usize = 30;
/// How often times and apps are looked at.
const TICK: Duration = Duration::from_secs(2);
const MENU_PREFIX: &str = "layout-switch:";

/// Mirrors `LayoutRule` in client/src/lib/core/layoutRules.ts.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct LayoutRule {
    pub id: String,
    /// A saved layout's name.
    pub layout: String,
    /// The monitor's key in widgets.json.
    pub monitor: String,
    pub when: When,
    /// Switches it on or off by hand.
    #[serde(default)]
    pub hotkey: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum When {
    /// Only by hand.
    Asked,
    /// Minutes after midnight, on days counted from Sunday. No day is every day. `to` before `from` is past
    /// midnight, and still belongs to the day it began.
    Time {
        from: u16,
        to: u16,
        #[serde(default)]
        days: BTreeSet<u8>,
    },
    /// An app has a window open.
    App { exe: String },
    /// Some app fills a monitor.
    Fullscreen,
}

/// What the rules are judged by.
#[derive(Default)]
struct Now {
    day: u8,
    minute: u16,
    /// Lowercase file names.
    apps: BTreeSet<String>,
    fullscreen: bool,
}

/// PURE SEAM: whether a rule applies by itself.
fn applies(when: &When, now: &Now) -> bool {
    match when {
        When::Asked => false,
        When::App { exe } => {
            let exe = windowmgr::exe_basename(exe.trim());
            !exe.is_empty() && now.apps.contains(&exe)
        }
        When::Fullscreen => now.fullscreen,
        When::Time { from, to, days } => {
            let on = |day: u8| days.is_empty() || days.contains(&day);
            let today = on(now.day);
            if from < to {
                today && (*from..*to).contains(&now.minute)
            } else {
                // Past midnight, or a whole day when both are the same.
                (today && now.minute >= *from) || (on((now.day + 6) % 7) && now.minute < *to)
            }
        }
    }
}

/// The rules, and what is on.
#[derive(Default)]
struct State {
    rules: Vec<LayoutRule>,
    /// The rules that apply by themselves.
    automatic: BTreeSet<String>,
    /// What the user switched by hand, until the rule itself changes its mind.
    asked: BTreeMap<String, bool>,
    /// Monitor key → saved layout.
    shown: BTreeMap<String, String>,
    hotkeys: Vec<Shortcut>,
}

impl State {
    /// PURE SEAM: take in what applies by itself now. A change ends what was asked for by hand.
    fn judge(&mut self, now: &Now) {
        let automatic: BTreeSet<String> = self
            .rules
            .iter()
            .filter(|rule| applies(&rule.when, now))
            .map(|rule| rule.id.clone())
            .collect();
        for id in automatic.symmetric_difference(&self.automatic) {
            self.asked.remove(id);
        }
        self.automatic = automatic;
    }

    /// PURE SEAM: the rule each monitor follows. One asked for by hand comes first, then the first in the
    /// list that applies.
    fn winners(&self) -> BTreeMap<&str, &LayoutRule> {
        let mut out = BTreeMap::new();
        let by_hand = |rule: &&LayoutRule| self.asked.get(&rule.id) == Some(&true);
        let by_itself = |rule: &&LayoutRule| {
            self.automatic.contains(&rule.id) && !self.asked.contains_key(&rule.id)
        };
        let ordered = self
            .rules
            .iter()
            .filter(by_hand)
            .chain(self.rules.iter().filter(by_itself));
        for rule in ordered {
            out.entry(rule.monitor.as_str()).or_insert(rule);
        }
        out
    }

    /// PURE SEAM: switch a rule by hand. Off shows what the monitor would show without it.
    fn toggle(&mut self, id: &str) {
        let Some(rule) = self.rules.iter().find(|rule| rule.id == id).cloned() else {
            return;
        };
        let on = self
            .winners()
            .get(rule.monitor.as_str())
            .is_some_and(|winner| winner.id == id);
        if !on {
            // One at a time on a monitor.
            for other in self.rules.iter().filter(|r| r.monitor == rule.monitor) {
                if self.asked.get(&other.id) == Some(&true) {
                    self.asked.remove(&other.id);
                }
            }
        }
        if on && !self.automatic.contains(id) {
            self.asked.remove(id);
        } else {
            self.asked.insert(rule.id, !on);
        }
    }

    /// PURE SEAM: `shown` as it should be. True if that is a change.
    fn update(&mut self) -> bool {
        let next: BTreeMap<String, String> = self
            .winners()
            .into_iter()
            .map(|(monitor, rule)| (monitor.to_string(), rule.layout.clone()))
            .collect();
        let changed = next != self.shown;
        self.shown = next;
        changed
    }

    /// Whether the clock or the open apps matter.
    fn waits(&self) -> bool {
        self.rules.iter().any(|rule| rule.when != When::Asked)
    }
}

#[derive(Default)]
pub struct LayoutSwitch {
    state: Mutex<State>,
    /// The rules changed.
    changed: Condvar,
    menu: Mutex<Option<TrayMenu>>,
    /// One change of the rules at a time: shortcuts are registered without holding `state`.
    saving: Mutex<()>,
}

/// Below "Open studio".
const POSITION: usize = 1;

/// Rule id → its menu item.
type Items = Vec<(String, CheckMenuItem<Wry>)>;

struct TrayMenu {
    menu: tauri::menu::Menu<Wry>,
    shown: Option<(Submenu<Wry>, Items)>,
}

impl LayoutSwitch {
    fn lock(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The saved layouts that overlays show now, by monitor.
    pub fn shown(&self) -> BTreeMap<String, String> {
        self.lock().shown.clone()
    }
}

/// PURE SEAM: what Studio may save.
fn check(rules: &[LayoutRule]) -> Result<(), String> {
    if rules.len() > MAX_RULES {
        return Err(format!("at most {MAX_RULES} switches"));
    }
    let mut ids = BTreeSet::new();
    for rule in rules {
        if rule.id.is_empty() || !ids.insert(&rule.id) {
            return Err("two switches have the same id".into());
        }
        if !widgetsack_core::file_io::valid_name(&rule.layout) {
            return Err("invalid layout name".into());
        }
        if let When::Time { from, to, days } = &rule.when
            && (*from >= 1440 || *to >= 1440 || days.iter().any(|day| *day > 6))
        {
            return Err("invalid time".into());
        }
        if let Some(keys) = &rule.hotkey {
            hotkey::parse_edit_hotkey(keys)?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn shown_layouts(switch: tauri::State<'_, LayoutSwitch>) -> BTreeMap<String, String> {
    switch.shown()
}

#[tauri::command]
pub fn layout_rules(switch: tauri::State<'_, LayoutSwitch>) -> Vec<LayoutRule> {
    switch.lock().rules.clone()
}

/// Studio: replace the rules. Returns the shortcuts that another app already has.
#[tauri::command(async)]
pub fn set_layout_rules(
    app: AppHandle,
    window: tauri::WebviewWindow,
    rules: Vec<LayoutRule>,
) -> Result<Vec<String>, String> {
    if window.label() != "studio" {
        return Err("set_layout_rules is only allowed from the studio window".into());
    }
    check(&rules)?;
    let switch = app.state::<LayoutSwitch>();
    let _saving = switch.saving.lock().unwrap_or_else(|e| e.into_inner());
    update::with_prefs_lock(|| {
        update::modify_prefs(&app, |prefs| prefs.layout_rules.clone_from(&rules))
    })?;
    Ok(adopt(&app, rules))
}

/// Use `rules` from now on. Returns the shortcuts that could not be registered.
fn adopt(app: &AppHandle, rules: Vec<LayoutRule>) -> Vec<String> {
    let switch = app.state::<LayoutSwitch>();
    let old = {
        let mut state = switch.lock();
        let ids: BTreeSet<&str> = rules.iter().map(|rule| rule.id.as_str()).collect();
        state.asked.retain(|id, _| ids.contains(id.as_str()));
        state.rules.clone_from(&rules);
        std::mem::take(&mut state.hotkeys)
    };
    for shortcut in old {
        let _ = app.global_shortcut().unregister(shortcut);
    }
    let mut taken = Vec::new();
    for rule in &rules {
        let Some(keys) = &rule.hotkey else { continue };
        let Ok(Some(shortcut)) = hotkey::parse_edit_hotkey(keys) else {
            continue;
        };
        let id = rule.id.clone();
        let registered = app
            .global_shortcut()
            .on_shortcut(shortcut, move |app, _, event| {
                if event.state() == ShortcutState::Pressed {
                    toggle(app, &id);
                }
            });
        match registered {
            Ok(()) => switch.lock().hotkeys.push(shortcut),
            Err(error) => {
                log::warn("layouts", "failed to register a layout's shortcut")
                    .field("hotkey", keys)
                    .field("error", error)
                    .emit();
                taken.push(keys.clone());
            }
        }
    }
    look(app);
    redraw(app);
    switch.changed.notify_all();
    taken
}

/// Look at the clock and the open apps, and show what follows from them.
fn look(app: &AppHandle) {
    let switch = app.state::<LayoutSwitch>();
    let wants_apps = switch
        .lock()
        .rules
        .iter()
        .any(|rule| matches!(rule.when, When::App { .. }));
    let (day, minute) = local_time();
    let now = Now {
        day,
        minute,
        // Not under the lock: it asks about every window.
        apps: if wants_apps {
            windowmgr::open_apps()
        } else {
            BTreeSet::new()
        },
        fullscreen: fullscreen::any(app),
    };
    let changed = {
        let mut state = switch.lock();
        state.judge(&now);
        state.update()
    };
    if changed {
        publish(app);
    }
}

fn toggle(app: &AppHandle, id: &str) {
    let changed = {
        let switch = app.state::<LayoutSwitch>();
        let mut state = switch.lock();
        state.toggle(id);
        state.update()
    };
    if changed {
        publish(app);
    } else {
        // Windows ticks an item by itself.
        redraw(app);
    }
}

fn publish(app: &AppHandle) {
    let shown = app.state::<LayoutSwitch>().shown();
    log::info("layouts", "layouts switched")
        .field("shown", format!("{shown:?}"))
        .emit();
    let _ = app.emit(bridge::LAYOUT_SWITCHED_EVENT, shown);
    // With an empty primary monitor there may be no window left to open the others.
    command::windows::ensure_main_for(app, "layout switch");
    redraw(app);
}

/// A saved layout's file was written or deleted: show it as it is now.
pub fn file_changed(app: &AppHandle, name: &str) {
    if let Some(switch) = app.try_state::<LayoutSwitch>()
        && switch.shown().values().any(|shown| shown == name)
    {
        publish(app);
    }
}

pub fn init(app: &AppHandle, menu: tauri::menu::Menu<Wry>) {
    let switch = app.state::<LayoutSwitch>();
    *switch.menu.lock().unwrap_or_else(|e| e.into_inner()) = Some(TrayMenu { menu, shown: None });
    adopt(app, update::load_prefs(app).layout_rules);
    let handle = app.clone();
    let started = std::thread::Builder::new()
        .name("layout-switch".into())
        .spawn(move || {
            let switch = handle.state::<LayoutSwitch>();
            loop {
                let mut state = switch.lock();
                while !state.waits() {
                    state = switch
                        .changed
                        .wait(state)
                        .unwrap_or_else(|e| e.into_inner());
                }
                drop(state);
                look(&handle);
                std::thread::sleep(TICK);
            }
        });
    if let Err(error) = started {
        log::warn("layouts", "layouts will not switch by themselves")
            .field("error", error)
            .emit();
    }
}

/// A menu item was clicked. False when it is not one of these.
pub fn clicked(app: &AppHandle, id: &str) -> bool {
    let Some(rule) = id.strip_prefix(MENU_PREFIX) else {
        return false;
    };
    toggle(app, rule);
    true
}

/// The layouts to switch to by hand, for the Stream Deck plugin.
#[derive(Debug, PartialEq, Serialize)]
pub struct Listed {
    id: String,
    name: String,
    on: bool,
}

impl State {
    /// PURE SEAM: the rules, and whether a monitor follows each.
    fn listed(&self) -> Vec<Listed> {
        let on: BTreeSet<&str> = self.winners().values().map(|r| r.id.as_str()).collect();
        self.rules
            .iter()
            .map(|rule| Listed {
                id: rule.id.clone(),
                name: rule.layout.clone(),
                on: on.contains(rule.id.as_str()),
            })
            .collect()
    }
}

pub fn listed(app: &AppHandle) -> Vec<Listed> {
    app.state::<LayoutSwitch>().lock().listed()
}

/// Switch a rule on or off by hand. False when there is none with this id.
pub fn switch_by_hand(app: &AppHandle, id: &str) -> bool {
    let known = listed(app).iter().any(|rule| rule.id == id);
    if known {
        toggle(app, id);
    }
    known
}

/// The tray's "Layouts" submenu, on the main thread, where menus live.
fn redraw(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Err(error) = redraw_now(&handle) {
            log::warn("layouts", "could not show the layouts in the tray")
                .field("error", error)
                .emit();
        }
    });
}

fn redraw_now(app: &AppHandle) -> tauri::Result<()> {
    let switch = app.state::<LayoutSwitch>();
    let (rules, on) = {
        let state = switch.lock();
        let on: BTreeSet<String> = state.winners().values().map(|r| r.id.clone()).collect();
        (state.rules.clone(), on)
    };
    let wanted: Vec<(String, String)> = rules
        .iter()
        .map(|rule| (rule.id.clone(), rule.layout.replace('&', "&&")))
        .collect();
    let mut guard = switch.menu.lock().unwrap_or_else(|e| e.into_inner());
    let Some(tray) = guard.as_mut() else {
        return Ok(());
    };
    // The same items only need their ticks: rebuilding would close an open menu.
    if let Some((_, items)) = &tray.shown
        && items.len() == wanted.len()
        && items
            .iter()
            .zip(&wanted)
            .all(|((id, item), (want, name))| id == want && item.text().ok().as_ref() == Some(name))
    {
        for (id, item) in items {
            item.set_checked(on.contains(id))?;
        }
        return Ok(());
    }
    if let Some((old, _)) = tray.shown.take() {
        tray.menu.remove(&old)?;
    }
    if wanted.is_empty() {
        return Ok(());
    }
    let mut items = Vec::new();
    let mut submenu = SubmenuBuilder::new(app, "Layouts");
    for (id, name) in wanted {
        let item = CheckMenuItemBuilder::with_id(format!("{MENU_PREFIX}{id}"), name)
            .checked(on.contains(&id))
            .build(app)?;
        submenu = submenu.item(&item);
        items.push((id, item));
    }
    let submenu = submenu.build()?;
    tray.menu.insert(&submenu, POSITION)?;
    tray.shown = Some((submenu, items));
    Ok(())
}

/// The day of the week, counted from Sunday, and the minutes since midnight.
#[cfg(windows)]
fn local_time() -> (u8, u16) {
    // SAFETY: returns a plain struct.
    let now = unsafe { windows::Win32::System::SystemInformation::GetLocalTime() };
    (now.wDayOfWeek as u8, now.wHour * 60 + now.wMinute)
}

#[cfg(not(windows))]
fn local_time() -> (u8, u16) {
    // SAFETY: both structs outlive the calls, and zeroes are a valid `tm`.
    let now = unsafe {
        let seconds = libc::time(std::ptr::null_mut());
        let mut tm: libc::tm = std::mem::zeroed();
        libc::localtime_r(&seconds, &mut tm);
        tm
    };
    (now.tm_wday as u8, (now.tm_hour * 60 + now.tm_min) as u16)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rule(id: &str, monitor: &str, when: When) -> LayoutRule {
        LayoutRule {
            id: id.into(),
            layout: format!("{id} layout"),
            monitor: monitor.into(),
            when,
            hotkey: None,
        }
    }

    fn app(exe: &str) -> When {
        When::App { exe: exe.into() }
    }

    fn time(from: u16, to: u16, days: &[u8]) -> When {
        When::Time {
            from,
            to,
            days: days.iter().copied().collect(),
        }
    }

    fn at(day: u8, minute: u16) -> Now {
        Now {
            day,
            minute,
            ..Now::default()
        }
    }

    fn open(apps: &[&str]) -> Now {
        Now {
            apps: apps.iter().map(|a| a.to_string()).collect(),
            ..Now::default()
        }
    }

    #[test]
    fn a_time_can_pass_midnight_and_belongs_to_the_day_it_began() {
        let work = time(540, 1020, &[1, 2]);
        assert!(applies(&work, &at(1, 540)));
        assert!(!applies(&work, &at(1, 1020)));
        assert!(!applies(&work, &at(3, 600)));
        let night = time(1320, 420, &[5]); // Friday
        assert!(applies(&night, &at(5, 1400)));
        assert!(applies(&night, &at(6, 60)));
        assert!(!applies(&night, &at(5, 60)));
        assert!(
            applies(&time(1320, 420, &[6]), &at(0, 60)),
            "Saturday into Sunday"
        );
        assert!(applies(&time(0, 0, &[]), &at(4, 700)), "a whole day");
        assert!(!applies(&time(0, 0, &[1]), &at(4, 700)));
    }

    #[test]
    fn an_app_is_known_by_its_file_name() {
        let now = open(&["game.exe"]);
        assert!(applies(&app(r"C:\Games\Game.exe "), &now));
        assert!(!applies(&app("other.exe"), &now));
        assert!(
            !applies(&app(""), &open(&[""])),
            "an app Windows won't name"
        );
    }

    #[test]
    fn the_first_that_applies_wins_on_each_monitor() {
        let mut state = State {
            rules: vec![
                rule("a", "default", app("a.exe")),
                rule("b", "default", app("b.exe")),
                rule("c", "side", app("b.exe")),
            ],
            ..State::default()
        };
        state.judge(&open(&["b.exe"]));
        assert!(state.update());
        assert_eq!(state.shown["default"], "b layout");
        assert_eq!(state.shown["side"], "c layout");
        state.judge(&open(&["a.exe", "b.exe"]));
        assert!(state.update());
        assert_eq!(state.shown["default"], "a layout");
        assert!(!state.update(), "nothing new");
        state.judge(&open(&[]));
        assert!(state.update() && state.shown.is_empty());
    }

    #[test]
    fn by_hand_beats_the_rest_until_the_rule_itself_changes() {
        let mut state = State {
            rules: vec![
                rule("game", "default", app("a.exe")),
                rule("calm", "default", When::Asked),
            ],
            ..State::default()
        };
        state.judge(&open(&["a.exe"]));
        state.toggle("calm");
        state.update();
        assert_eq!(state.shown["default"], "calm layout");
        state.toggle("calm");
        state.update();
        assert_eq!(state.shown["default"], "game layout");
        // Off by hand stays off while the app is open, and is forgotten when it closes.
        state.toggle("game");
        state.judge(&open(&["a.exe"]));
        state.update();
        assert!(state.shown.is_empty());
        state.judge(&open(&[]));
        state.judge(&open(&["a.exe"]));
        state.update();
        assert_eq!(state.shown["default"], "game layout");
        state.toggle("gone");
        assert!(!state.update());
    }

    #[test]
    fn only_one_is_on_by_hand_on_a_monitor() {
        let mut state = State {
            rules: vec![
                rule("a", "default", When::Asked),
                rule("b", "default", When::Asked),
            ],
            ..State::default()
        };
        state.toggle("a");
        state.toggle("b");
        state.update();
        assert_eq!(state.shown["default"], "b layout");
        let listed = state.listed();
        let listed: Vec<_> = listed.iter().map(|l| (l.name.as_str(), l.on)).collect();
        assert_eq!(listed, [("a layout", false), ("b layout", true)]);
        state.toggle("b");
        assert!(state.update() && state.shown.is_empty());
        assert!(!state.waits());
    }

    #[test]
    fn studio_may_save_only_rules_that_make_sense() {
        assert!(check(&[rule("a", "default", When::Asked)]).is_ok());
        assert!(check(&[rule("a", "m", When::Asked), rule("a", "m", When::Asked)]).is_err());
        assert!(check(&[rule("a", "m", time(1440, 0, &[]))]).is_err());
        assert!(check(&[rule("a", "m", time(0, 1, &[7]))]).is_err());
        let mut bad = rule("a", "m", When::Asked);
        bad.layout = "../x".into();
        assert!(check(&[bad.clone()]).is_err());
        bad.layout = "x".into();
        bad.hotkey = Some("E".into());
        assert!(check(&[bad]).is_err());
    }

    #[test]
    fn rules_cross_the_bridge_as_the_client_writes_them() {
        let json = r#"{"id":"a","layout":"Night","monitor":"default","when":{"kind":"time","from":1320,"to":420,"days":[5]}}"#;
        let rule: LayoutRule = serde_json::from_str(json).unwrap();
        assert_eq!(rule.when, time(1320, 420, &[5]));
        let app: When = serde_json::from_str(r#"{"kind":"app","exe":"a.exe"}"#).unwrap();
        assert_eq!(
            app,
            When::App {
                exe: "a.exe".into()
            }
        );
        let asked: When = serde_json::from_str(r#"{"kind":"asked"}"#).unwrap();
        assert_eq!(asked, When::Asked);
        assert!(serde_json::from_str::<When>(r#"{"kind":"fullscreen"}"#).is_ok());
    }
}
