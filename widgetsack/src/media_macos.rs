//! macOS now-playing source and transport control, for Spotify and Music.
//!
//! macOS closed its system-wide now-playing interface to other apps in 15.4, so this asks each player
//! through its public AppleScript interface. The first request makes macOS ask the user whether
//! widgetsack may control that player. To never prompt (or poll) needlessly, a player is only asked
//! while it is already running AND a saved layout or the menu bar panel contains a now-playing widget.
//!
//! Asking starts an `osascript` process (about 0.1 s of CPU), so it happens when a player announces a
//! change or was just controlled from here; the timer only catches what neither says, such as a seek.

use std::ffi::c_void;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use objc2::rc::{Retained, autoreleasepool};
use objc2::{class, msg_send};
use objc2_core_foundation::{
    CFDictionary, CFNotificationCenter, CFNotificationSuspensionBehavior, CFString,
};
use objc2_foundation::{NSArray, NSObject, NSString};
use tauri::AppHandle;
use tokio::sync::mpsc;

use crate::event::NpSessionEvent;
use crate::listener::{ImageWrapper, ManagerEventWrapper, SessionUpdateEventWrapper};
use crate::media::MediaCaps;
use crate::media_model::*;
use widgetsack_core::log;

/// How often to look for a player, and to ask one that is new.
const INTERVAL: Duration = Duration::from_secs(2);
/// How often to ask a player that is playing, or paused, without having heard from it.
const PLAYING_INTERVAL: Duration = Duration::from_secs(5);
const PAUSED_INTERVAL: Duration = Duration::from_secs(10);
/// How far the position may be from where steady playback puts it before it counts as a seek.
const SEEK_S: f64 = 1.0;
/// After a refusal ("Don't Allow", or a script failure), leave the player alone for a while.
const REFUSED_BACKOFF: Duration = Duration::from_secs(60);
const SCRIPT_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_ART_BYTES: usize = 8 * 1024 * 1024;
/// Timeline positions cross the bridge in GSMTC's unit, 100 ns ticks.
const TICKS_PER_SECOND: f64 = 10_000_000.0;
/// AppleScript `character id 31`: a separator no track title contains.
const SEPARATOR: char = '\u{1f}';

/// Something changed: ask the players now.
static CHANGED: tokio::sync::Notify = tokio::sync::Notify::const_new();

/// Always available: there is nothing to connect to until a player runs.
pub struct SessionSource;

pub async fn connect() -> Option<SessionSource> {
    Some(SessionSource)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Player {
    Spotify,
    Music,
}

impl Player {
    const ALL: [Player; 2] = [Player::Spotify, Player::Music];

    fn name(self) -> &'static str {
        match self {
            Player::Spotify => "Spotify",
            Player::Music => "Music",
        }
    }

    fn bundle_id(self) -> &'static str {
        match self {
            Player::Spotify => "com.spotify.client",
            Player::Music => "com.apple.Music",
        }
    }

    /// The notification it posts to every app on play, pause, stop and a new track.
    fn announcement(self) -> &'static str {
        match self {
            Player::Spotify => "com.spotify.client.PlaybackStateChanged",
            Player::Music => "com.apple.Music.playerInfo",
        }
    }

    fn session_id(self) -> usize {
        self as usize + 1
    }

    fn from_source(source: &str) -> Option<Player> {
        Self::ALL
            .into_iter()
            .find(|player| player.name().eq_ignore_ascii_case(source))
    }

    fn is_running(self) -> bool {
        autoreleasepool(|_| {
            let id = NSString::from_str(self.bundle_id());
            // SAFETY: a documented, thread-safe class method returning an NSArray.
            let apps: Retained<NSArray<NSObject>> = unsafe {
                msg_send![class!(NSRunningApplication), runningApplicationsWithBundleIdentifier: &*id]
            };
            !apps.is_empty()
        })
    }

    /// Wrap `body` so it only ever talks to an app that is already running (AppleScript would
    /// otherwise launch it, e.g. when it quit since we looked).
    fn script(self, body: &str) -> String {
        let id = self.bundle_id();
        format!(
            "if application id \"{id}\" is running then\n\
             tell application id \"{id}\"\n{body}\nend tell\nend if"
        )
    }

    fn state_script(self) -> String {
        let (shuffle, repeat, art) = match self {
            Player::Spotify => ("shuffling", "repeating", "artwork url of t"),
            Player::Music => ("shuffle enabled", "song repeat", "\"\""),
        };
        self.script(&format!(
            "set s to character id 31\n\
             if player state is stopped then return \"stopped\"\n\
             set t to current track\n\
             return (player state as text) & s & (name of t) & s & (artist of t) & s & \
             (album of t) & s & (album artist of t) & s & (track number of t) & s & \
             (duration of t) & s & (player position) & s & ({shuffle}) & s & ({repeat}) & s & ({art})"
        ))
    }
}

