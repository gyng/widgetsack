//! What the sources that poll one web address on an interval share (weather, RSS, agenda): the worker,
//! the last values for windows that open between polls, and the wait for a widget that wants them.

use std::path::Path;
use std::time::Duration;

use serde::{Serialize, de::DeserializeOwned};
use widgetsack_core::clock::now_ms;
use widgetsack_core::integration_task::{IntegrationTask, poll_wait};

use crate::Telemetry;
use crate::samples::{SampleCache, SensorSample};

/// Poll cadence guardrails (seconds). These services update slowly, so the floor is generous.
pub(crate) const MIN_INTERVAL: u64 = 300;
pub(crate) const MAX_INTERVAL: u64 = 21_600;

pub struct Feed {
    /// The source's name: its ids are `<name>.*`, its connection state is `<name>.status`.
    name: &'static str,
    pub(crate) task: IntegrationTask,
    pub(crate) latest: SampleCache,
}

impl Feed {
    pub(crate) fn new(name: &'static str) -> Self {
        Feed {
            name,
            task: IntegrationTask::default(),
            latest: SampleCache::default(),
        }
    }

    pub(crate) fn emit(&self, t: &Telemetry, batch: &[SensorSample]) {
        if !batch.is_empty() {
            self.latest.remember(batch);
            t.emit(batch);
        }
    }

    pub(crate) fn emit_status(&self, t: &Telemetry, status: &str) {
        let id = format!("{}.status", self.name);
        self.emit(t, &[SensorSample::text(id, now_ms(), status)]);
    }

    /// Stop the worker and forget its values.
    pub async fn stop(&self) {
        self.task.stop().await;
        self.latest.clear();
    }
}

/// How a fetch went.
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Outcome {
    Fetched,
    /// The server answered with an error: ask less often.
    Refused,
    /// Nothing usable came back, usually because the computer has only just started or woken up.
    Unreached,
}

/// Why a fetch failed.
#[derive(Debug)]
pub(crate) enum FetchError {
    /// The server answered, but not with something usable: an error status, too much, or not JSON.
    Refused(String),
    /// The connection failed.
    Unreached(String),
}

impl FetchError {
    pub(crate) fn unreached(error: reqwest::Error) -> Self {
        FetchError::Unreached(widgetsack_core::http_response::request_error(error))
    }
}

impl std::fmt::Display for FetchError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let (FetchError::Refused(message) | FetchError::Unreached(message)) = self;
        f.write_str(message)
    }
}

impl Outcome {
    pub(crate) fn of<T>(result: &Result<T, FetchError>) -> Self {
        match result {
            Ok(_) => Outcome::Fetched,
            Err(FetchError::Refused(_)) => Outcome::Refused,
            Err(FetchError::Unreached(_)) => Outcome::Unreached,
        }
    }
}

impl Outcome {
    /// How fetching several addresses went: one that answers is enough.
    pub(crate) fn of_all<T>(results: &[Result<T, FetchError>]) -> Self {
        let outcomes: Vec<_> = results.iter().map(Self::of).collect();
        [Outcome::Fetched, Outcome::Unreached]
            .into_iter()
            .find(|outcome| outcomes.contains(outcome))
            .unwrap_or(Outcome::Refused)
    }
}

/// How soon an unreached server is tried again: 15 s, doubling up to the interval.
pub(crate) fn retry_wait(interval: Duration, fails: u32) -> Duration {
    Duration::from_secs(15)
        .saturating_mul(1 << fails.saturating_sub(1).min(16))
        .min(interval)
}

/// One worker's polling rhythm: `ready` before each fetch, `settle` after it.
pub(crate) struct Poll<'a> {
    t: &'a Telemetry,
    feed: &'a Feed,
    interval: Duration,
    idle: bool,
    fails: u32,
    wait: Duration,
}

impl<'a> Poll<'a> {
    /// A new worker (or a new config) starts without the previous one's values.
    pub(crate) fn new(t: &'a Telemetry, feed: &'a Feed, interval_secs: u64) -> Self {
        feed.latest.clear();
        Poll {
            t,
            feed,
            interval: Duration::from_secs(interval_secs.clamp(MIN_INTERVAL, MAX_INTERVAL)),
            idle: true,
            fails: 0,
            wait: Duration::ZERO,
        }
    }

