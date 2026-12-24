//! Optional MQTT proxy source — a PEER to the Home Assistant source (mqtt.rs ↔ ha.rs), not folded
//! into it: a generic broker has different config (host/port/user/pass/topics) and none of HA's WS
//! handshake. The broker connection + credentials live here, server-side (`plugins/mqtt.json`); the
//! password NEVER crosses the bridge (mirrors `HaStatus`). Topic payloads are forwarded over the
//! EXISTING `telemetry` event as `mqtt.<topic>` samples, so the unchanged frontend hub ingests them
//! like any other sensor. Raw-topic subscription is the primary model; optional HA MQTT Discovery
//! auto-subscribes to discovered state topics and friendly-names them.
//!
//! Outer-ring adapter (like ha.rs): the pure seams (`payload_to_samples`, `parse_discovery`,
//! `topic_to_id`, `is_discovery_config`, `subscription_filters`, `payload_text`,
//! `catalog_insert`) hold the logic and are unit-tested without a broker.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Mutex as StdMutex, MutexGuard};
use std::time::Duration;

use rumqttc::{
    AsyncClient, ClientError, Event, MqttOptions, Packet, QoS, SubscribeFilter, TlsConfiguration,
    Transport,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use widgetsack_core::clock::now_ms;
use widgetsack_core::integration_task::IntegrationTask;
use widgetsack_core::{log, secure_config};

use crate::Telemetry;
use crate::samples::{SensorSample, SensorValue, primed_samples};

/// The conventional HA MQTT discovery topic prefix (`homeassistant/<component>/.../config`).
const DISCOVERY_PREFIX: &str = "homeassistant";

/// rumqttc request-channel depth (client → event loop). Every `subscribe` is one request; the
/// loop below NEVER awaits a send on it (`try_*` only), because the same task drives `poll()` —
/// a blocking send with a full channel would deadlock the loop that drains it.
const REQUEST_CAP: usize = 32;

/// Payloads above this are dropped (not forwarded as text): a camera frame or a firmware blob on a
/// subscribed topic would otherwise be JSON-serialised into every telemetry batch.
const MAX_PAYLOAD_BYTES: usize = 64 * 1024;

/// The largest packet accepted. rumqttc's own limit is 10 KiB and it answers a bigger one by dropping the
/// connection, so a retained `zigbee2mqtt/bridge/devices` would reconnect forever. Large payloads have to
/// arrive for `payload_text` to skip them.
const MAX_INCOMING_PACKET: usize = 16 * 1024 * 1024;

/// The largest packet sent: one subscribe request naming every discovered topic.
const MAX_OUTGOING_PACKET: usize = 1024 * 1024;

/// Upper bound on catalog rows (seen + discovered topics). A `#` subscription on a busy broker can
/// see tens of thousands of distinct topics; the inspector dropdown can't use them and the map
/// would grow without bound. Existing rows still update past the cap; new ones are dropped.
const MAX_CATALOG_ENTRIES: usize = 2000;

fn default_port() -> u16 {
    1883
}

/// Server-side MQTT config. The password stays here + on disk only — never serialized back to the
/// webview (see `MqttStatus`). All optional fields use `#[serde(default)]` so a partial
/// `mqtt.json` parses.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct MqttConfig {
    pub host: String,
    #[serde(default = "default_port")]
    pub port: u16,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub password: String,
    #[serde(default)]
    pub client_id: String,
    #[serde(default)]
    pub topics: Vec<String>,
    /// Use TLS (port is usually 8883).
    #[serde(default)]
    pub tls: bool,
    /// Accept self-signed / invalid TLS certs (implies TLS). Explicit opt-in, mirrors HA.
    #[serde(default)]
    pub insecure: bool,
    /// Consume HA MQTT Discovery (`homeassistant/#`) — auto-subscribe to discovered state topics.
    #[serde(default)]
    pub discovery: bool,
}

/// What the webview may learn — everything EXCEPT the password.
#[derive(Debug, Serialize)]
pub struct MqttStatus {
    pub configured: bool,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub client_id: String,
    pub topics: Vec<String>,
    pub tls: bool,
    pub insecure: bool,
    pub discovery: bool,
}

/// One catalog row (id + optional friendly label/unit) for the inspector dropdown + browser.
#[derive(Clone, Debug, Serialize)]
pub struct MqttCatalogEntry {
    pub id: String, // mqtt.<topic>
    pub topic: String,
    pub label: Option<String>,
    pub unit: Option<String>,
}

/// Managed state: the running client task + a live catalog of seen/discovered topics (read by the
/// `mqtt_catalog` command). The catalog is a plain Mutex map so the command reads it cheaply.
#[derive(Default)]
pub struct MqttState {
    task: IntegrationTask,
    catalog: StdMutex<BTreeMap<String, MqttCatalogEntry>>,
    /// Newest sample per sensor id, so a window that starts binding a topic is primed at once
    /// instead of waiting for the next publish (hours, for a retained door sensor).
    latest: StdMutex<HashMap<String, SensorSample>>,
}