#[derive(Clone, Debug, PartialEq)]
struct Track {
    playing: bool,
    title: String,
    artist: String,
    album: String,
    album_artist: String,
    number: Option<u32>,
    duration_s: f64,
    position_s: f64,
    shuffle: bool,
    repeat: AutoRepeatMode,
    art_url: String,
}

/// AppleScript writes reals with the user's decimal separator.
fn real(text: &str) -> f64 {
    text.trim().replace(',', ".").parse().unwrap_or(0.0)
}

/// PURE SEAM: one `state_script` reply. `None` when stopped or unreadable.
fn parse_state(player: Player, reply: &str) -> Option<Track> {
    let fields: Vec<&str> = reply.trim_end_matches('\n').split(SEPARATOR).collect();
    let [
        state,
        title,
        artist,
        album,
        album_artist,
        number,
        duration,
        position,
        shuffle,
        repeat,
        art,
    ] = fields[..]
    else {
        return None;
    };
    // Spotify reports the length in milliseconds, Music in seconds; both give the position in seconds.
    let scale = match player {
        Player::Spotify => 1000.0,
        Player::Music => 1.0,
    };
    Some(Track {
        playing: state == "playing",
        title: title.into(),
        artist: artist.into(),
        album: album.into(),
        album_artist: album_artist.into(),
        number: number.trim().parse().ok().filter(|n| *n > 0),
        duration_s: real(duration) / scale,
        position_s: real(position),
        shuffle: shuffle == "true",
        repeat: match repeat {
            "one" => AutoRepeatMode::Track,
            "all" | "true" => AutoRepeatMode::List,
            _ => AutoRepeatMode::None,
        },
        art_url: art.into(),
    })
}

fn model(player: Player, track: &Track, now_ms: i64) -> SessionModel {
    let ticks = |seconds: f64| (seconds * TICKS_PER_SECOND) as i64;
    SessionModel {
        playback: Some(PlaybackModel {
            status: if track.playing {
                PlaybackStatus::Playing
            } else {
                PlaybackStatus::Paused
            },
            r#type: PlaybackType::Music,
            rate: 1.0,
            shuffle: track.shuffle,
            auto_repeat: track.repeat,
        }),
        timeline: Some(TimelineModel {
            start: 0,
            end: ticks(track.duration_s),
            position: ticks(track.position_s),
            last_updated_at_ms: now_ms,
        }),
        media: Some(MediaModel {
            title: track.title.clone(),
            subtitle: String::new(),
            artist: track.artist.clone(),
            album: Some(AlbumModel {
                artist: track.album_artist.clone(),
                title: track.album.clone(),
                track_count: 0,
            }),
            track_number: track.number,
            genres: Vec::new(),
            playback_type: PlaybackType::Music,
        }),
        source: player.name().into(),
    }
}

async fn run_script(script: &str) -> Result<String, String> {
    let output = tokio::process::Command::new("/usr/bin/osascript")
        .args(["-e", script])
        .stdin(std::process::Stdio::null())
        .kill_on_drop(true)
        .output();
    // The permission prompt blocks the first call; time out rather than wait on it. The answer sticks.
    let output = tokio::time::timeout(SCRIPT_TIMEOUT, output)
        .await
        .map_err(|_| "the player did not answer".to_string())?
        .map_err(|e| e.to_string())?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).trim().to_string())
    }
}

/// PURE SEAM: the bytes in osascript's rendering of raw data, `«data tdtaFFD8…»`.
fn parse_raw_data(reply: &str) -> Option<Vec<u8>> {
    let hex = reply.trim().strip_prefix("«data ")?.strip_suffix('»')?;
    let hex = hex.get(4..)?.as_bytes(); // the four-character type code
    if hex.is_empty() || hex.len() / 2 > MAX_ART_BYTES {
        return None;
    }
    hex.chunks(2)
        .map(|pair| u8::from_str_radix(std::str::from_utf8(pair).ok()?, 16).ok())
        .collect()
}

fn image_type(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0xff, 0xd8, ..] => Some("image/jpeg"),
        [0x89, b'P', b'N', b'G', ..] => Some("image/png"),
        _ => None,
    }
}