    /// Wait out the interval, then for as long as no widget wants this source: nothing is fetched
    /// for a value nobody sees.
    pub(crate) async fn ready(&mut self) {
        tokio::time::sleep(self.wait).await;
        let prefix = format!("{}.", self.feed.name);
        let wanted = |demand: &crate::demand::Demand| {
            demand
                .wanted(|id| {
                    id.starts_with(&prefix) && !id.starts_with(crate::weather::PLACE_PREFIX)
                })
                .then_some(())
        };
        if wanted(&self.t.demand).is_none() {
            self.idle = true;
            self.t.demand.until(wanted).await;
        }
        if self.idle {
            self.feed.emit_status(self.t, "connecting");
            self.idle = false;
        }
    }

    /// Schedule the next fetch: at the interval, later when the server refuses, sooner when it could
    /// not be reached.
    pub(crate) fn settle(&mut self, outcome: Outcome) {
        self.fails = match outcome {
            Outcome::Fetched => 0,
            _ => self.fails.saturating_add(1),
        };
        self.wait = match outcome {
            Outcome::Unreached => retry_wait(self.interval, self.fails),
            _ => poll_wait(self.interval, self.fails, Duration::from_secs(MAX_INTERVAL)),
        };
    }
}

/// Read a config that holds no secret. `None` when it was never saved.
pub(crate) fn read_config<T: DeserializeOwned>(path: &Path) -> Result<Option<T>, String> {
    match std::fs::read_to_string(path) {
        Ok(txt) => serde_json::from_str(&txt)
            .map(Some)
            .map_err(|e| e.to_string()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err.to_string()),
    }
}

/// Save a config that holds no secret.
pub(crate) fn write_config<T: Serialize>(path: &Path, config: &T) -> Result<(), String> {
    crate::ensure_parent(path)?;
    let txt = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    widgetsack_core::file_io::atomic_write(path, &txt)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;
    use std::sync::{Arc, Mutex};

    #[tokio::test(start_paused = true)]
    async fn a_feed_waits_for_a_widget_and_backs_off_after_failures() {
        let sent = Arc::new(Mutex::new(Vec::new()));
        let sink = sent.clone();
        let t = Telemetry::new(
            Err("no config".into()),
            Box::new(move |batch, _| {
                sink.lock().unwrap().extend_from_slice(batch);
                Ok(())
            }),
        );
        let demand = |ids: &[&str]| {
            let ids: HashSet<String> = ids.iter().map(|id| id.to_string()).collect();
            t.set_demand("main", ids, || true)
        };
        let feed = Feed::new("weather");
        let mut poll = Poll::new(&t, &feed, 900);
        demand(&["cpu.total"]);
        let day = Duration::from_secs(86_400);
        assert!(tokio::time::timeout(day, poll.ready()).await.is_err());
        assert!(sent.lock().unwrap().is_empty());

        demand(&["weather.temp"]);
        let start = tokio::time::Instant::now();
        poll.ready().await;
        assert!(start.elapsed() < Duration::from_secs(1));
        assert_eq!(sent.lock().unwrap()[0].sensor, "weather.status");

        poll.settle(Outcome::Fetched);
        let start = tokio::time::Instant::now();
        poll.ready().await;
        assert_eq!(start.elapsed().as_secs(), 900);
        poll.settle(Outcome::of(&Err::<(), _>(FetchError::Refused(
            "HTTP 429 Too Many Requests".into(),
        ))));
        let start = tokio::time::Instant::now();
        poll.ready().await;
        assert_eq!(start.elapsed().as_secs(), 1800);
        // Offline at login: tried again within seconds, never less often than the interval.
        poll.settle(Outcome::Fetched);
        for expected in [15, 30, 60, 120, 240, 480, 900, 900] {
            poll.settle(Outcome::of(&Err::<(), _>(FetchError::Unreached(
                "error sending request".into(),
            ))));
            let start = tokio::time::Instant::now();
            poll.ready().await;
            assert_eq!(start.elapsed().as_secs(), expected);
        }
        // "connecting" is said once per idle spell, not before every fetch.
        assert_eq!(sent.lock().unwrap().len(), 1);
    }
}
