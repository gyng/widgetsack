//! Media-session events in the app's own types, and the platform source that produces them. The
//! source is the Windows media-session manager (media_windows.rs) or the macOS players
//! (media_macos.rs); elsewhere there is none and the now-playing pipeline simply stays empty.

use std::fmt;
use std::sync::Arc;

use serde::ser::SerializeStruct;
use serde::{Serialize, Serializer};

use crate::media_model::SessionModel;

#[cfg(target_os = "macos")]
pub use crate::media_macos::{connect, run};
#[cfg(windows)]
pub use crate::media_windows::{connect, run};
#[cfg(not(any(windows, target_os = "macos")))]
pub use no_source::{connect, run};

#[cfg(not(any(windows, target_os = "macos")))]
mod no_source {
    use tokio::sync::mpsc;

    use crate::event::NpSessionEvent;

    /// Uninhabited: there is no source to run, which the types below make unreachable.
    pub enum SessionSource {}

    pub async fn connect() -> Option<SessionSource> {
        widgetsack_core::log::info("startup", "no media-session source on this platform").emit();
        None
    }

    pub async fn run(
        _app: tauri::AppHandle,
        source: SessionSource,
        _tx: mpsc::Sender<NpSessionEvent>,
    ) {
        match source {}
    }
}

#[derive(Clone)]
pub struct ImageWrapper {
    pub content_type: String,
    pub data: Vec<u8>,
    /// Content hash of `data`, computed once at construction (`art::art_hash`). Drives the cover's
    /// bridge URL (`art::art_url`) and its registry key, so identical covers (same album across
    /// tracks) map to the same URL — a browser cache hit and a stable crossfade `artKey`.
    pub hash: u64,
}

impl ImageWrapper {
    pub fn new(content_type: String, data: Vec<u8>) -> Self {
        let hash = crate::art::art_hash(&data);
        ImageWrapper {
            content_type,
            data,
            hash,
        }
    }
}

// The cover bytes DO NOT cross the JSON bridge — that's the whole point of `art.rs`. Instead of
// serde_json rendering `data: Vec<u8>` as a multi-MB array of decimal numbers, an `ImageWrapper`
// serializes to a compact descriptor the frontend (`stores.ts` `ThumbnailInfo`) reads: `url` points
// the `<img>` at the custom `art` scheme handler, `bytes` is the retained byte count surfaced in the
// studio Diagnostics panel. Keep this in lockstep with `ThumbnailInfo` (AGENTS.md §5).
impl Serialize for ImageWrapper {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut state = serializer.serialize_struct("ImageWrapper", 3)?;
        state.serialize_field("content_type", &self.content_type)?;
        state.serialize_field("url", &crate::art::art_url(self.hash))?;
        state.serialize_field("bytes", &self.data.len())?;
        state.end()
    }
}

impl fmt::Debug for ImageWrapper {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        write!(
            f,
            "ImageWrapper {{ content_type: {}, data: u8[{}] }}",
            self.content_type,
            self.data.len()
        )
    }
}

// The cover art is held behind an `Arc` so carrying it forward across model/timeline updates
// (state.rs `updater`) and emitting it are pointer copies, not memcpy of the (hundreds-of-KB) bytes.
// `Arc<ImageWrapper>` serializes identically to `ImageWrapper` (serde `rc` feature) — the bridge JSON
// is unchanged, so the TS mirror in stores.ts needs no change.
#[derive(Clone, Debug, Serialize)]
pub enum SessionUpdateEventWrapper {
    Model(SessionModel),
    Media(SessionModel, Option<Arc<ImageWrapper>>),
}

#[derive(Clone, Debug, Serialize)]
pub enum ManagerEventWrapper {
    SessionCreated { session_id: usize, source: String },
    SessionRemoved { session_id: usize },
    CurrentSessionChanged { session_id: Option<usize> },
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn image_wrapper_serializes_as_url_and_bytes_not_raw_data() {
        let data = vec![0x89u8, 0x50, 0x4E, 0x47, 1, 2, 3];
        let wrapper = ImageWrapper::new("image/png".to_string(), data.clone());
        let value = serde_json::to_value(&wrapper).expect("serialize");

        assert_eq!(value["content_type"], "image/png");
        assert_eq!(value["bytes"], data.len() as u64);
        // The whole point: the encoded bytes must NOT cross the JSON bridge.
        assert!(
            value.get("data").is_none(),
            "raw cover bytes must not be serialized"
        );
        // The url is the content-hash scheme URL the webview's <img> fetches.
        assert_eq!(
            value["url"],
            crate::art::art_url(crate::art::art_hash(&data))
        );
    }
}
