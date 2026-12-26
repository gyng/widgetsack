//! Optional weather source — a PEER to stocks.rs / mqtt.rs / ha.rs. A server-side reqwest poller hits
//! Open-Meteo's keyless forecast API for the configured location on an interval and forwards the
//! current conditions over the EXISTING `telemetry` event as `weather.*` samples, so the unchanged
//! frontend hub ingests them like any other sensor (the Weather meter binds them via a sensors map).
//!
//! Provider: <https://open-meteo.com> — free, no API key, no signup, generous limits, and CORS-open
//! (but the fetch still lives server-side because the webview CSP blocks external HTTP). No secrets
//! cross the bridge; `WeatherStatus` is fully non-secret.
//!
//! Outer-ring adapter: the pure seams (`open_meteo_url`, `weather_to_samples`) hold the logic and are
//! unit-tested without network.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use widgetsack_core::clock::now_ms;

use crate::Telemetry;
use crate::feed::{
    FetchError, MAX_INTERVAL, MIN_INTERVAL, Outcome, Poll, read_config, retry_wait, write_config,
};
use crate::samples::SensorSample;

fn default_interval() -> u64 {
    900 // 15 min
}
fn default_unit() -> String {
    "celsius".to_string()
}

/// Server-side weather config (`plugins/weather.json`). Open-Meteo is keyless, so nothing is secret.
/// `#[serde(default)]` everywhere so a partial file parses.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct WeatherConfig {
    #[serde(default)]
    pub latitude: f64,
    #[serde(default)]
    pub longitude: f64,
    /// "celsius" | "fahrenheit" — the temperature unit; wind follows (km/h vs mph).
    #[serde(default = "default_unit")]
    pub unit: String,
    #[serde(default = "default_interval")]
    pub poll_interval_secs: u64,
}

/// What the webview learns about the config (all non-secret). camelCase on the wire.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeatherStatus {
    pub configured: bool,
    pub latitude: f64,
    pub longitude: f64,
    pub unit: String,
    pub poll_seconds: u64,
}

// ---- config I/O (server-side) ----

fn load(t: &Telemetry) -> Result<WeatherConfig, String> {
    let saved = read_config(&t.plugin_config("weather")?)?;
    Ok(saved.unwrap_or_else(|| WeatherConfig {
        latitude: 0.0,
        longitude: 0.0,
        unit: default_unit(),
        poll_interval_secs: default_interval(),
    }))
}

/// A location is usable if it isn't the (0,0) null-island default. Pure.
fn has_location(cfg: &WeatherConfig) -> bool {
    cfg.latitude != 0.0 || cfg.longitude != 0.0
}

// ---- pure seams (unit-tested, no I/O) ----

/// The Open-Meteo forecast URL for `lat`/`lon`. `unit` is "fahrenheit" (→ °F + mph wind) or anything
/// else (→ °C + km/h wind). Requests the current conditions + today's high/low.
fn open_meteo_url(lat: f64, lon: f64, unit: &str) -> String {
    let fahrenheit = unit.eq_ignore_ascii_case("fahrenheit");
    let temp_unit = if fahrenheit { "fahrenheit" } else { "celsius" };
    let wind_unit = if fahrenheit { "mph" } else { "kmh" };
    format!(
        "https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}\
         &current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m,uv_index\
         &daily=temperature_2m_max,temperature_2m_min,weather_code,sunrise,sunset&temperature_unit={temp_unit}\
         &wind_speed_unit={wind_unit}&timezone=auto&forecast_days={FORECAST_DAYS}"
    )
}

/// Days requested from Open-Meteo, and the most `weather.day.N.*` ids ever emitted — a longer
/// (misbehaving or proxied) response must not mint unbounded sensor ids.
const FORECAST_DAYS: usize = 7;

/// The Open-Meteo AIR-QUALITY endpoint (a separate host from the forecast API, keyless too). Requests
/// the current European + US AQI and the PM particulates.
fn air_quality_url(lat: f64, lon: f64) -> String {
    format!(
        "https://air-quality-api.open-meteo.com/v1/air-quality?latitude={lat}&longitude={lon}\
         &current=european_aqi,us_aqi,pm2_5,pm10&timezone=auto"
    )
}