/// Upper bound on cached sensor ids (a JSON payload flattens into one id per key).
const MAX_LATEST_SAMPLES: usize = 4 * MAX_CATALOG_ENTRIES;

/// Remember each sample as its id's newest value; new ids are skipped once `cap` is reached. Pure.
fn remember_samples(
    cache: &mut HashMap<String, SensorSample>,
    samples: &[SensorSample],
    cap: usize,
) {
    for sample in samples {
        if cache.len() < cap || cache.contains_key(&sample.sensor) {
            cache.insert(sample.sensor.clone(), sample.clone());
        }
    }
}

impl MqttState {
    fn latest(&self) -> MutexGuard<'_, HashMap<String, SensorSample>> {
        self.latest.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The cached value of every MQTT id among those a window just started consuming.
    pub(crate) fn primed(&self, added: &[String]) -> Vec<SensorSample> {
        primed_samples(&self.latest(), added)
    }
}

// ---- config I/O (server-side; password never leaves) ----

fn load(t: &Telemetry) -> Result<Option<MqttConfig>, String> {
    secure_config::read(&t.plugin_config("mqtt")?)?
        .map(|txt| serde_json::from_str(&txt).map_err(|e| e.to_string()))
        .transpose()
}

// ---- pure seams (unit-tested, no I/O) ----

/// `mqtt.<topic>` — slashes kept verbatim (matches HA's `ha.<entity_id>` keeping dots).
fn topic_to_id(topic: &str) -> String {
    format!("mqtt.{topic}")
}

/// Whether `topic` is a discovery config topic under the prefix (`<prefix>/.../config`).
fn is_discovery_config(topic: &str) -> bool {
    topic.starts_with(&format!("{DISCOVERY_PREFIX}/")) && topic.ends_with("/config")
}

/// Map an MQTT payload to telemetry samples with a STABLE value-kind per id (the rule ha.rs uses to
/// protect sparkline history — a single id never alternates kind):
///   `mqtt.<topic>`        Text(raw)        — always
///   `mqtt.<topic>.value`  Scalar           — when the payload is a bare number
///   `mqtt.<topic>.json`   Json             — when the payload is a JSON object/array
///   `mqtt.<topic>.<key>`  Scalar/Text      — one-level flatten of a JSON object's primitive fields
fn payload_to_samples(topic: &str, payload: &str, ts_ms: u64) -> Vec<SensorSample> {
    let base = topic_to_id(topic);
    let mut out = vec![SensorSample {
        sensor: base.clone(),
        ts_ms,
        value: SensorValue::Text(payload.to_string()),
    }];
    if let Ok(n) = payload.trim().parse::<f64>() {
        out.push(SensorSample::scalar(format!("{base}.value"), ts_ms, n));
        return out;
    }
    if let Ok(v) = serde_json::from_str::<Value>(payload) {
        if v.is_object() || v.is_array() {
            out.push(SensorSample {
                sensor: format!("{base}.json"),
                ts_ms,
                value: SensorValue::Json(v.clone()),
            });
        }
        if let Some(obj) = v.as_object() {
            for (k, val) in obj {
                let id = format!("{base}.{k}");
                if let Some(n) = val.as_f64() {
                    out.push(SensorSample::scalar(id, ts_ms, n));
                } else if let Some(s) = val.as_str() {
                    out.push(SensorSample {
                        sensor: id,
                        ts_ms,
                        value: SensorValue::Text(s.to_string()),
                    });
                } else if let Some(b) = val.as_bool() {
                    out.push(SensorSample {
                        sensor: id,
                        ts_ms,
                        value: SensorValue::Text(b.to_string()),
                    });
                }
            }
        }
    }
    out
}

/// A discovered HA-MQTT entity (from a retained `<prefix>/<component>/.../config` payload).
#[derive(Clone, Debug, PartialEq)]
struct Discovered {
    state_topic: String,
    name: Option<String>,
    unit: Option<String>,
}

/// Parse a discovery `config` payload. HA uses both full and abbreviated keys; support both:
/// `state_topic`/`stat_t`, `name`, `unit_of_measurement`/`unit_of_meas`. `None` without a state topic.
fn parse_discovery(payload: &str) -> Option<Discovered> {
    let v: Value = serde_json::from_str(payload).ok()?;
    let raw = v["state_topic"].as_str().or_else(|| v["stat_t"].as_str())?;
    // HA's `~` abbreviation: a `~` at the start or end of a topic stands for the base topic.
    let state_topic = match v["~"].as_str() {
        Some(base) if raw.starts_with('~') => format!("{base}{}", &raw[1..]),
        Some(base) if raw.ends_with('~') => format!("{}{base}", &raw[..raw.len() - 1]),
        _ => raw.to_string(),
    };
    let name = v["name"].as_str().map(String::from);
    let unit = v["unit_of_measurement"]
        .as_str()
        .or_else(|| v["unit_of_meas"].as_str())
        .map(String::from);
    Some(Discovered {
        state_topic,
        name,
        unit,
    })
}

