//! What the Stream Deck plugin (streamdeck/) talks to: a small HTTP server on this computer only. Off until
//! the user turns it on. Its address and a key that is new each time are in `<config>/streamdeck.json`,
//! which only this user's programs can read. It can't reach Home Assistant, files or layouts' contents:
//! those need agent control (control.rs), which has a key of its own.

use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{Value, json};
use tauri::async_runtime::{JoinHandle, Mutex};
use tauri::{AppHandle, Manager, WebviewWindow};
use tokio::net::{TcpListener, TcpStream};
use widgetsack_core::log;

use crate::listener::SessionUpdateEventWrapper as Update;
use crate::media_model::{PlaybackStatus, SessionModel};
use crate::state::SessionRecord;
use crate::{AppState, audio, awake, brightness, control, layout_switch, update};

const FILE: &str = "streamdeck.json";
/// The plugin's installer, put next to the frontend by client/vite.config.ts.
const PLUGIN: &str = "widgetsack.streamDeckPlugin";
/// The unit of the times in `TimelineModel`: 100 ns.
const TICKS_PER_SECOND: f64 = 10_000_000.0;

#[derive(Default)]
pub struct StreamDeck(Mutex<Option<JoinHandle<()>>>);

/// A status line and what went wrong.
type Refusal = (&'static str, String);

fn bad(message: impl Into<String>) -> Refusal {
    ("400 Bad Request", message.into())
}
fn failed(message: impl Into<String>) -> Refusal {
    ("502 Bad Gateway", message.into())
}

/// The newest thing a player said: play, pause and seek come as a model update, while the media update
/// stays as it was at the last track change (`liveModel` in the client).
fn live(record: &SessionRecord) -> Option<&SessionModel> {
    [&record.last_model_update, &record.last_media_update]
        .into_iter()
        .flatten()
        .map(|update| match update {
            Update::Model(model) | Update::Media(model, _) => model,
        })
        .next()
}

/// PURE SEAM: the track to show: one that plays, else the one that changed last. Times are in seconds.
fn track<'a>(records: impl Iterator<Item = &'a SessionRecord>, now_ms: f64) -> Value {
    let is_playing = |record: &SessionRecord| {
        live(record)
            .and_then(|model| model.playback.as_ref())
            .is_some_and(|playback| playback.status == PlaybackStatus::Playing)
    };
    let best = records
        .filter(|record| live(record).is_some())
        .max_by_key(|record| {
            (
                is_playing(record),
                record.timestamp_updated,
                record.session_id,
            )
        });
    let Some(record) = best else {
        return Value::Null;
    };
    let playing = is_playing(record);
    let media = match &record.last_media_update {
        Some(Update::Media(model, _) | Update::Model(model)) => model.media.as_ref(),
        None => None,
    };
    let model = live(record);
    let (mut position, mut duration) = (0.0, 0.0);
    if let Some(time) = model.and_then(|model| model.timeline.as_ref()) {
        duration = ((time.end - time.start) as f64 / TICKS_PER_SECOND).max(0.0);
        position = (time.position - time.start) as f64 / TICKS_PER_SECOND;
        let since = (now_ms - time.last_updated_at_ms as f64) / 1000.0;
        // Some players never say when: then what they said is all there is.
        if playing
            && time.last_updated_at_ms > 0
            && since > 0.0
            && (duration == 0.0 || since <= duration)
        {
            let rate = model
                .and_then(|model| model.playback.as_ref())
                .map_or(1.0, |playback| playback.rate);
            position += since * if rate == 0.0 { 1.0 } else { rate };
        }
        position = position.max(0.0);
        if duration > 0.0 {
            position = position.min(duration);
        }
    }
    json!({
        "source": record.source,
        "title": media.map_or("", |media| &media.title),
        "artist": media.map_or("", |media| &media.artist),
        "playing": playing,
        "position": position,
        "duration": duration,
    })
}

/// PURE SEAM: a level of 0-100 after `body`'s `level` (absolute) or `change`. `None`: it asks for neither.
fn wanted_level(body: &Value, now: f64) -> Option<f64> {
    let to = body["level"]
        .as_f64()
        .or_else(|| body["change"].as_f64().map(|change| now + change))?;
    Some(to.clamp(0.0, 100.0))
}

async fn volume() -> Value {
    audio::get_audio_volume().await.map_or(
        Value::Null,
        |volume| json!({ "level": (volume.level * 100.0).round(), "muted": volume.muted }),
    )
}

async fn set_volume(body: &Value) -> Result<Value, Refusal> {
    let now = audio::get_audio_volume()
        .await
        .ok_or_else(|| failed("There is no sound output"))?;
    let mute = match &body["mute"] {
        Value::Bool(mute) => Some(*mute),
        Value::String(word) if word == "toggle" => Some(!now.muted),
        // Turning it up or down is for hearing it, as with the keys of a keyboard.
        _ if now.muted && (body["change"].is_number() || body["level"].is_number()) => Some(false),
        _ => None,
    };
    if let Some(level) = wanted_level(body, f64::from(now.level) * 100.0) {
        audio::set_audio_volume((level / 100.0) as f32, None)
            .await
            .map_err(failed)?;
    }
    if let Some(mute) = mute {
        audio::set_audio_mute(mute).await.map_err(failed)?;
    }
    Ok(volume().await)
}

