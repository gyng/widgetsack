//! The media-session domain types: what is playing, independent of the OS API that reported it.
//! The platform adapter (media_windows.rs) converts into these, so nothing past that edge names a
//! platform crate. They cross the bridge as JSON: MUST mirror `SessionModel` and friends in
//! `client/src/stores/stores.ts`, down to the field and variant names (AGENTS.md §5).

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SessionModel {
    pub playback: Option<PlaybackModel>,
    pub timeline: Option<TimelineModel>,
    pub media: Option<MediaModel>,
    /// The app that owns the session (an app user model id / exe name on Windows).
    pub source: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PlaybackModel {
    pub status: PlaybackStatus,
    pub r#type: PlaybackType,
    pub rate: f64,
    pub shuffle: bool,
    pub auto_repeat: AutoRepeatMode,
}

/// Positions are in the unit the source reports (100 ns ticks from GSMTC); `position` is as of
/// `last_updated_at_ms`, a UTC epoch time.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TimelineModel {
    pub start: i64,
    pub end: i64,
    pub position: i64,
    pub last_updated_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct MediaModel {
    pub title: String,
    pub subtitle: String,
    pub artist: String,
    pub album: Option<AlbumModel>,
    pub track_number: Option<u32>,
    pub genres: Vec<String>,
    pub playback_type: PlaybackType,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AlbumModel {
    pub artist: String,
    pub title: String,
    pub track_count: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum PlaybackStatus {
    Closed,
    Opened,
    Changing,
    Stopped,
    Playing,
    Paused,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum PlaybackType {
    Unknown,
    Music,
    Video,
    Image,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum AutoRepeatMode {
    None,
    Track,
    List,
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The exact JSON the frontend's `SessionModel` type reads.
    #[test]
    fn session_model_serializes_to_the_bridge_shape() {
        let model = SessionModel {
            playback: Some(PlaybackModel {
                status: PlaybackStatus::Playing,
                r#type: PlaybackType::Music,
                rate: 1.0,
                shuffle: true,
                auto_repeat: AutoRepeatMode::List,
            }),
            timeline: Some(TimelineModel {
                start: 0,
                end: 900,
                position: 30,
                last_updated_at_ms: 1_700,
            }),
            media: Some(MediaModel {
                title: "T".into(),
                subtitle: "S".into(),
                artist: "A".into(),
                album: Some(AlbumModel {
                    artist: "AA".into(),
                    title: "AT".into(),
                    track_count: 9,
                }),
                track_number: None,
                genres: vec!["G".into()],
                playback_type: PlaybackType::Unknown,
            }),
            source: "player".into(),
        };
        assert_eq!(
            serde_json::to_value(model).unwrap(),
            serde_json::json!({
                "playback": {
                    "status": "Playing", "type": "Music", "rate": 1.0,
                    "shuffle": true, "auto_repeat": "List"
                },
                "timeline": { "start": 0, "end": 900, "position": 30, "last_updated_at_ms": 1700 },
                "media": {
                    "title": "T", "subtitle": "S", "artist": "A",
                    "album": { "artist": "AA", "title": "AT", "track_count": 9 },
                    "track_number": null, "genres": ["G"], "playback_type": "Unknown"
                },
                "source": "player"
            })
        );
    }
}
