//! What the Volume, Audio switcher and Keep awake widgets show, as sensors.

use std::time::Duration;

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
        assert_eq!(named.len(), 1);
        assert_eq!(named[0].sensor, "audio.output");
    }
}