/// Map an Open-Meteo air-quality body to `weather.air.*` samples (European AQI is the headline; US AQI
/// + PM2.5/PM10 ride along). Pure: the caller does the fetch. Missing fields are skipped.
fn air_to_samples(body: &Value, ts_ms: u64) -> Vec<SensorSample> {
    let cur = &body["current"];
    if cur.is_null() {
        return Vec::new();
    }
    let mut out = Vec::new();
    let mut scalar = |id: &str, v: Option<f64>| {
        if let Some(n) = v.filter(|n| n.is_finite()) {
            out.push(SensorSample::scalar(id.to_string(), ts_ms, n));
        }
    };
    scalar("weather.air.aqi", cur["european_aqi"].as_f64());
    scalar("weather.air.us_aqi", cur["us_aqi"].as_f64());
    scalar("weather.air.pm25", cur["pm2_5"].as_f64());
    scalar("weather.air.pm10", cur["pm10"].as_f64());
    out
}

/// Map an Open-Meteo forecast JSON body to `weather.*` telemetry samples. Pure: the caller does the
/// fetch. `unit_letter` ('C'/'F') rides along as `weather.unit` (Text) so the meter can label temps and
/// pick the wind unit. A field that's missing/non-finite is simply skipped (no fabricated value). An
/// unparseable body yields an empty Vec.
fn weather_to_samples(body: &Value, unit_letter: &str, ts_ms: u64) -> Vec<SensorSample> {
    let cur = &body["current"];
    if cur.is_null() {
        return Vec::new();
    }
    let mut out = vec![SensorSample::text("weather.unit", ts_ms, unit_letter)];
    let mut scalar = |id: &str, v: Option<f64>| {
        if let Some(n) = v.filter(|n| n.is_finite()) {
            out.push(SensorSample::scalar(id.to_string(), ts_ms, n));
        }
    };
    scalar("weather.temp", cur["temperature_2m"].as_f64());
    scalar("weather.apparent", cur["apparent_temperature"].as_f64());
    scalar("weather.humidity", cur["relative_humidity_2m"].as_f64());
    scalar("weather.wind", cur["wind_speed_10m"].as_f64());
    scalar("weather.uv", cur["uv_index"].as_f64());
    scalar("weather.code", cur["weather_code"].as_f64());
    scalar("weather.is_day", cur["is_day"].as_f64());
    scalar(
        "weather.high",
        body["daily"]["temperature_2m_max"][0].as_f64(),
    );
    scalar(
        "weather.low",
        body["daily"]["temperature_2m_min"][0].as_f64(),
    );
    // Multi-day forecast: weather.day.N.{high,low,code} for each day Open-Meteo returned (day 0 = today,
    // duplicating weather.high/low which are kept for back-compat). A short array just yields fewer days;
    // a long one is capped at the FORECAST_DAYS requested.
    let highs = body["daily"]["temperature_2m_max"].as_array();
    let lows = body["daily"]["temperature_2m_min"].as_array();
    let codes = body["daily"]["weather_code"].as_array();
    let days = highs.map_or(0, Vec::len).min(FORECAST_DAYS);
    for i in 0..days {
        let at = |arr: Option<&Vec<Value>>| arr.and_then(|a| a.get(i)).and_then(Value::as_f64);
        scalar(&format!("weather.day.{i}.high"), at(highs));
        scalar(&format!("weather.day.{i}.low"), at(lows));
        scalar(&format!("weather.day.{i}.code"), at(codes));
    }
    // Today's sunrise/sunset as the location-local ISO strings Open-Meteo returns (timezone=auto), e.g.
    // "2026-06-14T05:12" — the Sun/Moon widget slices the HH:mm. Text, since they're wall-clock times.
    // (After the `scalar` closure's last use above, so `out` is free to borrow again.)
    if let Some(s) = body["daily"]["sunrise"][0].as_str() {
        out.push(SensorSample::text("weather.sun.rise", ts_ms, s));
    }
    if let Some(s) = body["daily"]["sunset"][0].as_str() {
        out.push(SensorSample::text("weather.sun.set", ts_ms, s));
    }
    out
}

