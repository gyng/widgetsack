//! widgetsack's sensor sources. Each turns something outside (the OS, Home Assistant, an MQTT broker,
//! a web API) into `SensorSample`s, and works only for what some window shows (`Demand`).
//!
//! No Tauri here: the app hands over an `Emit` function and the config folder when it builds the one
//! `Telemetry`, and wraps the functions below in commands (`widgetsack/src/telemetry.rs`).

// Pure helpers of the Windows readers are compiled (and tested) everywhere.
#![cfg_attr(not(windows), allow(dead_code))]

pub mod agenda;
pub mod ai_usage;
pub mod bluetooth;
pub mod cpu_temp;
mod data_use;
pub mod demand;
mod feed;
pub mod ha;
#[cfg(target_os = "macos")]
mod macos_sensors;
pub mod mqtt;
pub mod music;
mod netconn;
pub mod ping;
pub mod poll;
pub mod recyclebin;
pub mod rss;
pub mod samples;
pub mod sensors;
mod shared;
pub mod stocks;
pub mod timings;
pub mod weather;
mod wifi;
#[cfg(windows)]
mod windows_gpu;

use std::collections::HashSet;
use std::ops::Deref;
use std::path::PathBuf;
use std::sync::Arc;

#[cfg(windows)]
pub use netconn::process_names;

use demand::Demand;
use feed::Feed;
use samples::{SampleCache, SensorSample};
use shared::Shared;

/// Delivers one batch to the windows as a `telemetry` event.
pub type Emit = Box<dyn Fn(&[SensorSample], Audience) -> Result<(), String> + Send + Sync>;

/// Which windows a batch is for.
pub enum Audience<'a> {
    Every,
    /// Only these: every batch costs each window it reaches a script to parse and run.
    Windows(&'a [String]),
}

/// Every source's state and what they share. One per app; clones are handles to the same one.
#[derive(Clone)]
pub struct Telemetry(Arc<Sources>);

pub struct Sources {
    pub demand: Demand,
    pub timings: timings::SubsystemTimings,
    pub ha: ha::HaState,
    pub mqtt: mqtt::MqttState,
    pub stocks: stocks::StocksState,
    pub weather: Feed,
    pub rss: Feed,
    pub agenda: Feed,
    ai_usage: SampleCache,
    shared: Shared,
    /// What `poll::run` read last.
    polled: SampleCache,
    /// A usage source may be readable now that was not: try again.
    pub ai_usage_changed: tokio::sync::watch::Sender<()>,
    config_root: Result<PathBuf, String>,
    emit: Emit,
}

impl Deref for Telemetry {
    type Target = Sources;
    fn deref(&self) -> &Sources {
        &self.0
    }
}

impl Telemetry {
    /// `config_root` is the folder that holds `plugins/<source>.json`.
    pub fn new(config_root: Result<PathBuf, String>, emit: Emit) -> Self {
        Telemetry(Arc::new(Sources {
            demand: Demand::default(),
            timings: Default::default(),
            ha: Default::default(),
            mqtt: Default::default(),
            stocks: Default::default(),
            weather: Feed::new("weather"),
            rss: Feed::new("rss"),
            agenda: Feed::new("agenda"),
            ai_usage: Default::default(),
            shared: Default::default(),
            polled: Default::default(),
            ai_usage_changed: Default::default(),
            config_root,
            emit,
        }))
    }

    /// Record what window `label` shows, and return what is already known of the ids it did not show
    /// before: the peer sources stream only what some window wants, and the pollers emit once per
    /// fetch, so a widget that just appeared would otherwise stay blank until its value next changes.
    /// `alive` says whether the window still exists (see `Demand::report`).
    pub fn set_demand(
        &self,
        label: &str,
        ids: HashSet<String>,
        alive: impl FnOnce() -> bool,
    ) -> Vec<SensorSample> {
        let added = self.demand.report(label, ids, alive).unwrap_or_default();
        if added.is_empty() {
            return Vec::new();
        }
        let mut batch = self.ha.primed(&added);
        batch.extend(self.mqtt.primed(&added));
        for feed in [&self.weather, &self.rss, &self.agenda] {
            batch.extend(feed.latest.primed(&added));
        }
        batch.extend(self.stocks.primed(&added));
        batch.extend(self.ai_usage.primed(&added));
        batch.extend(self.shared.primed(&added));
        batch.extend(self.polled.primed(&added));
        batch
    }

    fn emit(&self, batch: &[SensorSample]) {
        self.emit_to(batch, Audience::Every);
    }

    fn emit_to(&self, batch: &[SensorSample], audience: Audience) {
        if let Err(err) = (self.emit)(batch, audience) {
            widgetsack_core::log::error("sensors", "failed to emit telemetry")
                .field("error", err)
                .emit();
        }
    }

    /// Where the source called `name` keeps its settings.
    fn plugin_config(&self, name: &str) -> Result<PathBuf, String> {
        let root = self.config_root.as_ref().map_err(Clone::clone)?;
        Ok(root.join("plugins").join(format!("{name}.json")))
    }
}

/// Create the folder a config is about to be written to.
fn ensure_parent(path: &std::path::Path) -> Result<(), String> {
    match path.parent() {
        Some(parent) => std::fs::create_dir_all(parent).map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

/// Read a config (and, for a sealed one, decrypt it) on the blocking pool: settings and status probes
/// of every window ask for these.
async fn load_blocking<T: Send + 'static>(
    t: &Telemetry,
    load: fn(&Telemetry) -> Result<T, String>,
) -> Result<T, String> {
    let t = t.clone();
    tokio::task::spawn_blocking(move || load(&t))
        .await
        .map_err(|e| e.to_string())?
}
