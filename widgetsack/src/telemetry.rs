//! The Tauri side of the sensor sources (the `widgetsack-telemetry` crate): the one `Telemetry` the app
//! manages, how its batches reach the windows, and a command per thing the webview may ask of it.
//! A command's wire name is its function name.

use crate::command::ai_usage::UsageRequest;
use serde_json::Value;
use tauri::{
    AppHandle, Emitter, EventTarget, Manager, State, WebviewWindow, Wry, plugin::TauriPlugin,
};
use widgetsack_core::bridge::TELEMETRY_EVENT;
use widgetsack_telemetry::samples::SensorSample;
use widgetsack_telemetry::timings::SubsystemTiming;
use widgetsack_telemetry::{
    Audience, Telemetry, agenda, ai_usage, bluetooth, ha, mqtt, ping, poll, rss, sensors, stocks,
    weather,
};

type Result<T> = std::result::Result<T, String>;

/// Manages the `Telemetry` and starts the always-running sources. A plugin rather than part of `setup`:
/// plugins are set up before the configured windows exist, so no command can come first.
pub fn init() -> TauriPlugin<Wry> {
    tauri::plugin::Builder::new("telemetry")
        .setup(|app, _| {
            let windows = app.clone();
            let telemetry = Telemetry::new(
                crate::config_root(app),
                Box::new(move |batch, audience| {
                    #[cfg(target_os = "macos")]
                    crate::menubar::observe(&windows, batch);
                    match audience {
                        Audience::Every => windows.emit(TELEMETRY_EVENT, batch),
                        Audience::Windows(labels) => {
                            windows.emit_filter(TELEMETRY_EVENT, batch, |target| {
                                matches!(target, EventTarget::WebviewWindow { label }
                                    if labels.contains(label))
                            })
                        }
                    }
                    .map_err(|e| e.to_string())
                }),
            );
            app.manage(telemetry.clone());
            tauri::async_runtime::spawn(sensors::run(telemetry.clone()));
            tauri::async_runtime::spawn(ping::run(telemetry.clone()));
            #[cfg(windows)]
            tauri::async_runtime::spawn(widgetsack_telemetry::cpu_temp::run(telemetry.clone()));
            #[cfg(target_os = "macos")]
            tauri::async_runtime::spawn(poll::run(
                telemetry.clone(),
                "recyclebin.",
                std::time::Duration::from_secs(30),
                || widgetsack_telemetry::recyclebin::trash_samples(widgetsack_core::clock::now_ms()),
            ));
            #[cfg(any(windows, target_os = "macos"))]
            {
                let every = std::time::Duration::from_secs(20);
                let read = || async {
                    let ts = widgetsack_core::clock::now_ms();
                    let read = tauri::async_runtime::spawn_blocking(move || bluetooth::samples(ts));
                    read.await.unwrap_or_default()
                };
                tauri::async_runtime::spawn(poll::run(
                    telemetry.clone(),
                    "bluetooth.",
                    every,
                    read,
                ));
            }
            crate::app_sensors::start(app, &telemetry);
            #[cfg(target_os = "macos")]
            crate::command::claude_keychain::allow(crate::update::load_prefs(app).claude_keychain);
            for source in ai_usage::SOURCES {
                let read = |source| crate::command::ai_usage::read(UsageRequest::account(source));
                tauri::async_runtime::spawn(ai_usage::run(telemetry.clone(), source, read));
            }
            Ok(())
        })
        .build()
}

/// Settings writes and worker restarts come from the designer window only, never from an overlay.
fn studio_only(window: &WebviewWindow, what: &str) -> Result<()> {
    if window.label() == "studio" {
        Ok(())
    } else {
        Err(format!("{what} is only allowed from the studio window"))
    }
}

/// Whether a connect command replaces a running worker, which only the studio may ask for.
fn may_restart(window: &WebviewWindow, restart: Option<bool>) -> Result<bool> {
    let restart = restart.unwrap_or(false);
    if restart {
        studio_only(window, "integration restart")?;
    }
    Ok(restart)
}

/// Record the set of sensor ids this window is showing (`"*"` = everything), and send it alone what is
/// already known of the new ones.
#[tauri::command]
pub async fn set_active_sensors(
    window: WebviewWindow,
    t: State<'_, Telemetry>,
    ids: Vec<String>,
) -> Result<()> {
    let label = window.label();
    let batch = t.set_demand(label, ids.into_iter().collect(), || {
        window.app_handle().get_webview_window(label).is_some()
    });
    if !batch.is_empty() {
        let _ = window.emit_to(label, TELEMETRY_EVENT, &batch);
    }
    Ok(())
}