/// The single-character unit letter the meter shows ('F' for fahrenheit, else 'C'). Pure.
fn unit_letter(unit: &str) -> &'static str {
    if unit.eq_ignore_ascii_case("fahrenheit") {
        "F"
    } else {
        "C"
    }
}

/// A place the user can pick instead of typing coordinates.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Place {
    pub name: String,
    /// Region and country, to tell places of one name apart.
    pub area: String,
    pub latitude: f64,
    pub longitude: f64,
}

fn places_url(query: &str) -> Result<reqwest::Url, String> {
    reqwest::Url::parse_with_params(
        "https://geocoding-api.open-meteo.com/v1/search?count=8&language=en&format=json",
        [("name", query)],
    )
    .map_err(|e| e.to_string())
}

/// The usable places in a geocoding answer. No match has no `results` at all.
fn places_from(body: &Value) -> Vec<Place> {
    let results = body["results"].as_array().map_or(&[][..], Vec::as_slice);
    results
        .iter()
        .filter_map(|r| {
            let parts = [r["admin1"].as_str(), r["country"].as_str()];
            Some(Place {
                name: r["name"].as_str()?.to_string(),
                area: parts.into_iter().flatten().collect::<Vec<_>>().join(", "),
                latitude: r["latitude"].as_f64()?,
                longitude: r["longitude"].as_f64()?,
            })
        })
        .collect()
}

// ---- connection / poll task ----

fn http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())
}

async fn fetch_forecast(client: &reqwest::Client, url: &str) -> Result<Value, FetchError> {
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(FetchError::unreached)?;
    if !resp.status().is_success() {
        return Err(FetchError::Refused(format!("HTTP {}", resp.status())));
    }
    let body = widgetsack_core::http_response::read_body(resp, 8 * 1024 * 1024)
        .await
        .map_err(FetchError::Unreached)?;
    serde_json::from_slice(&body).map_err(|e| FetchError::Refused(e.to_string()))
}

/// Poll the configured location and the places of single widgets. Runs until stopped.
async fn run(t: Telemetry, cfg: WeatherConfig) {
    tokio::join!(run_location(&t, &cfg), run_places(&t, &cfg));
}

/// Ids of a place that one widget shows: `weather.at.<key>.<field>`, with the fields of `weather.*`.
pub(crate) const PLACE_PREFIX: &str = "weather.at.";
/// The most places polled at once.
const MAX_PLACES: usize = 8;

/// A place's latitude and longitude in hundredths of a degree, written `5151_-13` in its ids.
/// MIRRORS `placeKey` in client/src/lib/core/weatherPlace.ts.
type PlaceKey = (i32, i32);

/// The place an id belongs to. Pure.
fn place_of(id: &str) -> Option<PlaceKey> {
    let (key, _) = id.strip_prefix(PLACE_PREFIX)?.split_once('.')?;
    let (lat, lon) = key.split_once('_')?;
    let (lat, lon) = (lat.parse().ok()?, lon.parse().ok()?);
    ((-9_000..=9_000).contains(&lat) && (-18_000..=18_000).contains(&lon)).then_some((lat, lon))
}

/// The places on show, in a steady order.
fn places_shown(demand: &crate::demand::Demand) -> Vec<PlaceKey> {
    let shown: std::collections::BTreeSet<_> = demand.read(|windows, _| {
        let ids = windows.values().flatten();
        ids.filter_map(|id| place_of(id)).collect()
    });
    shown.into_iter().take(MAX_PLACES).collect()
}