/// A concrete (no wildcard) topic that can be seeded into the catalog before any publish arrives.
fn is_concrete_topic(topic: &str) -> bool {
    !topic.contains('+') && !topic.contains('#')
}

/// Whether a topic filter may be sent. rumqttc reports an invalid one exactly like a full request
/// channel, so it would be retried forever and hold back every topic queued with it.
fn usable_filter(filter: &str) -> bool {
    let valid = rumqttc::valid_filter(filter);
    if !valid {
        log::warn("mqtt", "ignored an invalid topic")
            .field("topic", filter)
            .emit();
    }
    valid
}

/// The ONE subscribe request sent on every ConnAck: the configured topics (blank + duplicate
/// entries dropped, and invalid ones, which would fail the whole request) plus the discovery wildcard
/// when enabled. Batched so a 100-topic config is a
/// single request on the bounded channel instead of 100 (which would exceed `REQUEST_CAP`).
fn subscription_filters(topics: &[String], discovery: bool) -> Vec<String> {
    let mut seen: HashSet<&str> = HashSet::new();
    let mut out: Vec<String> = Vec::new();
    for t in topics {
        let t = t.trim();
        if t.is_empty() || !seen.insert(t) {
            continue;
        }
        if usable_filter(t) {
            out.push(t.to_string());
        }
    }
    if discovery {
        let wildcard = format!("{DISCOVERY_PREFIX}/#");
        if seen.insert(wildcard.as_str()) {
            out.push(wildcard.clone());
        }
    }
    out
}

/// The text sample for a payload: `None` (skip the publish) when it is over `MAX_PAYLOAD_BYTES` or
/// not valid UTF-8 (binary — a lossy transcode would be garbage in a Text meter anyway).
fn payload_text(bytes: &[u8]) -> Option<String> {
    if bytes.len() > MAX_PAYLOAD_BYTES {
        return None;
    }
    std::str::from_utf8(bytes).ok().map(str::to_string)
}

/// Insert `entry` under `topic` unless the catalog is at `cap` and the topic is new. `replace`
/// overwrites an existing row (a discovery config brings a friendly label); otherwise an existing row
/// is kept (`or_insert` semantics). Returns whether the row is now present.
fn catalog_insert(
    cat: &mut BTreeMap<String, MqttCatalogEntry>,
    topic: &str,
    entry: MqttCatalogEntry,
    replace: bool,
    cap: usize,
) -> bool {
    if let Some(existing) = cat.get_mut(topic) {
        if replace {
            *existing = entry;
        }
        return true;
    }
    if cat.len() >= cap {
        return false;
    }
    cat.insert(topic.to_string(), entry);
    true
}

/// Queue a subscribe for `topic` without ever awaiting the request channel (see `REQUEST_CAP`):
/// `true` on success; `false` if the channel is full (the caller keeps the topic pending and
/// retries after the next `poll()` drains a request).
fn try_subscribe_many(client: &AsyncClient, topics: &[String]) -> bool {
    if topics.is_empty() {
        return true;
    }
    let filters = topics
        .iter()
        .map(|t| SubscribeFilter::new(t.clone(), QoS::AtMostOnce));
    match client.try_subscribe_many(filters) {
        Ok(()) => true,
        Err(ClientError::TryRequest(_)) => false,
        Err(err) => {
            log::warn("mqtt", "subscribe rejected")
                .field("error", err)
                .field("count", topics.len())
                .emit();
            true // invalid filters: nothing to retry
        }
    }
}

// ---- telemetry emission ----

/// Surface the connection state to widgets as an `mqtt.status` text sample (a Text meter bound to
/// `mqtt.status` shows it) — mirrors ha.rs's single-status-transport design.
/// Remembered in `MqttState::latest` (like ha.rs's status) so a window that mounts later is primed
/// with it — status is only emitted on transitions.
fn emit_status(t: &Telemetry, status: &str) {
    let sample = status_sample(status, now_ms());
    remember_status(&mut t.mqtt.latest(), &sample);
    t.emit(&[sample]);
}

fn status_sample(status: &str, ts_ms: u64) -> SensorSample {
    SensorSample {
        sensor: "mqtt.status".to_string(),
        ts_ms,
        value: SensorValue::Text(status.to_string()),
    }
}

/// Cache the connection status. Unlike topic samples it is never subject to the catalog cap — a
/// broker with thousands of topics must still prime the status. Pure.
fn remember_status(cache: &mut HashMap<String, SensorSample>, sample: &SensorSample) {
    cache.insert(sample.sensor.clone(), sample.clone());
}

// ---- connection task ----

/// The client ID to connect with. A broker drops the older of two connections with the same ID, so a
/// blank one gets a suffix that differs between copies of the app. It stays the same until the app
/// quits, so a reconnect replaces its own old connection.
fn client_id(configured: &str) -> String {
    use std::hash::{BuildHasher, RandomState};
    static SUFFIX: std::sync::LazyLock<u32> =
        std::sync::LazyLock::new(|| RandomState::new().hash_one(std::process::id()) as u32);
    if configured.is_empty() {
        format!("widgetsack-{:08x}", *SUFFIX)
    } else {
        configured.to_string()
    }
}