/// PURE SEAM: covers come from Spotify's own image host only; the URL is another app's data.
fn art_url_allowed(url: &str) -> bool {
    reqwest::Url::parse(url).is_ok_and(|url| {
        url.scheme() == "https"
            && url
                .host_str()
                .is_some_and(|host| host == "scdn.co" || host.ends_with(".scdn.co"))
    })
}

async fn fetch_cover(player: Player, track: &Track) -> Option<ImageWrapper> {
    let bytes = match player {
        Player::Spotify => {
            if !art_url_allowed(&track.art_url) {
                return None;
            }
            let client = reqwest::Client::builder()
                .timeout(SCRIPT_TIMEOUT)
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .ok()?;
            let response = client.get(&track.art_url).send().await.ok()?;
            let response = response.error_for_status().ok()?;
            if response.content_length().unwrap_or(0) > MAX_ART_BYTES as u64 {
                return None;
            }
            response.bytes().await.ok()?.to_vec()
        }
        Player::Music => {
            let script = player.script("return raw data of artwork 1 of current track");
            parse_raw_data(&run_script(&script).await.ok()?)?
        }
    };
    let content_type = image_type(&bytes)?;
    Some(ImageWrapper::new(content_type.into(), bytes))
}

/// Whether a layout, or the panel under the menu bar icon, contains a now-playing widget.
#[derive(Default)]
struct Wanted {
    /// The answer for each file, and the modification time it was read at.
    files: [(Option<SystemTime>, bool); 2],
}

impl Wanted {
    /// Reads a file only when it changed.
    fn check(&mut self, dir: &std::path::Path) -> bool {
        for (file, (read_at, found)) in ["widgets.json", "menubar.json"].iter().zip(&mut self.files)
        {
            let path = dir.join(file);
            let modified = std::fs::metadata(&path).and_then(|m| m.modified()).ok();
            if modified.is_none() || modified != *read_at {
                *read_at = modified;
                *found =
                    std::fs::read_to_string(path).is_ok_and(|text| text.contains("\"nowplaying\""));
            }
        }
        self.files.iter().any(|(_, found)| *found)
    }
}

/// PURE SEAM: does `now` say anything the last report, `elapsed_s` ago, does not already imply? The
/// webview moves the position of a playing track along by itself.
fn is_news(last: &Track, elapsed_s: f64, now: &Track) -> bool {
    let expected = last.position_s + if last.playing { elapsed_s } else { 0.0 };
    let same = Track {
        position_s: last.position_s,
        ..now.clone()
    };
    same != *last || (now.position_s - expected).abs() > SEEK_S
}

/// Hear the players' own announcements. They arrive on the main thread's run loop.
fn listen_for_changes() {
    unsafe extern "C-unwind" fn heard(
        _center: *mut CFNotificationCenter,
        _observer: *mut c_void,
        _name: *const CFString,
        _object: *const c_void,
        _info: *const CFDictionary,
    ) {
        CHANGED.notify_one();
    }
    let Some(center) = CFNotificationCenter::distributed_center() else {
        return;
    };
    for player in Player::ALL {
        // SAFETY: `heard` reads none of its arguments and lives as long as the app. AppKit holds
        // notifications back from an app that is not in front, which this one rarely is, unless they
        // are to be delivered immediately.
        unsafe {
            center.add_observer(
                std::ptr::null(),
                Some(heard),
                Some(&CFString::from_static_str(player.announcement())),
                std::ptr::null(),
                CFNotificationSuspensionBehavior::DeliverImmediately,
            );
        }
    }
}

/// What was last reported for one player.
#[derive(Default)]
struct Session {
    live: bool,
    /// The track, and when it was read.
    track: Option<(Track, Instant)>,
    asked_at: Option<Instant>,
    retry_at: Option<Instant>,
}

impl Session {
    /// Has it been long enough since this player was asked?
    fn due(&self) -> bool {
        let interval = match &self.track {
            Some((track, _)) if track.playing => PLAYING_INTERVAL,
            Some(_) => PAUSED_INTERVAL,
            None => INTERVAL,
        };
        self.asked_at.is_none_or(|at| at.elapsed() >= interval)
    }
}

/// Poll the players until the app's event channel closes.
pub async fn run(app: AppHandle, _source: SessionSource, tx: mpsc::Sender<NpSessionEvent>) {
    let _ = app.run_on_main_thread(listen_for_changes);
    let mut sessions = [Session::default(), Session::default()];
    let mut layouts = Wanted::default();
    let mut changed = false;
    while !tx.is_closed() {
        let running = Player::ALL.map(Player::is_running);
        let wanted = running.contains(&true)
            && crate::config_root(&app).is_ok_and(|dir| layouts.check(&dir));
        for ((player, session), running) in Player::ALL.into_iter().zip(&mut sessions).zip(running)
        {
            if changed || !running || !wanted || session.due() {
                poll(player, session, running && wanted, &tx).await;
            }
        }
        changed = tokio::time::timeout(INTERVAL, CHANGED.notified())
            .await
            .is_ok();
    }
}

