//! Lyrics of a song, from LRCLIB (https://lrclib.net/docs): free, without an account. Only the Lyrics
//! widget asks, and only after the user turned that on, as it tells the service what they listen to.
//! LRCLIB wants clients to say who they are, to ask one thing at a time, and to wait when told so.

use std::collections::VecDeque;
use std::time::{Duration, Instant};

use reqwest::{StatusCode, Url, header};
use serde::{Deserialize, Serialize};
use widgetsack_core::http_response::{read_json, request_error};

const SERVICE: &str = "https://lrclib.net/api/";
/// A search gives up to 20 songs, each with its lyrics three times over.
const BODY_CAP: usize = 1024 * 1024;
const KEPT: usize = 64;
/// How far the length of a found recording may be off: with more, its times are for another one.
const TOLERANCE_S: f64 = 3.0;

/// Mirrors `Song` in client/src/lib/core/lyrics.ts.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Song {
    artist: String,
    title: String,
    /// '' when not known.
    album: String,
    /// In seconds; 0 when not known.
    duration: f64,
}

/// Mirrors `Lyrics` in client/src/lib/core/lyrics.ts.
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Lyrics {
    /// Lines with their times, in the LRC format. '' for an instrumental.
    synced: String,
    instrumental: bool,
}

/// What LRCLIB knows about a recording.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Found {
    artist_name: String,
    duration: f64,
    instrumental: bool,
    synced_lyrics: Option<String>,
}

/// Locked while a question is open, so that they go out one at a time and every monitor shares an answer.
#[derive(Default)]
pub struct Service(tokio::sync::Mutex<Known>);

#[derive(Default)]
struct Known {
    songs: VecDeque<(Song, Option<Lyrics>)>,
    /// The service asked to be left alone until then.
    wait: Option<Instant>,
}

/// PURE SEAM: the lyrics to use from a recording, if it has any with times.
fn usable(found: Found) -> Option<Lyrics> {
    let synced = found.synced_lyrics.unwrap_or_default();
    (found.instrumental || !synced.trim().is_empty()).then_some(Lyrics {
        instrumental: found.instrumental,
        synced,
    })
}

/// PURE SEAM: a title without what services add to it: "Song - 2011 Remaster", "Song (feat. Other)".
fn plain_title(title: &str) -> &str {
    let lower = title.to_ascii_lowercase();
    let extra = |text: &str| {
        [
            "remaster", "feat", "ft.", "with ", "official", "lyric", "audio", "video", "version",
            "edit", "mix", "live", "mono", "stereo",
        ]
        .iter()
        .any(|word| text.contains(word))
    };
    let cut = [" - ", " (", " ["]
        .iter()
        .filter_map(|mark| lower.find(mark).filter(|&at| extra(&lower[at..])))
        .min();
    title[..cut.unwrap_or(title.len())].trim()
}

/// PURE SEAM: of the recordings a search gave, the one by this artist that is as long as the song.
fn best(found: Vec<Found>, song: &Song) -> Option<Lyrics> {
    // A search also gives covers. Their words may match, but not their times.
    let name = |text: &str| -> String {
        text.to_lowercase()
            .chars()
            .filter(|c| c.is_alphanumeric())
            .collect()
    };
    let artist = name(&song.artist);
    let off = |found: &Found| (found.duration - song.duration).abs();
    found
        .into_iter()
        .filter(|found| {
            let by = name(&found.artist_name);
            !by.is_empty() && (by.contains(&artist) || artist.contains(&by))
        })
        .filter(|found| song.duration > 0.0 && off(found) <= TOLERANCE_S)
        .filter(|found| found.instrumental || found.synced_lyrics.is_some())
        .min_by(|a, b| off(a).total_cmp(&off(b)))
        .and_then(usable)
}

fn exact(song: &Song) -> Result<Url, String> {
    let length = song.duration.round().to_string();
    let mut query = vec![("track_name", &*song.title), ("artist_name", &*song.artist)];
    if !song.album.is_empty() {
        query.push(("album_name", &song.album));
    }
    if (1.0..=3600.0).contains(&song.duration) {
        query.push(("duration", &length));
    }
    Url::parse_with_params(&format!("{SERVICE}get"), query).map_err(|e| e.to_string())
}

fn search(song: &Song) -> Result<Url, String> {
    let query = [
        ("track_name", plain_title(&song.title)),
        ("artist_name", &song.artist),
    ];
    Url::parse_with_params(&format!("{SERVICE}search"), query).map_err(|e| e.to_string())
}