/// The same samples under the ids of one place. Pure.
fn at_place((lat, lon): PlaceKey, mut samples: Vec<SensorSample>) -> Vec<SensorSample> {
    for sample in &mut samples {
        if let Some(field) = sample.sensor.strip_prefix("weather.") {
            sample.sensor = format!("{PLACE_PREFIX}{lat}_{lon}.{field}");
        }
    }
    samples
}

async fn run_places(t: &Telemetry, cfg: &WeatherConfig) {
    let Ok(client) = http_client() else { return };
    let interval = Duration::from_secs(cfg.poll_interval_secs.clamp(MIN_INTERVAL, MAX_INTERVAL));
    // When each place is due again, and how often in a row it failed.
    let mut due: std::collections::HashMap<PlaceKey, (tokio::time::Instant, u32)> =
        Default::default();
    loop {
        let shown = t
            .demand
            .until(|demand| Some(places_shown(demand)).filter(|places| !places.is_empty()))
            .await;
        for &key in &shown {
            let (at, fails) = due
                .get(&key)
                .copied()
                .unwrap_or_else(|| (tokio::time::Instant::now(), 0));
            if at > tokio::time::Instant::now() {
                continue;
            }
            let read = fetch_place(t, &client, cfg, key).await;
            let fails = if read == Outcome::Fetched {
                0
            } else {
                fails + 1
            };
            let wait = if read == Outcome::Unreached {
                retry_wait(interval, fails)
            } else {
                interval
            };
            due.insert(key, (tokio::time::Instant::now() + wait, fails));
        }
        let next = shown
            .iter()
            .filter_map(|key| due.get(key))
            .map(|d| d.0)
            .min();
        let next = next.unwrap_or_else(tokio::time::Instant::now);
        tokio::select! {
            () = tokio::time::sleep_until(next) => {}
            () = t.demand.until(|demand| (places_shown(demand) != shown).then_some(())) => {}
        }
    }
}

async fn fetch_place(
    t: &Telemetry,
    client: &reqwest::Client,
    cfg: &WeatherConfig,
    key: PlaceKey,
) -> Outcome {
    let emit = |samples| t.weather.emit(t, &at_place(key, samples));
    let status = |status| emit(vec![SensorSample::text("weather.status", now_ms(), status)]);
    let (lat, lon) = (f64::from(key.0) / 100.0, f64::from(key.1) / 100.0);
    status("connecting");
    let forecast = fetch_forecast(client, &open_meteo_url(lat, lon, &cfg.unit)).await;
    let outcome = Outcome::of(&forecast);
    match forecast {
        Ok(json) => {
            emit(weather_to_samples(&json, unit_letter(&cfg.unit), now_ms()));
            status("connected");
            // As for the location: air quality is another service, and may fail on its own.
            if let Ok(air) = fetch_forecast(client, &air_quality_url(lat, lon)).await {
                emit(air_to_samples(&air, now_ms()));
            }
        }
        Err(err) => {
            eprintln!("weather: place: fetch {err}");
            status("error");
        }
    }
    outcome
}

/// Poll the configured location while a Weather widget is mounted.
async fn run_location(t: &Telemetry, cfg: &WeatherConfig) {
    let feed = &t.weather;
    let mut poll = Poll::new(t, feed, cfg.poll_interval_secs);
    if !has_location(cfg) {
        return std::future::pending().await; // a saved location restarts the worker
    }
    let client = match http_client() {
        Ok(c) => c,
        Err(err) => {
            eprintln!("weather: client build failed: {err}");
            feed.emit_status(t, "error");
            return;
        }
    };
    let url = open_meteo_url(cfg.latitude, cfg.longitude, &cfg.unit);
    let air_url = air_quality_url(cfg.latitude, cfg.longitude);
    let letter = unit_letter(&cfg.unit);
    loop {
        poll.ready().await;
        let forecast = fetch_forecast(&client, &url).await;
        poll.settle(Outcome::of(&forecast));
        match forecast {
            Ok(json) => {
                {
                    // Time the CPU work (parse + emit) only — the fetch above is network wait.
                    let _t = t.timings.start("plugin.weather");
                    feed.emit(t, &weather_to_samples(&json, letter, now_ms()));
                }
                feed.emit_status(t, "connected");
                // Air quality is a SEPARATE Open-Meteo endpoint — best-effort, so a failure here never
                // affects the (already-emitted) forecast.
                if let Ok(air) = fetch_forecast(&client, &air_url).await {
                    let _t = t.timings.start("plugin.weather");
                    feed.emit(t, &air_to_samples(&air, now_ms()));
                }
            }
            Err(err) => {
                eprintln!("weather: fetch {err}");
                feed.emit_status(t, "error");
            }
        }
    }
}