async fn poll(
    player: Player,
    session: &mut Session,
    wanted: bool,
    tx: &mpsc::Sender<NpSessionEvent>,
) {
    let session_id = player.session_id();
    let mut track = None;
    if wanted {
        if session.retry_at.is_some_and(|at| Instant::now() < at) {
            return;
        }
        session.retry_at = None;
        session.asked_at = Some(Instant::now());
        match run_script(&player.state_script()).await {
            Ok(reply) => track = parse_state(player, &reply),
            Err(err) => {
                log::warn("media", "could not read the player")
                    .field("player", player.name())
                    .field("error", err)
                    .emit();
                session.retry_at = Some(Instant::now() + REFUSED_BACKOFF);
            }
        }
    }
    let Some(track) = track else {
        session.track = None;
        if std::mem::take(&mut session.live) {
            let removed = ManagerEventWrapper::SessionRemoved { session_id };
            let _ = tx.send(removed.into()).await;
        }
        return;
    };
    if !std::mem::replace(&mut session.live, true) {
        let created = ManagerEventWrapper::SessionCreated {
            session_id,
            source: player.name().into(),
        };
        let _ = tx.send(created.into()).await;
    }
    let read_at = Instant::now();
    if let Some((last, at)) = &session.track
        && !is_news(last, (read_at - *at).as_secs_f64(), &track)
    {
        return;
    }
    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64);
    let model = model(player, &track, now_ms);
    let new_track = session.track.as_ref().is_none_or(|(last, _)| {
        (&last.title, &last.artist, &last.album) != (&track.title, &track.artist, &track.album)
    });
    let update = if new_track {
        let cover = fetch_cover(player, &track).await;
        SessionUpdateEventWrapper::Media(model, cover.map(Arc::new))
    } else {
        SessionUpdateEventWrapper::Model(model)
    };
    session.track = Some((track, read_at));
    let _ = tx
        .send(NpSessionEvent::from_session_update_event(
            update, session_id,
        ))
        .await;
}

/// The player a widget means: its own source while that runs, else whichever is running.
fn target(source: Option<&str>) -> Option<Player> {
    source
        .and_then(Player::from_source)
        .filter(|player| player.is_running())
        .or_else(|| Player::ALL.into_iter().find(|player| player.is_running()))
}

/// PURE SEAM: the AppleScript for a transport action (see media.rs `media_control`).
fn control_script(player: Player, action: &str, value: Option<f64>) -> Result<String, String> {
    let value = value.unwrap_or(0.0);
    let body = match (action, player) {
        ("playpause", _) => "playpause".to_string(),
        ("play", _) => "play".into(),
        ("pause", _) => "pause".into(),
        ("stop", Player::Music) => "stop".into(),
        ("stop", Player::Spotify) => "pause".into(), // it has no stop
        ("next", _) => "next track".into(),
        ("previous", _) => "previous track".into(),
        ("seek", _) if value.is_finite() => {
            format!("set player position to {}", value.max(0.0) as u64)
        }
        ("shuffle", Player::Spotify) => format!("set shuffling to {}", value != 0.0),
        ("shuffle", Player::Music) => format!("set shuffle enabled to {}", value != 0.0),
        ("repeat", Player::Spotify) => format!("set repeating to {}", value != 0.0),
        ("repeat", Player::Music) => format!(
            "set song repeat to {}",
            match value as i64 {
                1 => "one",
                2 => "all",
                _ => "off",
            }
        ),
        _ => return Err(format!("unknown media action: {action}")),
    };
    Ok(player.script(&body))
}

pub async fn control(
    action: String,
    source: Option<String>,
    value: Option<f64>,
) -> Result<(), String> {
    let player = target(source.as_deref()).ok_or("no media player is running")?;
    run_script(&control_script(player, &action, value)?).await?;
    CHANGED.notify_one();
    Ok(())
}