/// Read a monitor's brightness, and change it when `body` says to.
async fn set_brightness(body: &Value) -> Result<Value, Refusal> {
    let monitor = body["monitor"].as_str().unwrap_or("").to_string();
    let mut level = 0;
    if !body["level"].is_number() {
        level = brightness::monitor_brightness(monitor.clone())
            .await
            .map_err(failed)?;
    }
    if let Some(to) = wanted_level(body, f64::from(level)) {
        level = to.round() as u32;
        brightness::set_monitor_brightness(monitor, level)
            .await
            .map_err(failed)?;
    }
    Ok(json!({ "level": level }))
}

/// The monitors to choose from in the settings of a key or dial. Empty where brightness can't be set.
async fn monitors() -> Vec<Value> {
    #[cfg(windows)]
    let found = crate::display::list_display_names().await;
    #[cfg(not(windows))]
    let found: Vec<crate::display::DisplayName> = Vec::new();
    found
        .into_iter()
        .map(|monitor| {
            let or = |a: String, b: &str| if a.is_empty() { b.to_string() } else { a };
            json!({
                "id": or(monitor.stable, &monitor.gdi),
                "name": or(monitor.friendly, &monitor.gdi),
            })
        })
        .collect()
}

async fn answer(app: &AppHandle, route: (&str, &str), body: &Value) -> Result<Value, Refusal> {
    match route {
        ("GET", "/state") => {
            let now = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map_or(0.0, |since| since.as_millis() as f64);
            let playing = track(app.state::<AppState>().sessions.lock().await.values(), now);
            Ok(json!({
                "playing": playing,
                "volume": volume().await,
                "layouts": layout_switch::listed(app),
                "awake": app.state::<awake::Awake>().status(),
            }))
        }
        ("GET", "/monitors") => Ok(json!(monitors().await)),
        ("POST", "/media") => {
            let action = body["action"]
                .as_str()
                .ok_or_else(|| bad("missing action"))?;
            let source = body["source"].as_str().map(String::from);
            crate::media::media_control(action.into(), source, body["value"].as_f64())
                .await
                .map_err(failed)?;
            Ok(json!({}))
        }
        ("POST", "/volume") => set_volume(body).await,
        ("POST", "/brightness") => set_brightness(body).await,
        ("POST", "/layout") => {
            let id = body["id"].as_str().ok_or_else(|| bad("missing id"))?;
            if !layout_switch::switch_by_hand(app, id) {
                return Err(("404 Not Found", "There is no such layout".into()));
            }
            Ok(json!({}))
        }
        ("POST", "/awake") => {
            let on = body["on"].as_bool().ok_or_else(|| bad("missing on"))?;
            let minutes = body["minutes"].as_u64().unwrap_or(0);
            let minutes = u32::try_from(minutes).unwrap_or(u32::MAX);
            awake::set(app.clone(), on, minutes, true)
                .map(|status| json!(status))
                .map_err(failed)
        }
        ("POST", "/studio") => {
            crate::open_studio_from_any_thread(app);
            Ok(json!({}))
        }
        _ => Err(("404 Not Found", "not found".into())),
    }
}

async fn respond(app: AppHandle, token: String, mut stream: TcpStream) {
    let Some((head, body)) = control::read_in_time(&mut stream).await else {
        return;
    };
    let route = (head.method.as_str(), head.path.as_str());
    let answered = if !control::bearer_ok(&head.headers, &token) {
        Err(("401 Unauthorized", "unauthorized".into()))
    } else if head.method == "POST" && !control::is_json(&head.headers) {
        Err(("415 Unsupported Media Type", "send application/json".into()))
    } else {
        let body = serde_json::from_slice(&body).unwrap_or(Value::Null);
        answer(&app, route, &body).await
    };
    match answered {
        Ok(value) => control::write_resp(&mut stream, "200 OK", &value).await,
        Err((status, error)) => {
            control::write_resp(&mut stream, status, &json!({ "error": error })).await;
        }
    }
}

fn file(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(crate::config_root(app)?.join(FILE))
}

/// Start or stop, as the setting says. The file is there only while it can be used.
async fn follow_setting(app: &AppHandle) -> Result<(), String> {
    let deck = app.state::<StreamDeck>();
    let mut running = deck.0.lock().await;
    if !update::load_prefs(app).stream_deck {
        if let Some(task) = running.take() {
            task.abort();
        }
        let _ = std::fs::remove_file(file(app)?);
        return Ok(());
    }
    if running.is_some() {
        return Ok(());
    }
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let token = control::gen_token();
    let said = json!({ "url": format!("http://127.0.0.1:{port}"), "token": token }).to_string();
    let file = file(app)?;
    if let Some(folder) = file.parent() {
        std::fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    }
    widgetsack_core::file_io::atomic_write(&file, &said)?;
    log::info("streamdeck", "waiting for the Stream Deck plugin")
        .field("port", port)
        .emit();
    let app = app.clone();
    *running = Some(tauri::async_runtime::spawn(control::serve(
        listener,
        move |stream| respond(app.clone(), token.clone(), stream),
    )));
    Ok(())
}