/// Reconnecting MQTT client loop. rumqttc's EventLoop reconnects on the next `poll()` after a
/// drop, so the loop simply keeps polling; on each ConnAck it (re)subscribes (subscriptions are
/// per-connection). Runs until the task is aborted by `disconnect`.
async fn run(t: Telemetry, cfg: MqttConfig) {
    // A new connection (or broker) starts without old values.
    t.mqtt.latest().clear();
    let catalog = &t.mqtt.catalog;
    // Seed the catalog with concrete configured topics so the dropdown lists them immediately.
    if let Ok(mut cat) = catalog.lock() {
        for t in cfg.topics.iter().filter(|t| is_concrete_topic(t)) {
            cat.entry(t.clone()).or_insert_with(|| MqttCatalogEntry {
                id: topic_to_id(t),
                topic: t.clone(),
                label: None,
                unit: None,
            });
        }
    }

    let mut opts = MqttOptions::new(client_id(&cfg.client_id), &cfg.host, cfg.port);
    opts.set_max_packet_size(MAX_INCOMING_PACKET, MAX_OUTGOING_PACKET);
    opts.set_keep_alive(Duration::from_secs(30));
    opts.set_clean_session(true);
    if !cfg.username.is_empty() {
        opts.set_credentials(cfg.username.clone(), cfg.password.clone());
    }
    if cfg.tls || cfg.insecure {
        let tls = if cfg.insecure {
            // Mirror ha.rs's self-signed path exactly: drop BOTH cert + hostname verification.
            match native_tls::TlsConnector::builder()
                .danger_accept_invalid_certs(true)
                .danger_accept_invalid_hostnames(true)
                .build()
            {
                Ok(c) => TlsConfiguration::NativeConnector(c),
                Err(err) => {
                    log::warn("mqtt", "tls connector failed; using the default connector")
                        .field("error", err)
                        .emit();
                    TlsConfiguration::Native
                }
            }
        } else {
            TlsConfiguration::Native
        };
        opts.set_transport(Transport::tls_with_config(tls));
    }

    let (client, mut eventloop) = AsyncClient::new(opts, REQUEST_CAP);
    emit_status(&t, "connecting");

    // Subscriptions are queued with `try_subscribe_many` — never an awaited `subscribe` — because
    // THIS task also drives `eventloop.poll()`, the only thing that drains the request channel.
    // Anything that doesn't fit (a retained-discovery burst of hundreds of configs) waits in
    // `pending` and is flushed after each poll; `subscribed` dedupes discovered state topics.
    let configured = subscription_filters(&cfg.topics, cfg.discovery);
    let mut pending: Vec<String> = Vec::new();
    let mut subscribed: HashSet<String> = HashSet::new();
    let mut dropped_payloads: u64 = 0;

    loop {
        match eventloop.poll().await {
            Ok(Event::Incoming(Packet::ConnAck(_))) => {
                emit_status(&t, "connected");
                // Subscriptions are per-connection: re-queue everything (configured + discovered).
                subscribed.clear();
                pending.clear();
                pending.extend(configured.iter().cloned());
            }
            Ok(Event::Incoming(Packet::Publish(p))) => {
                let Some(payload) = payload_text(&p.payload) else {
                    dropped_payloads += 1;
                    if dropped_payloads.is_power_of_two() {
                        log::warn("mqtt", "dropped oversized or non-UTF-8 payload")
                            .field("topic", &p.topic)
                            .field("bytes", p.payload.len())
                            .field("dropped_total", dropped_payloads)
                            .emit();
                    }
                    continue;
                };
                // Discovery config: register + subscribe to the entity's state topic (don't emit it).
                if cfg.discovery && is_discovery_config(&p.topic) {
                    if let Some(d) =
                        parse_discovery(&payload).filter(|d| usable_filter(&d.state_topic))
                    {
                        if !subscribed.contains(&d.state_topic) && !pending.contains(&d.state_topic)
                        {
                            pending.push(d.state_topic.clone());
                        }
                        if let Ok(mut cat) = catalog.lock() {
                            catalog_insert(
                                &mut cat,
                                &d.state_topic,
                                MqttCatalogEntry {
                                    id: topic_to_id(&d.state_topic),
                                    topic: d.state_topic.clone(),
                                    label: d.name,
                                    unit: d.unit,
                                },
                                true,
                                MAX_CATALOG_ENTRIES,
                            );
                        }
                    }
                } else {
                    // Record the seen topic (keeps a discovered entry's friendly label if already set).
                    if let Ok(mut cat) = catalog.lock() {
                        catalog_insert(
                            &mut cat,
                            &p.topic,
                            MqttCatalogEntry {
                                id: topic_to_id(&p.topic),
                                topic: p.topic.clone(),
                                label: None,
                                unit: None,
                            },
                            false,
                            MAX_CATALOG_ENTRIES,
                        );
                    }
                    // A busy `#` subscription publishes many times a second: only what some window
                    // wants crosses the bridge, the rest is cached for priming.
                    let samples = payload_to_samples(&p.topic, &payload, now_ms());
                    remember_samples(&mut t.mqtt.latest(), &samples, MAX_LATEST_SAMPLES);
                    let batch: Vec<SensorSample> = samples
                        .into_iter()
                        .filter(|sample| t.demand.wanted(|id| id == sample.sensor))
                        .collect();
                    if !batch.is_empty() {
                        t.emit(&batch);
                    }
                }
            }
            Ok(_) => {}
            Err(err) => {
                emit_status(&t, "error");
                log::warn("mqtt", "client error; reconnecting")
                    .field("error", err)
                    .emit();
                // poll() reconnects on the next call; back off so a hard-down broker isn't hammered.
                tokio::time::sleep(Duration::from_secs(3)).await;
                continue;
            }
        }
        // Flush queued subscriptions as ONE request; on a full channel keep them for the next pass
        // (the poll above will have drained at least one request by then).
        if !pending.is_empty() && try_subscribe_many(&client, &pending) {
            subscribed.extend(pending.drain(..));
        }
    }
}