pub fn capabilities(source: Option<&str>) -> Option<MediaCaps> {
    target(source).map(|_| MediaCaps {
        play: true,
        pause: true,
        playpause: true,
        stop: true,
        next: true,
        previous: true,
        shuffle: true,
        repeat: true,
        seek: true,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reply(fields: [&str; 11]) -> String {
        format!("{}\n", fields.join("\u{1f}"))
    }

    #[test]
    fn players_are_asked_only_when_a_widget_shows_them() {
        let dir = std::env::temp_dir().join(format!("widgetsack-media-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("widgets.json"), r#"{ "type": "clock" }"#).unwrap();
        let mut layouts = Wanted::default();
        assert!(!layouts.check(&dir));
        std::fs::write(dir.join("menubar.json"), r#"{ "type": "nowplaying" }"#).unwrap();
        assert!(layouts.check(&dir));
        std::fs::remove_file(dir.join("menubar.json")).unwrap();
        assert!(!layouts.check(&dir));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn spotify_reply_becomes_a_session_in_bridge_units() {
        let track = parse_state(
            Player::Spotify,
            &reply([
                "playing",
                "Song",
                "Artist",
                "Album",
                "Band",
                "3",
                "215000",
                "12,5",
                "true",
                "false",
                "https://i.scdn.co/image/x",
            ]),
        )
        .unwrap();
        let model = model(Player::Spotify, &track, 99);
        assert_eq!(model.source, "Spotify");
        let timeline = model.timeline.unwrap();
        assert_eq!(timeline.end, 2_150_000_000);
        assert_eq!(timeline.position, 125_000_000); // a decimal comma still parses
        assert_eq!(timeline.last_updated_at_ms, 99);
        let playback = model.playback.unwrap();
        assert_eq!(playback.status, PlaybackStatus::Playing);
        assert!(playback.shuffle);
        assert_eq!(model.media.unwrap().track_number, Some(3));
    }

    #[test]
    fn only_what_playback_does_not_imply_is_news() {
        let track = |playing, position_s| Track {
            playing,
            title: "Song".into(),
            artist: String::new(),
            album: String::new(),
            album_artist: String::new(),
            number: None,
            duration_s: 200.0,
            position_s,
            shuffle: false,
            repeat: AutoRepeatMode::None,
            art_url: String::new(),
        };
        assert!(!is_news(&track(true, 10.0), 5.0, &track(true, 15.3)));
        assert!(is_news(&track(true, 10.0), 5.0, &track(true, 90.0))); // a seek
        assert!(is_news(&track(true, 10.0), 5.0, &track(false, 15.0)));
        assert!(!is_news(&track(false, 10.0), 60.0, &track(false, 10.0)));
        let renamed = Track {
            title: "Next".into(),
            ..track(false, 10.0)
        };
        assert!(is_news(&track(false, 10.0), 60.0, &renamed));
    }

    #[test]
    fn music_reports_seconds_and_its_own_repeat_modes() {
        let track = parse_state(
            Player::Music,
            &reply([
                "paused", "Song", "", "", "", "0", "215.5", "1.0", "false", "one", "",
            ]),
        )
        .unwrap();
        assert!(!track.playing);
        assert_eq!(track.duration_s, 215.5);
        assert_eq!(track.repeat, AutoRepeatMode::Track);
        assert_eq!(track.number, None);
    }

    #[test]
    fn stopped_or_malformed_replies_are_no_session() {
        for text in ["stopped\n", "", "playing\u{1f}only two"] {
            assert_eq!(parse_state(Player::Music, text), None);
        }
    }

    #[test]
    fn control_scripts_never_launch_a_player_or_embed_free_text() {
        let script = control_script(Player::Spotify, "next", None).unwrap();
        assert!(script.starts_with("if application id \"com.spotify.client\" is running"));
        assert!(control_script(Player::Music, "quit", None).is_err());
        assert!(control_script(Player::Music, "seek", Some(f64::NAN)).is_err());
        let seek = control_script(Player::Music, "seek", Some(61.9)).unwrap();
        assert!(seek.contains("set player position to 61\n"));
    }

    #[test]
    fn raw_artwork_decodes_and_is_recognised() {
        let bytes = parse_raw_data("«data tdtaFFD8FFE0»\n").unwrap();
        assert_eq!(image_type(&bytes), Some("image/jpeg"));
        assert_eq!(parse_raw_data("«data tdtaFFD»"), Some(vec![0xff, 0x0d]));
        assert_eq!(parse_raw_data("missing value"), None);
        assert_eq!(parse_raw_data("«data tdtaZZ»"), None);
    }

    #[test]
    fn covers_are_only_fetched_from_spotify() {
        assert!(art_url_allowed("https://i.scdn.co/image/ab"));
        for url in [
            "http://i.scdn.co/image/ab",
            "https://scdn.co.evil.example/x",
            "https://127.0.0.1/x",
            "file:///etc/passwd",
            "",
        ] {
            assert!(!art_url_allowed(url), "{url}");
        }
    }
}
