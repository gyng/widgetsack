//! How much of a Claude or Codex plan is used, as `ai.<source>.session` and `ai.<source>.week` (percent).
//! The app does the reading, which involves the CLIs' own sign-ins (command/ai_usage.rs); this decides
//! when, and what it is called. Nothing is read until something shows one of these ids by name: the
//! studio's `*` does not count, or opening Studio would use an account nobody asked about.

use std::future::Future;
use std::time::Duration;

use serde_json::Value;
use widgetsack_core::clock::now_ms;
use widgetsack_core::log;

use crate::Telemetry;
use crate::demand::DemandMap;
use crate::samples::SensorSample;

pub const SOURCES: [&str; 2] = ["claude", "codex"];
const PERIODS: [&str; 2] = ["session", "week"];
/// The time left counts down between two readings.
const MINUTE: Duration = Duration::from_secs(60);
/// In minutes, the same as the AI Usage widget's default. The providers limit how often they may be asked.
const READ_EVERY: u32 = 15;

fn asked(active: &DemandMap, source: &str) -> bool {
    let prefix = format!("ai.{source}.");
    active.values().flatten().any(|id| id.starts_with(&prefix))
}

/// The first quota of each period in a version 1 usage snapshot, the one for the whole account, and the
/// seconds until it starts again.
fn samples(source: &str, usage: &Value, now: u64) -> Vec<SensorSample> {
    let metrics = usage["metrics"].as_array().map_or(&[][..], Vec::as_slice);
    let mut samples = Vec::new();
    for period in PERIODS {
        let Some(quota) = metrics
            .iter()
            .find(|m| m["kind"] == "quota" && m["period"] == period)
        else {
            continue;
        };
        let id = format!("ai.{source}.{period}");
        if let Some(reset) = reset_ms(quota) {
            let left = ((reset - now as f64) / 1000.0).max(0.0).floor();
            samples.push(SensorSample::scalar(format!("{id}.left"), now, left));
        }
        if let Some(used) = quota["used"].as_f64() {
            samples.push(SensorSample::scalar(id, now, used));
        }
    }
    samples
}

fn reset_ms(quota: &Value) -> Option<f64> {
    quota["resetsAt"]
        .as_f64()
        .or_else(|| unix_ms(quota["resetIso"].as_str()?))
}

/// `2026-10-21T01:00:00.123+00:00`, or with a `Z`, as Unix milliseconds.
fn unix_ms(iso: &str) -> Option<f64> {
    let number = |from: usize, to: usize| iso.get(from..to)?.parse::<i64>().ok();
    let (year, month, day) = (number(0, 4)?, number(5, 7)?, number(8, 10)?);
    let time = number(11, 13)? * 3600 + number(14, 16)? * 60 + number(17, 19)?;
    let zone = iso
        .get(19..)?
        .trim_start_matches(|c: char| c == '.' || c.is_ascii_digit());
    let offset = match zone.split_at_checked(1)? {
        ("Z", _) => 0,
        (sign @ ("+" | "-"), rest) => {
            let (hours, minutes) = rest.split_once(':')?;
            let seconds = hours.parse::<i64>().ok()? * 3600 + minutes.parse::<i64>().ok()? * 60;
            if sign == "+" { seconds } else { -seconds }
        }
        _ => return None,
    };
    // Days since 1970, counting years from March so that a leap day comes last.
    let (y, m) = if month > 2 {
        (year, month - 3)
    } else {
        (year - 1, month + 9)
    };
    let days = y * 365 + y / 4 - y / 100 + y / 400 + (m * 153 + 2) / 5 + day - 1 - 719_468;
    Some(((days * 86_400 + time - offset) * 1000) as f64)
}

