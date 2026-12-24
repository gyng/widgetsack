//! Windows media-session source (GSMTC). The only module that names `gsmtc` types: it converts them
//! into media_model.rs / listener.rs types and feeds the session reducer's channel.

use std::sync::Arc;

use gsmtc::{ManagerEvent, SessionUpdateEvent};
use tokio::sync::mpsc;

use crate::event::NpSessionEvent;
use crate::listener::{ImageWrapper, ManagerEventWrapper, SessionUpdateEventWrapper};
use crate::media_model as model;
use widgetsack_core::log;

pub type SessionSource = mpsc::UnboundedReceiver<ManagerEvent>;

/// Connect to the session manager. GSMTC feeds the now-playing widget ONLY, so if it can't be
/// created (media APIs unavailable, a transient WinRT failure) log it and return `None`: one
/// widget's data source must never take the whole overlay down (2026-07-10).
pub async fn connect() -> Option<SessionSource> {
    match gsmtc::SessionManager::create().await {
        Ok(rx) => Some(rx),
        Err(err) => {
            log::error("startup", "gsmtc unavailable; media sessions disabled")
                .field("error", err)
                .emit();
            None
        }
    }
}

/// Forward session events until the manager goes away.
pub async fn run(
    _app: tauri::AppHandle,
    mut manager_rx: SessionSource,
    tx: mpsc::Sender<NpSessionEvent>,
) {
    while let Some(evt) = manager_rx.recv().await {
        match evt {
            ManagerEvent::SessionCreated {
                session_id,
                mut rx,
                source,
            } => {
                log::info("gsmtc", "session created")
                    .field("session_id", session_id)
                    .field("source", &source)
                    .emit();

                let created = ManagerEventWrapper::SessionCreated { session_id, source };
                let _ = tx.send(created.into()).await;

                let tx_child = tx.clone();
                tokio::spawn(async move {
                    while let Some(update) = rx.recv().await {
                        let _ = tx_child
                            .send(NpSessionEvent::from_session_update_event(
                                update.into(),
                                session_id,
                            ))
                            .await;
                    }
                });
            }
            ManagerEvent::SessionRemoved { session_id } => {
                let _ = tx
                    .send(ManagerEventWrapper::SessionRemoved { session_id }.into())
                    .await;
                log::info("gsmtc", "session removed")
                    .field("session_id", session_id)
                    .emit();
            }
            ManagerEvent::CurrentSessionChanged {
                session_id: Some(id),
            } => {
                // TODO: reset frontend
                log::debug("gsmtc", "current session changed")
                    .field("session_id", id)
                    .emit();
            }
            ManagerEvent::CurrentSessionChanged { session_id: None } => {
                // TODO: clear frontend
                log::debug("gsmtc", "no current session").emit();
            }
        }
    }
}

impl From<SessionUpdateEvent> for SessionUpdateEventWrapper {
    fn from(value: SessionUpdateEvent) -> Self {
        match value {
            SessionUpdateEvent::Model(session) => Self::Model(session.into()),
            SessionUpdateEvent::Media(session, image) => Self::Media(
                session.into(),
                image.map(|i| Arc::new(ImageWrapper::new(i.content_type, i.data))),
            ),
        }
    }
}

impl From<gsmtc::SessionModel> for model::SessionModel {
    fn from(value: gsmtc::SessionModel) -> Self {
        Self {
            playback: value.playback.map(Into::into),
            timeline: value.timeline.map(Into::into),
            media: value.media.map(Into::into),
            source: value.source,
        }
    }
}

impl From<gsmtc::PlaybackModel> for model::PlaybackModel {
    fn from(value: gsmtc::PlaybackModel) -> Self {
        Self {
            status: value.status.into(),
            r#type: value.r#type.into(),
            rate: value.rate,
            shuffle: value.shuffle,
            auto_repeat: value.auto_repeat.into(),
        }
    }
}

impl From<gsmtc::TimelineModel> for model::TimelineModel {
    fn from(value: gsmtc::TimelineModel) -> Self {
        Self {
            start: value.start,
            end: value.end,
            position: value.position,
            last_updated_at_ms: value.last_updated_at_ms,
        }
    }
}

impl From<gsmtc::MediaModel> for model::MediaModel {
    fn from(value: gsmtc::MediaModel) -> Self {
        Self {
            title: value.title,
            subtitle: value.subtitle,
            artist: value.artist,
            album: value.album.map(|album| model::AlbumModel {
                artist: album.artist,
                title: album.title,
                track_count: album.track_count,
            }),
            track_number: value.track_number,
            genres: value.genres,
            playback_type: value.playback_type.into(),
        }
    }
}

impl From<gsmtc::PlaybackStatus> for model::PlaybackStatus {
    fn from(value: gsmtc::PlaybackStatus) -> Self {
        match value {
            gsmtc::PlaybackStatus::Closed => Self::Closed,
            gsmtc::PlaybackStatus::Opened => Self::Opened,
            gsmtc::PlaybackStatus::Changing => Self::Changing,
            gsmtc::PlaybackStatus::Stopped => Self::Stopped,
            gsmtc::PlaybackStatus::Playing => Self::Playing,
            gsmtc::PlaybackStatus::Paused => Self::Paused,
        }
    }
}

impl From<gsmtc::PlaybackType> for model::PlaybackType {
    fn from(value: gsmtc::PlaybackType) -> Self {
        match value {
            gsmtc::PlaybackType::Unknown => Self::Unknown,
            gsmtc::PlaybackType::Music => Self::Music,
            gsmtc::PlaybackType::Video => Self::Video,
            gsmtc::PlaybackType::Image => Self::Image,
        }
    }
}

impl From<gsmtc::AutoRepeatMode> for model::AutoRepeatMode {
    fn from(value: gsmtc::AutoRepeatMode) -> Self {
        match value {
            gsmtc::AutoRepeatMode::None => Self::None,
            gsmtc::AutoRepeatMode::Track => Self::Track,
            gsmtc::AutoRepeatMode::List => Self::List,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The conversion must lose nothing: our model serializes exactly like the source's own.
    #[test]
    fn converted_model_serializes_like_the_gsmtc_original() {
        let source = gsmtc::SessionModel {
            playback: Some(gsmtc::PlaybackModel {
                status: gsmtc::PlaybackStatus::Paused,
                r#type: gsmtc::PlaybackType::Video,
                rate: 1.5,
                shuffle: true,
                auto_repeat: gsmtc::AutoRepeatMode::Track,
            }),
            timeline: Some(gsmtc::TimelineModel {
                start: 1,
                end: 2,
                position: 3,
                last_updated_at_ms: 4,
            }),
            media: Some(gsmtc::MediaModel {
                title: "title".into(),
                subtitle: "subtitle".into(),
                artist: "artist".into(),
                album: Some(gsmtc::AlbumModel {
                    artist: "album artist".into(),
                    title: "album title".into(),
                    track_count: 5,
                }),
                track_number: Some(6),
                genres: vec!["genre".into()],
                playback_type: gsmtc::PlaybackType::Image,
            }),
            source: "player.exe".into(),
        };
        let expected = serde_json::to_value(&source).unwrap();
        let converted = serde_json::to_value(model::SessionModel::from(source)).unwrap();
        assert_eq!(converted, expected);
    }
}