/// Discover dynamic identifiers without refreshing disk capacity, I/O, clocks, or GPU values.
#[tauri::command(async)] // lists the mounted volumes, and one may not answer
pub fn get_system_sensor_catalog(t: State<Telemetry>) -> Vec<String> {
    let mut ids = sensors::catalog();
    ids.extend(t.shared_ids());
    ids
}

/// Enable/disable the timing instrumentation (the Diagnostics panel turns it on while open).
#[tauri::command]
pub fn set_subsystem_profiling(
    window: WebviewWindow,
    enabled: bool,
    t: State<Telemetry>,
) -> Result<()> {
    studio_only(&window, "set_subsystem_profiling")?;
    t.timings.set_enabled(enabled);
    Ok(())
}

/// The per-subsystem timings, busiest (most ms/sec) first. Empty until profiling is enabled + a few
/// ticks have run.
#[tauri::command]
pub fn subsystem_timings(t: State<Telemetry>) -> Vec<SubsystemTiming> {
    t.timings.snapshot()
}

// ---- Home Assistant ----

#[tauri::command]
pub async fn save_ha_config(
    window: WebviewWindow,
    t: State<'_, Telemetry>,
    url: String,
    token: String,
    insecure: Option<bool>,
    base_path: Option<String>,
) -> Result<()> {
    studio_only(&window, "save_ha_config")?;
    ha::save(&t, ha_config(url, token, insecure, base_path))
}

#[tauri::command]
pub async fn ha_test_connection(
    window: WebviewWindow,
    t: State<'_, Telemetry>,
    url: String,
    token: String,
    insecure: Option<bool>,
    base_path: Option<String>,
) -> Result<ha::HaTestResult> {
    studio_only(&window, "ha_test_connection")?;
    ha::test_connection(&t, ha_config(url, token, insecure, base_path)).await
}

fn ha_config(
    url: String,
    token: String,
    insecure: Option<bool>,
    base_path: Option<String>,
) -> ha::HaConfig {
    ha::HaConfig {
        url,
        token,
        insecure: insecure.unwrap_or(false),
        base_path: base_path.unwrap_or_default(),
    }
}

#[tauri::command]
pub async fn ha_config_status(t: State<'_, Telemetry>) -> Result<ha::HaStatus> {
    ha::status(&t).await
}

#[tauri::command]
pub async fn ha_connect(
    window: WebviewWindow,
    t: State<'_, Telemetry>,
    restart: Option<bool>,
) -> Result<()> {
    ha::connect(&t, may_restart(&window, restart)?).await
}

#[tauri::command]
pub async fn ha_disconnect(t: State<'_, Telemetry>) -> Result<()> {
    ha::disconnect(&t).await;
    Ok(())
}

#[tauri::command]
pub async fn list_ha_entities(t: State<'_, Telemetry>) -> Result<Vec<ha::HaEntity>> {
    ha::entities(&t).await
}

#[tauri::command]
pub async fn ha_registry_snapshot(t: State<'_, Telemetry>) -> Result<ha::HaRegistry> {
    ha::registry(&t).await
}

#[tauri::command]
pub async fn ha_call_service(
    t: State<'_, Telemetry>,
    domain: String,
    service: String,
    data: Value,
) -> Result<Value> {
    ha::call_service(&t, domain, service, data).await
}

#[tauri::command]
pub async fn ha_history(
    t: State<'_, Telemetry>,
    entity_id: String,
    start: String,
    end: String,
) -> Result<Vec<SensorSample>> {
    ha::history(&t, entity_id, start, end).await
}

/// Put an entity's picture in the shared album-art registry and return the `art` URL an `<img>` can
/// load: the now-playing scheme the CSP already allows, so no bytes cross the JSON bridge.
#[tauri::command]
pub async fn ha_media_art(app: AppHandle, t: State<'_, Telemetry>, path: String) -> Result<String> {
    let (content_type, bytes) = ha::media_art(&t, path).await?;
    let img = std::sync::Arc::new(crate::listener::ImageWrapper::new(content_type, bytes));
    let hash = img.hash;
    app.state::<crate::art::ArtState>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(hash, img);
    Ok(crate::art::art_url(hash))
}

// ---- MQTT ----

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn save_mqtt_config(
    window: WebviewWindow,
    t: State<'_, Telemetry>,
    host: String,
    port: u16,
    username: String,
    password: String,
    client_id: String,
    topics: Vec<String>,
    tls: bool,
    insecure: bool,
    discovery: bool,
) -> Result<()> {
    studio_only(&window, "save_mqtt_config")?;
    let cfg = mqtt::MqttConfig {
        host,
        port,
        username,
        password,
        client_id,
        topics,
        tls,
        insecure,
        discovery,
    };
    mqtt::save(&t, cfg)
}

#[tauri::command]
pub async fn mqtt_config_status(t: State<'_, Telemetry>) -> Result<mqtt::MqttStatus> {
    mqtt::status(&t).await
}