/// Reads one source for as long as the app runs.
pub async fn run<F, R>(t: Telemetry, source: &'static str, read: F)
where
    F: Fn(&'static str) -> R,
    R: Future<Output = Result<Value, String>>,
{
    loop {
        t.demand
            .until(|demand| demand.read(|map, _| asked(map, source)).then_some(()))
            .await;
        // Registered before reading, so a change meanwhile is not missed.
        let changed = t.ai_usage_changed.notified();
        tokio::pin!(changed);
        changed.as_mut().enable();
        let usage = read(source).await;
        if let Err(err) = &usage {
            log::info("ai-usage", "no usage for the sensors")
                .field("provider", source)
                .field("error", err)
                .emit();
        }
        let wait = async {
            for _ in 0..READ_EVERY {
                if let Ok(usage) = &usage {
                    let batch = samples(source, usage, now_ms());
                    t.ai_usage.remember(&batch);
                    t.emit(&batch);
                }
                tokio::time::sleep(MINUTE).await;
            }
        };
        tokio::select! {
            () = wait => {}
            () = changed => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::demand::demand_map;
    use serde_json::json;

    #[test]
    fn only_a_sensor_shown_by_name_uses_the_account() {
        let map = demand_map(&[
            ("studio", &["*", "cpu.total"]),
            ("main", &["ai.codex.week"]),
        ]);
        assert!(asked(&map, "codex"));
        assert!(!asked(&map, "claude"));
    }

    #[test]
    fn the_accounts_own_quota_of_each_period_becomes_a_sensor() {
        let usage = json!({ "metrics": [
            { "kind": "tokens", "period": "week", "used": 9 },
            { "kind": "quota", "period": "week", "used": 41.5 },
            { "kind": "quota", "period": "week", "used": 3 }
        ]});
        let found = serde_json::to_value(samples("claude", &usage, 7)).unwrap();
        assert_eq!(
            found,
            json!([{ "sensor": "ai.claude.week", "ts_ms": 7, "value": { "kind": "scalar", "value": 41.5 } }])
        );
        assert!(samples("claude", &json!({}), 7).is_empty());
    }

    #[test]
    fn the_time_left_is_read_from_either_form_of_reset() {
        let at = 1_792_544_400_000.0; // 2026-10-21 01:00 UTC
        for iso in [
            "2026-10-21T01:00:00Z",
            "2026-10-21T01:00:00.123456+00:00",
            "2026-10-21T10:00:00+09:00",
        ] {
            assert_eq!(unix_ms(iso), Some(at), "{iso}");
        }
        assert_eq!(unix_ms("2024-02-29T00:00:00Z"), Some(1_709_164_800_000.0));
        assert_eq!(unix_ms("soon"), None);
        assert_eq!(unix_ms("2026-10-21T01:00:00"), None);
        let usage = json!({ "metrics": [
            { "kind": "quota", "period": "session", "used": 5, "resetsAt": 61_000.0 }
        ]});
        let found = serde_json::to_value(samples("codex", &usage, 1_000)).unwrap();
        assert_eq!(found[0]["sensor"], "ai.codex.session.left");
        assert_eq!(found[0]["value"]["value"], 60.0);
    }

    #[tokio::test(start_paused = true)]
    async fn a_change_of_permission_is_tried_at_once() {
        let (tell, mut told) = tokio::sync::mpsc::unbounded_channel();
        let t = Telemetry::new(Err("none".into()), Box::new(|_, _| Ok(())));
        let worker = tokio::spawn(run(t.clone(), "claude", move |_| {
            let _ = tell.send(tokio::time::Instant::now());
            async { Err("not allowed".to_string()) }
        }));
        t.set_demand("main", ["ai.claude.week".to_string()].into(), || true);
        let first = told.recv().await.unwrap();
        tokio::time::sleep(Duration::from_secs(1)).await;
        t.ai_usage_changed.notify_waiters();
        assert_eq!(told.recv().await.unwrap() - first, Duration::from_secs(1));
        worker.abort();
    }

    #[tokio::test(start_paused = true)]
    async fn it_reads_when_asked_and_a_later_window_gets_the_last_value() {
        let (tell, mut told) = tokio::sync::mpsc::unbounded_channel();
        let emit = Box::new(move |batch: &[SensorSample], _: crate::Audience| {
            let _ = tell.send(batch.len());
            Ok(())
        });
        let t = Telemetry::new(Err("none".into()), emit);
        let usage = json!({ "metrics": [{ "kind": "quota", "period": "session", "used": 5 }] });
        let worker = tokio::spawn(run(t.clone(), "codex", move |_| {
            let usage = usage.clone();
            async move { Ok(usage) }
        }));
        let ids = || ["ai.codex.session".to_string()].into();
        assert!(t.set_demand("main", ids(), || true).is_empty());
        assert_eq!(told.recv().await, Some(1));
        assert_eq!(t.set_demand("menubar-text", ids(), || true).len(), 1);
        worker.abort();
    }
}
