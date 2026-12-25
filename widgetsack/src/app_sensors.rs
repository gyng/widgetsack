//! What the Volume, Audio switcher and Keep awake widgets show, as sensors, and what other widgets share
//! under a name of the user's (client: core/sharedSensors.ts).

use std::collections::BTreeMap;
use std::time::Duration;

use serde::Deserialize;
use tauri::{AppHandle, Manager};
use widgetsack_core::clock::now_ms;
use widgetsack_telemetry::samples::SensorSample;
use widgetsack_telemetry::{Telemetry, poll};

use crate::{audio, awake};

pub fn start(app: &AppHandle, telemetry: &Telemetry) {
    let sound = poll::run(
        telemetry.clone(),
        "audio.",
        Duration::from_secs(3),
        read_audio,
    );
    tauri::async_runtime::spawn(sound);
    let app = app.clone();
    let awake = poll::run(
        telemetry.clone(),
        "awake.",
        Duration::from_secs(2),
        move || {
            // The plugin that starts this is set up before the state it reads.
            let status = app.try_state::<awake::Awake>().map(|awake| awake.status());
            async move { status.map_or_else(Vec::new, |status| status.samples(now_ms())) }
        },
    );
    tauri::async_runtime::spawn(awake);
}

/// A value from a window.
#[derive(Debug, Deserialize)]
#[serde(untagged)]
pub enum Reading {
    Number(f64),
    Text(String),
}

impl Reading {
    pub fn sample(self, id: String, ts: u64) -> SensorSample {
        match self {
            Reading::Number(value) => SensorSample::scalar(id, ts, value),
            Reading::Text(value) => SensorSample::text(id, ts, value),
        }
    }
}

/// PURE SEAM: a widget may share a few short values, and only as `widget.…`: never in place of another
/// source's sensor.
fn shared(values: BTreeMap<String, Reading>, ts: u64) -> Result<Vec<SensorSample>, String> {
    let named = |id: &str| {
        id.len() <= 48
            && id.strip_prefix("widget.").is_some_and(|name| {
                !name.is_empty()
                    && name
                        .bytes()
                        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_.".contains(&b))
            })
    };
    let short = |value: &Reading| !matches!(value, Reading::Text(text) if text.len() > 1_000);
    if values.len() > 8 || !values.iter().all(|(id, value)| named(id) && short(value)) {
        return Err("a widget can't share that as a sensor".into());
    }
    let samples = values.into_iter().map(|(id, value)| value.sample(id, ts));
    Ok(samples.collect())
}

#[tauri::command]
pub fn share_widget_sensors(
    window: tauri::WebviewWindow,
    telemetry: tauri::State<Telemetry>,
    owner: String,
    values: BTreeMap<String, Reading>,
) -> Result<(), String> {
    if !crate::tray_items::may_add(window.label()) {
        return Err("only widgets on the desktop share sensors".into());
    }
    if owner.len() > 64 {
        return Err("the widget's id is too long".into());
    }
    telemetry.share(window.label(), &owner, shared(values, now_ms())?)
}

async fn read_audio() -> Vec<SensorSample> {
    let volume = audio::get_audio_volume().await;
    let output = match audio::default_audio_output().await {
        Some(id) => audio::list_audio_outputs()
            .await
            .ok()
            .and_then(|all| all.into_iter().find(|device| device.id == id)),
        None => None,
    };
    audio_samples(volume, output.map(|device| device.name), now_ms())
}

/// PURE SEAM: a muted computer keeps its level, as its own volume control does.
fn audio_samples(
    volume: Option<audio::AudioVolume>,
    output: Option<String>,
    ts: u64,
) -> Vec<SensorSample> {
    let mut samples = Vec::new();
    // An output without a volume control has none, rather than the last output's.
    if volume.is_none() {
        samples.push(SensorSample::text("audio.volume", ts, ""));
        samples.push(SensorSample::text("audio.muted", ts, ""));
    }
    if let Some(volume) = volume {
        let percent = (f64::from(volume.level) * 100.0).round();
        samples.push(SensorSample::scalar("audio.volume", ts, percent));
        let muted = f64::from(u8::from(volume.muted));
        samples.push(SensorSample::scalar("audio.muted", ts, muted));
    }
    if let Some(name) = output {
        samples.push(SensorSample::text("audio.output", ts, name));
    }
    samples
}

#[cfg(test)]
mod tests {
    use super::*;
    use widgetsack_telemetry::samples::SensorValue;

    #[test]
    fn a_widget_shares_only_short_values_under_its_own_kind_of_name() {
        let one = |id: &str, value: serde_json::Value| {
            shared(
                serde_json::from_value(serde_json::json!({ id: value })).unwrap(),
                0,
            )
        };
        assert_eq!(one("widget.ci.ms", 12.into()).unwrap().len(), 1);
        assert_eq!(one("widget.ci", "up".into()).unwrap().len(), 1);
        for id in ["cpu.total", "widget.", "widget.A b", "widgets.x"] {
            assert!(one(id, 1.into()).is_err(), "{id}");
        }
        assert!(one("widget.ci", "x".repeat(1_001).into()).is_err());
        let many = (0..9).map(|n| (format!("widget.n{n}"), Reading::Number(0.0)));
        assert!(shared(many.collect(), 0).is_err());
    }

    #[test]
    fn a_computer_without_a_volume_control_still_names_its_output() {
        let volume = audio::AudioVolume {
            level: 0.426,
            muted: true,
        };
        let all = serde_json::to_value(audio_samples(Some(volume), None, 0)).unwrap();
        assert_eq!(all[0]["value"]["value"], 43.0);
        assert_eq!(all[1]["value"]["value"], 1.0);
        let named = audio_samples(None, Some("HDMI".into()), 0);
        // Empty, or they would keep what the last output had.
        for blank in &named[..2] {
            assert!(matches!(&blank.value, SensorValue::Text(text) if text.is_empty()));
        }
        assert_eq!(named[2].sensor, "audio.output");
    }
}
