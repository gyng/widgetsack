//! One reading of one sensor, and a cache of the latest ones. Sources that emit once per fetch (every
//! 15–30 min for some) remember what they emitted here, so a window that opens in between is filled at
//! once instead of staying blank until the next poll.

use std::collections::HashMap;
use std::sync::Mutex;

use serde::Serialize;

/// A single metric value. Mirrors `SensorValue` in `core/telemetry.ts`.
#[derive(Clone, Debug, Serialize)]
#[serde(tag = "kind", content = "value", rename_all = "lowercase")]
pub enum SensorValue {
    Scalar(f64),
    Text(String),
    Series(Vec<f64>),
    Json(serde_json::Value),
}

/// One sample from one sensor. Mirrors `SensorSample` in `core/telemetry.ts`.
#[derive(Clone, Debug, Serialize)]
pub struct SensorSample {
    pub sensor: String,
    pub ts_ms: u64,
    pub value: SensorValue,
}

impl SensorSample {
    pub fn scalar(sensor: impl Into<String>, ts_ms: u64, value: f64) -> Self {
        SensorSample {
            sensor: sensor.into(),
            ts_ms,
            value: SensorValue::Scalar(value),
        }
    }

    pub fn text(sensor: impl Into<String>, ts_ms: u64, value: impl Into<String>) -> Self {
        SensorSample {
            sensor: sensor.into(),
            ts_ms,
            value: SensorValue::Text(value.into()),
        }
    }
}

/// Newest sample per sensor id (including the source's `<prefix>.status`).
#[derive(Default)]
pub struct SampleCache {
    latest: Mutex<HashMap<String, SensorSample>>,
}

impl SampleCache {
    /// Remember each sample as its id's newest value.
    pub fn remember(&self, samples: &[SensorSample]) {
        let mut latest = self.latest.lock().unwrap_or_else(|e| e.into_inner());
        for sample in samples {
            latest.insert(sample.sensor.clone(), sample.clone());
        }
    }

    /// Forget everything (a stopped or reconfigured worker's values are no longer current).
    pub fn clear(&self) {
        self.latest
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clear();
    }

    /// The cached samples a window that just started wanting `added` should receive.
    pub fn primed(&self, added: &[String]) -> Vec<SensorSample> {
        primed_samples(
            &self.latest.lock().unwrap_or_else(|e| e.into_inner()),
            added,
        )
    }

    /// Whether any cached sensor id satisfies `pred`.
    pub fn any(&self, pred: impl Fn(&str) -> bool) -> bool {
        self.latest
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .keys()
            .any(|id| pred(id))
    }
}

/// The cached samples for `added` (all of them for the studio's `*` wildcard). Pure.
pub(crate) fn primed_samples(
    cache: &HashMap<String, SensorSample>,
    added: &[String],
) -> Vec<SensorSample> {
    if added.iter().any(|id| id == "*") {
        return cache.values().cloned().collect();
    }
    added
        .iter()
        .filter_map(|id| cache.get(id).cloned())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scalar_sample_serializes_to_bridge_contract() {
        let sample = SensorSample::scalar("cpu.total", 1_700_000_000_000, 12.5);
        let json = serde_json::to_value(&sample).unwrap();

        assert_eq!(json["sensor"], "cpu.total");
        assert_eq!(json["ts_ms"], 1_700_000_000_000u64);
        assert_eq!(json["value"]["kind"], "scalar");
        assert_eq!(json["value"]["value"], 12.5);
    }

    #[test]
    fn text_sample_serializes_to_bridge_contract() {
        let sample = SensorSample::text("cpu.brand", 1_700_000_000_000, "AMD Ryzen 9 7950X");
        let json = serde_json::to_value(&sample).unwrap();

        assert_eq!(json["sensor"], "cpu.brand");
        assert_eq!(json["value"]["kind"], "text");
        assert_eq!(json["value"]["value"], "AMD Ryzen 9 7950X");
    }

    #[test]
    fn primes_the_newest_value_of_requested_ids_only() {
        let cache = SampleCache::default();
        cache.remember(&[
            SensorSample::text("weather.status", 1, "connecting"),
            SensorSample::scalar("weather.temp", 1, 20.0),
        ]);
        cache.remember(&[
            SensorSample::scalar("weather.temp", 2, 21.5),
            SensorSample::text("weather.status", 2, "connected"),
        ]);
        let primed = cache.primed(&["weather.temp".into(), "weather.status".into()]);
        let v = serde_json::to_value(&primed).unwrap();
        assert_eq!(v[0]["sensor"], "weather.temp");
        assert_eq!(v[0]["ts_ms"], 2);
        assert_eq!(v[1]["sensor"], "weather.status");
        assert_eq!(v[1]["value"]["value"], "connected");
        // Unknown ids prime nothing; the wildcard primes everything cached.
        assert!(cache.primed(&["weather.wind".into()]).is_empty());
        assert_eq!(cache.primed(&["*".into()]).len(), 2);
        assert!(cache.primed(&[]).is_empty());
    }

    #[test]
    fn clear_forgets_and_any_matches_cached_ids() {
        let cache = SampleCache::default();
        cache.remember(&[SensorSample::scalar("stocks.AAPL.price", 1, 1.0)]);
        assert!(cache.any(|id| id.starts_with("stocks.AAPL.")));
        assert!(!cache.any(|id| id.starts_with("stocks.MSFT.")));
        cache.clear();
        assert!(cache.primed(&["*".into()]).is_empty());
        assert!(!cache.any(|_| true));
    }
}
