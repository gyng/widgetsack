//! The Rust side of the bridge contract: every Tauri EVENT name the backend emits, as one
//! `pub const`, so emit sites can't silently drift from the frontend listeners.
//! MUST mirror `client/src/lib/bridge/contract.ts` (`EVENTS`) — when a wire string changes,
//! update both files in the same change (AGENTS.md §5/§8).
//!
//! Command names are deliberately NOT centralized here: a `#[tauri::command]`'s wire name is
//! its fn name (the macro owns it); the TS side mirrors those in `COMMANDS`.

/// 1 Hz sensor batches (sensors.rs; ha/mqtt/stocks push onto the same event).
pub const TELEMETRY_EVENT: &str = "telemetry";

/// Streamed LLM tokens (llm.rs → lib/llm/source.ts).
pub const LLM_DELTA_EVENT: &str = "llm_delta";
pub const LLM_CONFIG_CHANGED_EVENT: &str = "llm_config_changed";

/// One `LogRecord` to the webview (log.rs → lib/logs.ts).
pub const LOG_EVENT: &str = "log";

/// Media session deltas: `state.rs::updater`'s event kinds, emitted by `event.rs::emit_to_bridge`
/// and consumed by components/NowPlaying/source.ts. (`session_create` is emitted but the client
/// currently only listens to update/delete.)
pub const SESSION_CREATE_EVENT: &str = "session_create";
pub const SESSION_UPDATE_EVENT: &str = "session_update";
pub const SESSION_DELETE_EVENT: &str = "session_delete";

/// Config-file watchers (command.rs): the frontend live-reloads on these.
pub const LAYOUT_CHANGED_EVENT: &str = "layout_changed";
pub const THEMES_CHANGED_EVENT: &str = "themes_changed";
pub const CONTROLS_CHANGED_EVENT: &str = "controls_changed";

/// Tray / global-hotkey broadcasts (main.rs). `toggle_edit` carries the NEW overlay edit state
/// (`bool`, owned by command/windows.rs `OverlayEditState`); both the hotkey and the client's Ctrl+E
/// (`toggle_overlay_edit`) emit it from the backend. (There is no `open_studio` event any more: main.rs `open_or_focus_studio` builds
/// the studio window itself rather than relying on main's JS listener.)
pub const TOGGLE_EDIT_EVENT: &str = "toggle_edit";
pub const ARRANGE_ZONES_EVENT: &str = "arrange_zones";
/// Tray Quit (command/windows.rs `quit_after_flush`): every window flushes pending writes, then
/// acknowledges with `quit_flushed` before the app exits.
pub const APP_QUITTING_EVENT: &str = "app_quitting";
/// Re-fit every overlay to the CURRENT display layout (tray "Re-fit overlays" + the manual trigger).
/// Each overlay/studio listens and re-runs its fit/reconcile — used when monitors are
/// added/removed/moved/resized at runtime, which fires no per-window scale-change event.
pub const REFIT_OVERLAYS_EVENT: &str = "refit_overlays";
/// A window was set passive again (`set_window_interactive(false)`, Diagnostics). Making it
/// interactive dropped its per-widget rects, so the window (payload = its label) re-sends them.
pub const RESYNC_INTERACTIVE_RECTS_EVENT: &str = "resync_interactive_rects";

/// The desktop picture behind some subscribed window changed (desktop_picture.rs). No payload: each
/// window asks for its own again.
pub const DESKTOP_PICTURE_CHANGED_EVENT: &str = "desktop_picture_changed";

/// Keep awake was turned on or off, or ran out (awake.rs). Payload: its status.
pub const AWAKE_CHANGED_EVENT: &str = "awake_changed";
/// A widget's own item in the tray menu was clicked (tray_items.rs). Sent to the window that added it;
/// payload = the item's id.
pub const TRAY_ITEM_EVENT: &str = "tray_item";
/// What the tray holds changed (tray_items.rs). Payload: the whole list, as `list_tray_items` returns it.
pub const TRAY_CHANGED_EVENT: &str = "tray_changed";
/// The menu bar's readings changed (menubar.rs). No payload: the main overlay asks which it must send.
pub const MENUBAR_SENSORS_EVENT: &str = "menubar_sensors";
/// Settings changed what it adds to the tray itself (tray_items.rs). No payload: the main overlay asks again.
pub const TRAY_WIDGETS_EVENT: &str = "tray_widgets";

/// A full-screen app came in front of an overlay, or left (fullscreen.rs). Payload: the labels of the
/// overlays that are covered now, as `covered_overlays` returns them.
pub const COVERED_CHANGED_EVENT: &str = "covered_changed";

/// Other saved layouts show now (layout_switch.rs). Payload: monitor key → saved layout.
pub const LAYOUT_SWITCHED_EVENT: &str = "layout_switched";

/// Foreign-window drag watcher (windowmgr.rs → DragSnapLayer.tsx).
pub const WIN_DRAG_START_EVENT: &str = "win_drag_start";
pub const WIN_DRAG_END_EVENT: &str = "win_drag_end";

/// Studio is to show a plugin's page (command/windows.rs `open_plugin_setup`), which it then takes.
pub const PLUGIN_SETUP_EVENT: &str = "plugin_setup";

pub const MCP_STUDIO_REQUEST: &str = "mcp_studio_request";