// ---- what the app calls ----

/// Persist `plugins/mqtt.json`, sealed. A blank `password` keeps the saved one for the same broker
/// (write-only over the bridge, like HA's token; see `password_fallback`).
pub fn save(t: &Telemetry, mut cfg: MqttConfig) -> Result<(), String> {
    let path = t.plugin_config("mqtt")?;
    crate::ensure_parent(&path)?;
    cfg.password = password_to_save(&cfg, || load(t))?;
    let txt = serde_json::to_string_pretty(&cfg).map_err(|e| e.to_string())?;
    secure_config::write(&path, &txt)
}

/// The password to store with `cfg`. Only a user name is ever sent with one, so without a user name
/// there is nothing to keep, and the saved config need not even be readable.
fn password_to_save(
    cfg: &MqttConfig,
    saved: impl FnOnce() -> Result<Option<MqttConfig>, String>,
) -> Result<String, String> {
    if cfg.username.is_empty() {
        return Ok(String::new());
    }
    if !cfg.password.is_empty() {
        return Ok(cfg.password.clone());
    }
    password_fallback(
        saved()?.as_ref(),
        &cfg.host,
        cfg.port,
        cfg.tls,
        cfg.insecure,
    )
}

/// The password a BLANK incoming password stands for: the saved one, but only for the saved broker
/// (same host + port) with no security downgrade (TLS dropped, or certificate checks newly
/// skipped) — so editing the host can't ship the old broker's password to a new one (mirrors
/// `llm::key_fallback_allowed`). `Ok("")` when nothing is saved. Pure.
fn password_fallback(
    saved: Option<&MqttConfig>,
    host: &str,
    port: u16,
    tls: bool,
    insecure: bool,
) -> Result<String, String> {
    let Some(saved) = saved.filter(|c| !c.password.is_empty()) else {
        return Ok(String::new());
    };
    let same_broker = saved.host.trim().eq_ignore_ascii_case(host.trim()) && saved.port == port;
    // `insecure` implies TLS (see `MqttConfig::insecure`).
    let dropped_tls = (saved.tls || saved.insecure) && !(tls || insecure);
    let downgraded = dropped_tls || (insecure && !saved.insecure);
    if same_broker && !downgraded {
        Ok(saved.password.clone())
    } else {
        Err("enter the password again to use a different broker or a less secure connection".into())
    }
}

/// The non-secret config (everything except the password).
pub async fn status(t: &Telemetry) -> Result<MqttStatus, String> {
    match crate::load_blocking(t, load).await? {
        Some(cfg) => Ok(MqttStatus {
            configured: true,
            host: cfg.host,
            port: cfg.port,
            username: cfg.username,
            client_id: cfg.client_id,
            topics: cfg.topics,
            tls: cfg.tls,
            insecure: cfg.insecure,
            discovery: cfg.discovery,
        }),
        None => Ok(MqttStatus {
            configured: false,
            host: String::new(),
            port: default_port(),
            username: String::new(),
            client_id: String::new(),
            topics: Vec::new(),
            tls: false,
            insecure: false,
            discovery: false,
        }),
    }
}

/// Start the MQTT client iff configured and not already running, or replace it with `restart`.
pub async fn connect(t: &Telemetry, restart: bool) -> Result<(), String> {
    let make = || {
        let cfg = load(t)?.filter(|cfg| !cfg.host.is_empty());
        Ok(cfg.map(|cfg| run(t.clone(), cfg)))
    };
    t.mqtt.task.start(restart, make).await
}

/// Stop the MQTT client (if any).
pub async fn disconnect(t: &Telemetry) {
    if t.mqtt.task.stop().await {
        emit_status(t, "disconnected");
    }
}