impl Known {
    /// `None`: there is nothing at `url`.
    async fn ask<T: serde::de::DeserializeOwned>(&mut self, url: Url) -> Result<Option<T>, String> {
        let response = client()?.get(url).send().await.map_err(request_error)?;
        let status = response.status();
        if matches!(
            status,
            StatusCode::TOO_MANY_REQUESTS | StatusCode::SERVICE_UNAVAILABLE
        ) {
            let wait = response
                .headers()
                .get(header::RETRY_AFTER)
                .and_then(|value| value.to_str().ok()?.trim().parse().ok())
                .unwrap_or(60_u64);
            self.wait = Some(Instant::now() + Duration::from_secs(wait.clamp(1, 3600)));
        }
        if status == StatusCode::NOT_FOUND {
            return Ok(None);
        }
        if !status.is_success() {
            return Err(format!("lyrics service: HTTP {status}"));
        }
        read_json(response, BODY_CAP).await.map(Some)
    }

    async fn look_up(&mut self, song: &Song) -> Result<Option<Lyrics>, String> {
        if let Some(found) = self.ask::<Found>(exact(song)?).await?.and_then(usable) {
            return Ok(Some(found));
        }
        tokio::time::sleep(Duration::from_millis(300)).await;
        let found: Option<Vec<Found>> = self.ask(search(song)?).await?;
        Ok(best(found.unwrap_or_default(), song))
    }
}

fn client() -> Result<&'static reqwest::Client, String> {
    static CLIENT: std::sync::OnceLock<Result<reqwest::Client, String>> =
        std::sync::OnceLock::new();
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .user_agent(concat!("widgetsack/", env!("CARGO_PKG_VERSION")))
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(12))
                .build()
                .map_err(|e| e.to_string())
        })
        .as_ref()
        .map_err(Clone::clone)
}

/// The lyrics of `song`, or null when there are none with times.
#[tauri::command]
pub async fn song_lyrics(
    service: tauri::State<'_, Service>,
    song: Song,
) -> Result<Option<Lyrics>, String> {
    let mut known = service.0.lock().await;
    if let Some((_, lyrics)) = known.songs.iter().find(|(kept, _)| *kept == song) {
        return Ok(lyrics.clone());
    }
    if known.wait.is_some_and(|until| Instant::now() < until) {
        return Err("The lyrics service is busy".into());
    }
    let lyrics = known.look_up(&song).await?;
    if known.songs.len() >= KEPT {
        known.songs.pop_front();
    }
    known.songs.push_back((song, lyrics.clone()));
    Ok(lyrics)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(title: &str, duration: f64) -> Song {
        Song {
            artist: "The Band".into(),
            title: title.into(),
            album: String::new(),
            duration,
        }
    }
    fn found(artist: &str, duration: f64, synced: Option<&str>) -> Found {
        Found {
            artist_name: artist.into(),
            duration,
            instrumental: false,
            synced_lyrics: synced.map(Into::into),
        }
    }

    #[test]
    fn asks_with_what_is_known() {
        let url = exact(&song("Rock & Roll", 0.0)).unwrap();
        assert_eq!(
            url.as_str(),
            "https://lrclib.net/api/get?track_name=Rock+%26+Roll&artist_name=The+Band"
        );
        let whole = Song {
            album: "LP".into(),
            ..song("A", 200.4)
        };
        assert!(
            exact(&whole)
                .unwrap()
                .as_str()
                .ends_with("&album_name=LP&duration=200")
        );
        assert!(
            search(&song("A - 2011 Remaster", 1.0))
                .unwrap()
                .as_str()
                .contains("track_name=A&")
        );
    }

    #[test]
    fn a_title_loses_what_was_added_to_it() {
        for (title, plain) in [
            ("Song", "Song"),
            ("Song - 2011 Remaster", "Song"),
            ("Song (feat. Other) [Live]", "Song"),
            ("Song (Part Two)", "Song (Part Two)"),
            ("Été (Official Video)", "Été"),
        ] {
            assert_eq!(plain_title(title), plain);
        }
    }

    #[test]
    fn a_search_finds_the_same_recording_only() {
        let lyrics = |text: &str| {
            Some(Lyrics {
                synced: text.into(),
                instrumental: false,
            })
        };
        let all = vec![
            found("Cover Singer", 200.0, Some("cover")),
            found("the band", 260.0, Some("live")),
            found("The Band", 202.0, Some("close")),
            found("The Band feat. X", 201.0, Some("closest")),
            found("The Band", 200.0, None),
            found("", 200.0, Some("nobody")),
        ];
        assert_eq!(best(all.clone(), &song("A", 200.0)), lyrics("closest"));
        assert_eq!(best(all.clone(), &song("A", 400.0)), None);
        assert_eq!(best(all, &song("A", 0.0)), None, "any of them could be it");
    }

    #[test]
    fn a_recording_needs_times_unless_nobody_sings() {
        assert_eq!(usable(found("A", 1.0, None)), None);
        assert_eq!(usable(found("A", 1.0, Some(" \n"))), None);
        let silent: Found =
            serde_json::from_str(r#"{"instrumental":true,"syncedLyrics":null,"id":1}"#).unwrap();
        assert!(usable(silent).unwrap().instrumental);
    }
}