// ---- what the app calls ----

/// Persist `plugins/weather.json`.
pub fn save(
    t: &Telemetry,
    latitude: f64,
    longitude: f64,
    unit: String,
    poll_seconds: u64,
) -> Result<(), String> {
    let cfg = WeatherConfig {
        latitude,
        longitude,
        unit: if unit.is_empty() {
            default_unit()
        } else {
            unit
        },
        poll_interval_secs: poll_seconds.clamp(MIN_INTERVAL, MAX_INTERVAL),
    };
    write_config(&t.plugin_config("weather")?, &cfg)
}

/// The (non-secret) config.
pub async fn status(t: &Telemetry) -> Result<WeatherStatus, String> {
    let cfg = crate::load_blocking(t, load).await?;
    Ok(WeatherStatus {
        configured: has_location(&cfg),
        latitude: cfg.latitude,
        longitude: cfg.longitude,
        unit: cfg.unit,
        poll_seconds: cfg.poll_interval_secs,
    })
}

/// Places called `query`, looked up only when the user asks.
pub async fn find_places(query: &str) -> Result<Vec<Place>, String> {
    let query = query.trim();
    if query.is_empty() {
        return Ok(Vec::new());
    }
    match fetch_forecast(&http_client()?, places_url(query)?.as_str()).await {
        Ok(body) => Ok(places_from(&body)),
        Err(FetchError::Refused(e) | FetchError::Unreached(e)) => Err(e),
    }
}