/// The catalog of seen + discovered topics (id + friendly label + unit) for the inspector dropdown.
pub fn catalog(t: &Telemetry) -> Result<Vec<MqttCatalogEntry>, String> {
    let cat = t.mqtt.catalog.lock().map_err(|e| e.to_string())?;
    Ok(cat.values().cloned().collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn latest_cache_is_bounded_and_primes_only_requested_ids() {
        let mut cache = HashMap::new();
        remember_samples(&mut cache, &payload_to_samples("door", "open", 1), 1);
        remember_samples(&mut cache, &payload_to_samples("temp", "21.5", 2), 1);
        // At the cap: the known id updates, new ids are not cached.
        remember_samples(&mut cache, &payload_to_samples("door", "closed", 3), 1);
        assert_eq!(cache.len(), 1);
        assert_eq!(
            serde_json::to_value(&cache["mqtt.door"]).unwrap()["value"]["value"],
            "closed"
        );
        let primed = primed_samples(&cache, &["mqtt.door".into(), "mqtt.temp".into()]);
        assert_eq!(primed.len(), 1);
        assert_eq!(primed[0].sensor, "mqtt.door");
        assert_eq!(primed_samples(&cache, &["*".into()]).len(), 1);
        assert!(primed_samples(&cache, &[]).is_empty());
    }

    #[test]
    fn status_is_cached_for_priming_even_past_the_topic_cap() {
        let mut cache = HashMap::new();
        remember_samples(&mut cache, &payload_to_samples("door", "open", 1), 1);
        remember_status(&mut cache, &status_sample("connecting", 2));
        remember_status(&mut cache, &status_sample("connected", 3));
        let primed = primed_samples(&cache, &["mqtt.status".into()]);
        assert_eq!(primed.len(), 1);
        assert_eq!(
            serde_json::to_value(&primed[0]).unwrap()["value"]["value"],
            "connected"
        );
    }

    #[test]
    fn topic_id_keeps_slashes() {
        assert_eq!(topic_to_id("zigbee2mqtt/sensor"), "mqtt.zigbee2mqtt/sensor");
    }

    #[test]
    fn payload_text_always_plus_scalar_for_numbers() {
        let s = payload_to_samples("t/a", "42.5", 7);
        assert_eq!(s.len(), 2);
        assert_eq!(s[0].sensor, "mqtt.t/a");
        let v0 = serde_json::to_value(&s[0]).unwrap();
        assert_eq!(v0["value"]["kind"], "text"); // base id is ALWAYS text (stable kind)
        let v1 = serde_json::to_value(&s[1]).unwrap();
        assert_eq!(s[1].sensor, "mqtt.t/a.value");
        assert_eq!(v1["value"]["kind"], "scalar");
        assert_eq!(v1["value"]["value"], 42.5);
    }

    #[test]
    fn payload_plain_text_emits_only_base() {
        let s = payload_to_samples("t/a", "online", 0);
        assert_eq!(s.len(), 1);
        let v = serde_json::to_value(&s[0]).unwrap();
        assert_eq!(v["value"]["kind"], "text");
        assert_eq!(v["value"]["value"], "online");
    }

    #[test]
    fn payload_json_emits_json_and_flattens_primitives() {
        let s = payload_to_samples("t/dev", r#"{"temp":21.4,"name":"x","on":true}"#, 0);
        let ids: Vec<&str> = s.iter().map(|x| x.sensor.as_str()).collect();
        assert!(ids.contains(&"mqtt.t/dev")); // raw text base
        assert!(ids.contains(&"mqtt.t/dev.json")); // full json
        assert!(ids.contains(&"mqtt.t/dev.temp")); // numeric field → scalar
        assert!(ids.contains(&"mqtt.t/dev.name")); // string field → text
        assert!(ids.contains(&"mqtt.t/dev.on")); // bool field → text
        let temp = s.iter().find(|x| x.sensor == "mqtt.t/dev.temp").unwrap();
        assert_eq!(
            serde_json::to_value(temp).unwrap()["value"]["kind"],
            "scalar"
        );
    }

    #[test]
    fn discovery_config_topic_detection() {
        assert!(is_discovery_config("homeassistant/sensor/x/config"));
        assert!(!is_discovery_config("homeassistant/sensor/x/state"));
        assert!(!is_discovery_config("zigbee2mqtt/x/config")); // wrong prefix
    }

    #[test]
    fn parse_discovery_expands_the_base_topic_abbreviation() {
        let start = parse_discovery(r#"{"~":"tasmota/plug","stat_t":"~/state"}"#).unwrap();
        assert_eq!(start.state_topic, "tasmota/plug/state");
        let end = parse_discovery(r#"{"~":"plug","stat_t":"stat/~"}"#).unwrap();
        assert_eq!(end.state_topic, "stat/plug");
        let none = parse_discovery(r#"{"stat_t":"~/state"}"#).unwrap();
        assert_eq!(none.state_topic, "~/state");
    }

    #[test]
    fn parse_discovery_full_and_abbreviated_keys() {
        let full = parse_discovery(
            r#"{"name":"Temp","state_topic":"home/temp","unit_of_measurement":"°C"}"#,
        )
        .unwrap();
        assert_eq!(full.state_topic, "home/temp");
        assert_eq!(full.name.as_deref(), Some("Temp"));
        assert_eq!(full.unit.as_deref(), Some("°C"));

        let abbr = parse_discovery(r#"{"stat_t":"home/t","unit_of_meas":"%"}"#).unwrap();
        assert_eq!(abbr.state_topic, "home/t");
        assert_eq!(abbr.unit.as_deref(), Some("%"));

        // No state topic → not usable.
        assert!(parse_discovery(r#"{"name":"x"}"#).is_none());
    }

    #[test]
    fn status_never_serializes_a_password() {
        let v = serde_json::to_value(MqttStatus {
            configured: true,
            host: "broker".to_string(),
            port: 8883,
            client_id: "test-client".into(),
            username: "u".to_string(),
            topics: vec!["a/b".to_string()],
            tls: true,
            insecure: false,
            discovery: true,
        })
        .unwrap();
        assert!(v.get("password").is_none());
        assert_eq!(v["host"], "broker");
        assert_eq!(v["port"], 8883);
        assert_eq!(v["discovery"], true);
    }

    #[test]
    fn config_defaults_keep_a_minimal_json_valid() {
        let cfg: MqttConfig = serde_json::from_str(r#"{ "host": "broker" }"#).unwrap();
        assert_eq!(cfg.port, 1883); // default_port
        assert!(!cfg.tls);
        assert!(!cfg.discovery);
        assert!(cfg.topics.is_empty());
    }

    #[test]
    fn a_blank_password_reuses_the_saved_one_only_for_the_saved_broker() {
        let saved: MqttConfig = serde_json::from_str(
            r#"{ "host": "Broker.lan", "port": 8883, "password": "pw", "tls": true }"#,
        )
        .unwrap();
        // Same broker (host case / whitespace aside) and no security downgrade → saved password.
        assert_eq!(
            password_fallback(Some(&saved), " broker.lan ", 8883, true, false).unwrap(),
            "pw"
        );
        // A different host or port, dropping TLS, or newly skipping cert checks needs it re-entered.
        for (host, port, tls, insecure) in [
            ("evil.example", 8883, true, false),
            ("broker.lan", 1883, true, false),
            ("broker.lan", 8883, false, false),
            ("broker.lan", 8883, true, true),
        ] {
            let err = password_fallback(Some(&saved), host, port, tls, insecure).unwrap_err();
            assert!(err.contains("password"), "{err}");
        }
        // Nothing saved → nothing to fall back to, never an error.
        assert_eq!(
            password_fallback(None, "x", 1883, false, false).unwrap(),
            ""
        );
    }

    #[test]
    fn concrete_topic_excludes_wildcards() {
        assert!(is_concrete_topic("a/b/c"));
        assert!(!is_concrete_topic("a/+/c"));
        assert!(!is_concrete_topic("a/#"));
    }

    #[test]
    fn discovered_value_kind_is_stable_when_json_then_text() {
        // A topic that sends JSON then a bare string keeps base id as text both times.
        let a = payload_to_samples("t", r#"{"x":1}"#, 0);
        let b = payload_to_samples("t", "idle", 0);
        let kind = |s: &SensorSample| serde_json::to_value(s).unwrap()["value"]["kind"].clone();
        assert_eq!(kind(&a[0]), json!("text"));
        assert_eq!(kind(&b[0]), json!("text"));
    }

    #[test]
    fn subscription_filters_dedupe_trim_and_add_the_discovery_wildcard() {
        let topics = vec![
            "a/b".to_string(),
            " a/b ".to_string(),
            String::new(),
            "c/#".to_string(),
        ];
        assert_eq!(subscription_filters(&topics, false), vec!["a/b", "c/#"]);
        assert_eq!(
            subscription_filters(&topics, true),
            vec!["a/b", "c/#", "homeassistant/#"]
        );
        // A config that already lists the wildcard doesn't get it twice.
        let with = vec!["homeassistant/#".to_string()];
        assert_eq!(subscription_filters(&with, true), vec!["homeassistant/#"]);
        // More topics than the request channel holds still collapse to one batched request.
        let many: Vec<String> = (0..100).map(|i| format!("t/{i}")).collect();
        assert_eq!(subscription_filters(&many, false).len(), 100);
    }

    #[test]
    fn an_invalid_topic_does_not_hold_back_the_others() {
        let topics = ["zigbee2mqtt#", "a/b", "foo/+bar", "c/+/d"].map(String::from);
        assert_eq!(subscription_filters(&topics, false), vec!["a/b", "c/+/d"]);
        assert!(!usable_filter(""));
        // What is left is accepted by the client.
        let (client, _events) = AsyncClient::new(MqttOptions::new("t", "x", 1883), 1);
        assert!(try_subscribe_many(
            &client,
            &subscription_filters(&topics, true)
        ));
    }

    #[test]
    fn a_blank_client_id_is_told_apart_but_stays_the_same_across_reconnects() {
        assert_eq!(client_id("desk"), "desk");
        let id = client_id("");
        assert!(id.starts_with("widgetsack-"));
        // MQTT 3.1 brokers may refuse more than 23 characters.
        assert_eq!(id.len(), 19);
        assert_eq!(id, client_id(""));
    }

    #[tokio::test]
    async fn a_retained_message_over_the_librarys_limit_keeps_the_connection() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let broker = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut buf = [0u8; 256];
            let _ = stream.read(&mut buf).await.unwrap();
            // CONNACK, then a 100,000-byte PUBLISH on "big", then a small one on "ok".
            let mut out = vec![0x20, 2, 0, 0, 0x30, 0xa5, 0x8d, 0x06];
            out.extend([0, 3]);
            out.extend(b"big");
            out.extend(vec![b'x'; 100_000]);
            out.extend([0x30, 5, 0, 2, b'o', b'k', b'1']);
            stream.write_all(&out).await.unwrap();
            std::future::pending::<()>().await;
        });
        let sent = std::sync::Arc::new(StdMutex::new(Vec::new()));
        let sink = sent.clone();
        let t = Telemetry::new(
            Err("no config".into()),
            Box::new(move |batch, _| {
                sink.lock().unwrap().extend_from_slice(batch);
                Ok(())
            }),
        );
        t.set_demand("main", HashSet::from(["mqtt.ok".to_string()]), || true);
        let cfg: MqttConfig =
            serde_json::from_str(&format!(r#"{{"host":"127.0.0.1","port":{port}}}"#)).unwrap();
        let _ = tokio::time::timeout(Duration::from_secs(2), async {
            let running = run(t.clone(), cfg);
            tokio::pin!(running);
            while !sent.lock().unwrap().iter().any(|s| s.sensor == "mqtt.ok") {
                let _ = tokio::time::timeout(Duration::from_millis(10), &mut running).await;
            }
        })
        .await;
        broker.abort();
        assert!(sent.lock().unwrap().iter().any(|s| s.sensor == "mqtt.ok"));
    }

    #[test]
    fn saving_without_a_user_name_needs_no_old_password() {
        let cfg = |host: &str, user: &str, password: &str| -> MqttConfig {
            serde_json::from_value(
                serde_json::json!({"host": host, "username": user, "password": password}),
            )
            .unwrap()
        };
        let saved = || Ok(Some(cfg("old", "me", "old-test-value")));
        let unreadable = || Err("cannot open the saved config".to_string());
        assert_eq!(password_to_save(&cfg("new", "", ""), saved).unwrap(), "");
        assert_eq!(
            password_to_save(&cfg("new", "", ""), unreadable).unwrap(),
            ""
        );
        // With a user name the saved password is kept, or asked for again; never dropped silently.
        assert_eq!(
            password_to_save(&cfg("old", "me", ""), saved).unwrap(),
            "old-test-value"
        );
        assert!(password_to_save(&cfg("new", "me", ""), saved).is_err());
        assert!(password_to_save(&cfg("old", "me", ""), unreadable).is_err());
        assert_eq!(
            password_to_save(&cfg("new", "me", "x"), saved).unwrap(),
            "x"
        );
    }

    #[test]
    fn payload_text_caps_size_and_requires_utf8() {
        assert_eq!(payload_text(b"21.5").as_deref(), Some("21.5"));
        assert_eq!(payload_text(b"").as_deref(), Some(""));
        // Exactly the cap is fine; one byte over is dropped.
        assert!(payload_text(&vec![b'x'; MAX_PAYLOAD_BYTES]).is_some());
        assert!(payload_text(&vec![b'x'; MAX_PAYLOAD_BYTES + 1]).is_none());
        // Binary (invalid UTF-8) is dropped rather than lossily transcoded.
        assert!(payload_text(&[0xff, 0xfe, 0x00]).is_none());
    }

    #[test]
    fn catalog_insert_bounds_new_rows_but_still_updates_existing() {
        let entry = |topic: &str, label: Option<&str>| MqttCatalogEntry {
            id: topic_to_id(topic),
            topic: topic.to_string(),
            label: label.map(String::from),
            unit: None,
        };
        let mut cat = BTreeMap::new();
        assert!(catalog_insert(&mut cat, "a", entry("a", None), false, 2));
        assert!(catalog_insert(&mut cat, "b", entry("b", None), false, 2));
        // At the cap: a NEW topic is refused…
        assert!(!catalog_insert(&mut cat, "c", entry("c", None), false, 2));
        assert_eq!(cat.len(), 2);
        // …an existing one is kept (or_insert: label not clobbered by a plain publish)…
        assert!(catalog_insert(
            &mut cat,
            "a",
            entry("a", Some("x")),
            false,
            2
        ));
        assert_eq!(cat["a"].label, None);
        // …and a discovery config (replace) still applies its friendly label.
        assert!(catalog_insert(
            &mut cat,
            "a",
            entry("a", Some("Temp")),
            true,
            2
        ));
        assert_eq!(cat["a"].label.as_deref(), Some("Temp"));
    }
}