pub async fn start(app: AppHandle) {
    if let Err(error) = follow_setting(&app).await {
        log::error("streamdeck", "the Stream Deck plugin can't connect")
            .field("error", error)
            .emit();
    }
}

fn from_studio(window: &WebviewWindow) -> Result<(), String> {
    match window.label() {
        "studio" => Ok(()),
        _ => Err("only Studio may change this".into()),
    }
}

/// Studio: let the plugin connect, or stop. Returns the setting as it is now.
#[tauri::command]
pub async fn set_stream_deck(
    window: WebviewWindow,
    app: AppHandle,
    on: bool,
) -> Result<bool, String> {
    from_studio(&window)?;
    let save = |on| update::with_prefs_lock(|| update::modify_prefs(&app, |p| p.stream_deck = on));
    save(on)?;
    if let Err(error) = follow_setting(&app).await {
        save(false)?;
        return Err(error);
    }
    Ok(on)
}

/// Studio: hand the plugin to the Stream Deck app, which asks the user before it installs.
#[tauri::command(async)]
pub fn install_stream_deck_plugin(window: WebviewWindow, app: AppHandle) -> Result<(), String> {
    from_studio(&window)?;
    let plugin = app
        .asset_resolver()
        .get(PLUGIN.into())
        .ok_or("This build comes without the plugin")?;
    let folder = crate::config_root(&app)?.join("streamdeck");
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let file = folder.join(PLUGIN);
    std::fs::write(&file, plugin.bytes()).map_err(|e| e.to_string())?;
    crate::command::open::open_target(file.to_string_lossy().into_owned(), false).map_err(|error| {
        log::warn("streamdeck", "the plugin could not be opened")
            .field("error", error)
            .emit();
        "Install the Stream Deck app first".into()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::media_model::*;
    use std::time::Duration;

    fn record(id: usize, status: PlaybackStatus, title: &str) -> SessionRecord {
        let model = SessionModel {
            playback: Some(PlaybackModel {
                status,
                r#type: PlaybackType::Music,
                rate: 1.0,
                shuffle: false,
                auto_repeat: AutoRepeatMode::None,
            }),
            timeline: Some(TimelineModel {
                start: 0,
                end: 100 * 10_000_000,
                position: 20 * 10_000_000,
                last_updated_at_ms: 1_000_000,
            }),
            media: Some(MediaModel {
                title: title.into(),
                subtitle: String::new(),
                artist: "Band".into(),
                album: None,
                track_number: None,
                genres: vec![],
                playback_type: PlaybackType::Music,
            }),
            source: "player".into(),
        };
        SessionRecord {
            session_id: id,
            source: Some(format!("player{id}")),
            timestamp_created: None,
            timestamp_updated: Some(UNIX_EPOCH + Duration::from_secs(id as u64)),
            last_media_update: Some(Update::Media(model, None)),
            last_model_update: None,
        }
    }

    #[test]
    fn shows_the_track_that_plays_and_moves_its_time() {
        let paused = record(2, PlaybackStatus::Paused, "Paused");
        let playing = record(1, PlaybackStatus::Playing, "Playing");
        let shown = track([&paused, &playing].into_iter(), 1_005_000.0);
        assert_eq!(
            shown,
            json!({
                "source": "player1", "title": "Playing", "artist": "Band",
                "playing": true, "position": 25.0, "duration": 100.0,
            })
        );
        // Paused later than it started: the model update says so, the media update still doesn't.
        let mut stopped = playing.clone();
        let Some(Update::Media(mut model, _)) = playing.last_media_update.clone() else {
            unreachable!()
        };
        model.playback.as_mut().unwrap().status = PlaybackStatus::Paused;
        model.media = None;
        stopped.last_model_update = Some(Update::Model(model));
        let shown = track([&stopped].into_iter(), 1_005_000.0);
        assert_eq!(shown["title"], "Playing");
        assert_eq!(
            (&shown["playing"], &shown["position"]),
            (&json!(false), &json!(20.0))
        );
        // Of two that don't play, the last one that changed.
        assert_eq!(
            track([&paused, &stopped].into_iter(), 0.0)["title"],
            "Paused"
        );
        assert_eq!(track([].into_iter(), 0.0), Value::Null);
    }

    #[test]
    fn a_level_is_set_or_changed_within_its_range() {
        assert_eq!(wanted_level(&json!({ "level": 40 }), 90.0), Some(40.0));
        assert_eq!(wanted_level(&json!({ "change": -5 }), 90.0), Some(85.0));
        assert_eq!(wanted_level(&json!({ "change": 50 }), 90.0), Some(100.0));
        assert_eq!(wanted_level(&json!({ "level": -3 }), 90.0), Some(0.0));
        assert_eq!(wanted_level(&json!({ "level": "loud" }), 90.0), None);
        assert_eq!(wanted_level(&Value::Null, 90.0), None);
    }
}