#[tauri::command]
pub async fn mqtt_connect(
    window: WebviewWindow,
    t: State<'_, Telemetry>,
    restart: Option<bool>,
) -> Result<()> {
    mqtt::connect(&t, may_restart(&window, restart)?).await
}

#[tauri::command]
pub async fn mqtt_disconnect(t: State<'_, Telemetry>) -> Result<()> {
    mqtt::disconnect(&t).await;
    Ok(())
}

#[tauri::command]
pub fn mqtt_catalog(t: State<'_, Telemetry>) -> Result<Vec<mqtt::MqttCatalogEntry>> {
    mqtt::catalog(&t)
}

// ---- stocks ----

#[tauri::command]
pub async fn save_stocks_config(
    window: WebviewWindow,
    t: State<'_, Telemetry>,
    provider: String,
    symbols: Vec<String>,
    poll_seconds: u64,
) -> Result<()> {
    studio_only(&window, "save_stocks_config")?;
    stocks::save(&t, provider, symbols, poll_seconds)
}

#[tauri::command]
pub async fn stocks_config_status(t: State<'_, Telemetry>) -> Result<stocks::StocksStatus> {
    stocks::status(&t).await
}

#[tauri::command]
pub async fn stocks_connect(
    window: WebviewWindow,
    t: State<'_, Telemetry>,
    restart: Option<bool>,
) -> Result<()> {
    stocks::connect(&t, may_restart(&window, restart)?).await
}

#[tauri::command]
pub async fn stocks_disconnect(t: State<'_, Telemetry>) -> Result<()> {
    stocks::disconnect(&t).await;
    Ok(())
}

// ---- weather ----

#[tauri::command]
pub async fn save_weather_config(
    window: WebviewWindow,
    t: State<'_, Telemetry>,
    latitude: f64,
    longitude: f64,
    unit: String,
    poll_seconds: u64,
) -> Result<()> {
    studio_only(&window, "save_weather_config")?;
    weather::save(&t, latitude, longitude, unit, poll_seconds)
}

#[tauri::command]
pub async fn weather_config_status(t: State<'_, Telemetry>) -> Result<weather::WeatherStatus> {
    weather::status(&t).await
}

#[tauri::command]
pub async fn weather_find_places(
    window: WebviewWindow,
    query: String,
) -> Result<Vec<weather::Place>> {
    studio_only(&window, "weather_find_places")?;
    weather::find_places(&query).await
}

#[tauri::command]
pub async fn weather_connect(
    window: WebviewWindow,
    t: State<'_, Telemetry>,
    restart: Option<bool>,
) -> Result<()> {
    weather::connect(&t, may_restart(&window, restart)?).await
}

#[tauri::command]
pub async fn weather_disconnect(t: State<'_, Telemetry>) -> Result<()> {
    t.weather.stop().await;
    Ok(())
}

// ---- RSS ----

#[tauri::command]
pub async fn save_rss_config(
    window: WebviewWindow,
    t: State<'_, Telemetry>,
    url: String,
    count: u32,
    title: String,
    poll_seconds: u64,
) -> Result<()> {
    studio_only(&window, "save_rss_config")?;
    rss::save(&t, url, count, title, poll_seconds)
}

#[tauri::command]
pub async fn rss_config_status(t: State<'_, Telemetry>) -> Result<rss::RssStatus> {
    rss::status(&t).await
}

#[tauri::command]
pub async fn rss_connect(
    window: WebviewWindow,
    t: State<'_, Telemetry>,
    restart: Option<bool>,
) -> Result<()> {
    rss::connect(&t, may_restart(&window, restart)?).await
}

#[tauri::command]
pub async fn rss_disconnect(t: State<'_, Telemetry>) -> Result<()> {
    t.rss.stop().await;
    Ok(())
}

// ---- agenda ----

#[tauri::command]
pub async fn save_agenda_config(
    window: WebviewWindow,
    t: State<'_, Telemetry>,
    url: String,
    keep: Option<Vec<usize>>,
    title: String,
    poll_seconds: u64,
) -> Result<()> {
    studio_only(&window, "save_agenda_config")?;
    agenda::save(&t, url, keep, title, poll_seconds)
}

#[tauri::command]
pub async fn agenda_config_status(t: State<'_, Telemetry>) -> Result<agenda::AgendaStatus> {
    agenda::status(&t).await
}

#[tauri::command]
pub async fn agenda_connect(
    window: WebviewWindow,
    t: State<'_, Telemetry>,
    restart: Option<bool>,
) -> Result<()> {
    agenda::connect(&t, may_restart(&window, restart)?).await
}

#[tauri::command]
pub async fn agenda_disconnect(t: State<'_, Telemetry>) -> Result<()> {
    t.agenda.stop().await;
    Ok(())
}