/// Start the poll task if not already running, or replace it with `restart`.
pub async fn connect(t: &Telemetry, restart: bool) -> Result<(), String> {
    let make = || load(t).map(|cfg| Some(run(t.clone(), cfg)));
    t.weather.task.start(restart, make).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn url_picks_units_and_carries_coords() {
        let c = open_meteo_url(51.5, -0.12, "celsius");
        assert!(c.contains("latitude=51.5"));
        assert!(c.contains("longitude=-0.12"));
        assert!(c.contains("temperature_unit=celsius"));
        assert!(c.contains("wind_speed_unit=kmh"));
        // Multi-day forecast: a week of daily highs/lows + codes.
        assert!(c.contains("forecast_days=7"));
        assert!(c.contains("weather_code"));
        let f = open_meteo_url(40.0, -74.0, "Fahrenheit");
        assert!(f.contains("temperature_unit=fahrenheit"));
        assert!(f.contains("wind_speed_unit=mph"));
    }

    #[test]
    fn unit_letter_maps_f_else_c() {
        assert_eq!(unit_letter("fahrenheit"), "F");
        assert_eq!(unit_letter("FAHRENHEIT"), "F");
        assert_eq!(unit_letter("celsius"), "C");
        assert_eq!(unit_letter(""), "C");
    }

    #[test]
    fn has_location_rejects_null_island() {
        let at = |la: f64, lo: f64| WeatherConfig {
            latitude: la,
            longitude: lo,
            unit: "celsius".into(),
            poll_interval_secs: 900,
        };
        assert!(!has_location(&at(0.0, 0.0)));
        assert!(has_location(&at(51.5, 0.0)));
        assert!(has_location(&at(0.0, -0.12)));
    }

    fn sample_body() -> Value {
        json!({
            "current": {
                "temperature_2m": 12.3,
                "relative_humidity_2m": 80,
                "apparent_temperature": 10.1,
                "is_day": 1,
                "weather_code": 3,
                "wind_speed_10m": 14.2,
                "uv_index": 4.6
            },
            "daily": {
                "temperature_2m_max": [15.0, 17.0, 12.0],
                "temperature_2m_min": [8.0, 9.0, 5.0],
                "weather_code": [3, 61, 0],
                "sunrise": ["2026-06-14T05:12", "2026-06-15T05:11", "2026-06-16T05:11"],
                "sunset": ["2026-06-14T21:30", "2026-06-15T21:31", "2026-06-16T21:31"]
            }
        })
    }

    fn find<'a>(s: &'a [SensorSample], id: &str) -> Option<&'a SensorSample> {
        s.iter().find(|x| x.sensor == id)
    }

    #[test]
    fn body_maps_to_current_plus_highlow_plus_unit() {
        let s = weather_to_samples(&sample_body(), "C", 7);
        let v = |id: &str| {
            serde_json::to_value(find(&s, id).unwrap()).unwrap()["value"]["value"].clone()
        };
        assert_eq!(v("weather.temp"), 12.3);
        assert_eq!(v("weather.humidity"), 80.0);
        assert_eq!(v("weather.apparent"), 10.1);
        assert_eq!(v("weather.wind"), 14.2);
        assert_eq!(v("weather.uv"), 4.6);
        assert_eq!(v("weather.code"), 3.0);
        assert_eq!(v("weather.is_day"), 1.0);
        assert_eq!(v("weather.high"), 15.0);
        assert_eq!(v("weather.low"), 8.0);
        assert_eq!(v("weather.unit"), "C");
    }

    #[test]
    fn daily_arrays_become_per_day_forecast_samples() {
        let s = weather_to_samples(&sample_body(), "C", 0);
        let v = |id: &str| {
            serde_json::to_value(find(&s, id).unwrap()).unwrap()["value"]["value"].clone()
        };
        // Day 0 mirrors today's high/low and carries the code.
        assert_eq!(v("weather.day.0.high"), 15.0);
        assert_eq!(v("weather.day.0.low"), 8.0);
        assert_eq!(v("weather.day.0.code"), 3.0);
        // Subsequent days come straight from the arrays.
        assert_eq!(v("weather.day.1.high"), 17.0);
        assert_eq!(v("weather.day.2.low"), 5.0);
        assert_eq!(v("weather.day.1.code"), 61.0);
        // Only as many days as the arrays provided (3 here) are emitted.
        assert!(find(&s, "weather.day.3.high").is_none());
    }

    #[test]
    fn forecast_days_are_capped_at_the_seven_requested() {
        let temps: Vec<f64> = (0..30).map(f64::from).collect();
        let body = json!({
            "current": { "temperature_2m": 9.0 },
            "daily": { "temperature_2m_max": temps, "temperature_2m_min": temps, "weather_code": temps }
        });
        let s = weather_to_samples(&body, "C", 0);
        assert!(find(&s, "weather.day.6.high").is_some());
        assert!(
            !s.iter()
                .any(|sample| sample.sensor.starts_with("weather.day.7."))
        );
    }

    #[test]
    fn places_are_looked_up_by_name_and_told_apart_by_area() {
        let url = places_url("São Paulo & more").unwrap();
        assert!(url.as_str().contains("name=S%C3%A3o+Paulo+%26+more"));

        let body = json!({ "results": [
            { "name": "Berlin", "admin1": "New Hampshire", "country": "United States",
              "latitude": 44.5, "longitude": -71.2 },
            { "name": "Singapore", "country": "Singapore", "latitude": 1.3, "longitude": 103.9 },
            { "name": "Nowhere" }
        ] });
        let found = places_from(&body);
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].area, "New Hampshire, United States");
        assert_eq!(found[1].area, "Singapore");
        assert_eq!(places_from(&json!({ "generationtime_ms": 0.2 })), []);
    }

    #[test]
    fn air_quality_url_and_samples() {
        let u = air_quality_url(51.5, -0.12);
        assert!(u.contains("air-quality-api.open-meteo.com"));
        assert!(u.contains("european_aqi"));
        assert!(u.contains("latitude=51.5"));

        let body =
            json!({ "current": { "european_aqi": 34, "us_aqi": 51, "pm2_5": 8.2, "pm10": 14.0 } });
        let s = air_to_samples(&body, 9);
        let v = |id: &str| {
            serde_json::to_value(find(&s, id).unwrap()).unwrap()["value"]["value"].clone()
        };
        assert_eq!(v("weather.air.aqi"), 34.0);
        assert_eq!(v("weather.air.us_aqi"), 51.0);
        assert_eq!(v("weather.air.pm25"), 8.2);
        assert_eq!(v("weather.air.pm10"), 14.0);
        // An empty body yields nothing (no fabricated zeros).
        assert!(air_to_samples(&json!({}), 0).is_empty());
    }

    #[test]
    fn sunrise_and_sunset_ride_along_as_text() {
        let s = weather_to_samples(&sample_body(), "C", 0);
        let v = |id: &str| {
            serde_json::to_value(find(&s, id).unwrap()).unwrap()["value"]["value"].clone()
        };
        assert_eq!(v("weather.sun.rise"), "2026-06-14T05:12");
        assert_eq!(v("weather.sun.set"), "2026-06-14T21:30");
    }

    #[test]
    fn missing_fields_are_skipped_not_fabricated() {
        let body = json!({ "current": { "temperature_2m": 9.0 }, "daily": {} });
        let s = weather_to_samples(&body, "F", 0);
        assert!(find(&s, "weather.temp").is_some());
        assert!(find(&s, "weather.humidity").is_none());
        assert!(find(&s, "weather.high").is_none());
        // unit always rides along.
        assert_eq!(
            serde_json::to_value(find(&s, "weather.unit").unwrap()).unwrap()["value"]["value"],
            "F"
        );
    }

    #[test]
    fn empty_current_yields_nothing() {
        assert!(weather_to_samples(&json!({ "daily": {} }), "C", 0).is_empty());
    }

    #[test]
    fn status_serializes_camelcase_and_carries_no_secret() {
        let v = serde_json::to_value(WeatherStatus {
            configured: true,
            latitude: 51.5,
            longitude: -0.12,
            unit: "celsius".into(),
            poll_seconds: 900,
        })
        .unwrap();
        assert_eq!(v["pollSeconds"], 900);
        assert_eq!(v["latitude"], 51.5);
        assert!(v.get("api_key").is_none() && v.get("apiKey").is_none());
    }

    #[test]
    fn config_defaults_keep_a_minimal_json_valid() {
        let cfg: WeatherConfig =
            serde_json::from_str(r#"{ "latitude": 51.5, "longitude": -0.1 }"#).unwrap();
        assert_eq!(cfg.unit, "celsius");
        assert_eq!(cfg.poll_interval_secs, 900);
    }

    #[test]
    fn a_widget_s_place_is_read_from_its_ids() {
        assert_eq!(place_of("weather.at.5151_-13.temp"), Some((5151, -13)));
        for id in [
            "weather.temp",
            "weather.at.unknown.temp",
            "weather.at.9100_0.temp",
            "weather.at.0_18001.temp",
            "weather.at.1_2",
        ] {
            assert_eq!(place_of(id), None, "{id}");
        }
        let demand = crate::demand::Demand::default();
        let ids = |ids: &[&str]| ids.iter().map(|id| id.to_string()).collect();
        demand.report(
            "a",
            ids(&["weather.at.2_1.temp", "weather.at.2_1.code"]),
            || true,
        );
        demand.report("b", ids(&["weather.at.1_1.temp", "weather.temp"]), || true);
        assert_eq!(places_shown(&demand), [(1, 1), (2, 1)]);
        let samples = at_place(
            (5151, -13),
            vec![SensorSample::scalar("weather.air.aqi", 1, 9.0)],
        );
        assert_eq!(samples[0].sensor, "weather.at.5151_-13.air.aqi");
    }
}
