//! `cpu.temp`. Windows has no way to read it without a driver, so it comes from LibreHardwareMonitor
//! when that runs with its web server on (Options → Remote Web Server → Run), on this computer only.

use std::time::Duration;

use serde_json::Value;
use widgetsack_core::clock::now_ms;

use crate::Telemetry;
use crate::demand::Demand;
use crate::samples::SensorSample;

const ADDRESS: &str = "http://127.0.0.1:8085/data.json";
const EVERY: Duration = Duration::from_secs(2);
/// How long to leave it alone when nothing answers.
const RETRY: Duration = Duration::from_secs(60);

/// A reading such as `45.5 °C` or `113,9 °F` in degrees Celsius. Pure.
fn celsius(text: &str) -> Option<f64> {
    let (number, unit) = text.trim().split_once(char::is_whitespace)?;
    let value: f64 = number.replace(',', ".").parse().ok()?;
    match unit.trim() {
        "°C" => Some(value),
        "°F" => Some((value - 32.0) / 1.8),
        _ => None,
    }
    .filter(|c| c.is_finite() && *c > 0.0)
}

/// The processor's temperature in LibreHardwareMonitor's tree: the sensor for the whole chip, or
/// else its hottest one. Pure.
fn cpu_temperature(tree: &Value) -> Option<f64> {
    fn collect<'a>(node: &'a Value, in_cpu: bool, found: &mut Vec<(&'a str, f64)>) {
        let text = |key: &str| node[key].as_str().unwrap_or_default();
        // The processor's own entry has its icon; its sensors have ids such as /intelcpu/0/….
        let in_cpu = in_cpu || text("ImageURL").ends_with("/cpu.png");
        let sensor = text("SensorId");
        let of_cpu = in_cpu || sensor.contains("cpu/");
        if of_cpu && let Some(degrees) = celsius(text("Value")) {
            // Not a temperature, but how far one is from the limit.
            if !text("Text").contains("Distance") {
                found.push((text("Text"), degrees));
            }
        }
        for child in node["Children"].as_array().into_iter().flatten() {
            collect(child, in_cpu, found);
        }
    }
    let mut found = Vec::new();
    collect(tree, false, &mut found);
    let whole = ["CPU Package", "Core (Tctl/Tdie)"];
    let named = whole
        .iter()
        .find_map(|name| found.iter().find(|(text, _)| text == name));
    named
        .map(|(_, degrees)| *degrees)
        .or_else(|| found.iter().map(|(_, degrees)| *degrees).reduce(f64::max))
}

async fn read(client: &reqwest::Client) -> Result<Value, String> {
    let response = client.get(ADDRESS).send().await;
    let response = response.map_err(|e| e.to_string())?;
    let body = widgetsack_core::http_response::read_body(response, 8 * 1024 * 1024).await?;
    serde_json::from_slice(&body).map_err(|e| e.to_string())
}

/// Runs as long as the app, and asks only while something shows the temperature.
pub async fn run(t: Telemetry) {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(2))
        .no_proxy()
        .build();
    let Ok(client) = client else { return };
    let wanted = |demand: &Demand| demand.wanted(|id| id == "cpu.temp").then_some(());
    loop {
        t.demand.until(wanted).await;
        let degrees = read(&client).await.ok().as_ref().and_then(cpu_temperature);
        if let Some(degrees) = degrees {
            t.emit(&[SensorSample::scalar("cpu.temp", now_ms(), degrees)]);
        }
        tokio::time::sleep(if degrees.is_some() { EVERY } else { RETRY }).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn readings_are_understood_in_any_locale() {
        assert_eq!(celsius("45.5 °C"), Some(45.5));
        assert_eq!(celsius("45,5 °C"), Some(45.5));
        assert_eq!(celsius("212 °F"), Some(100.0));
        for other in ["", "-", "45 W", "0.0 °C", "NaN °C"] {
            assert_eq!(celsius(other), None, "{other}");
        }
    }

    #[test]
    fn the_whole_chip_comes_before_the_hottest_core() {
        let sensor = |id: &str, name: &str, value: &str| json!({ "SensorId": id, "Text": name, "Value": value, "Children": [] });
        let tree = |cpu: Vec<Value>| {
            json!({ "Children": [{ "Text": "PC", "Children": [
                { "Text": "Ryzen", "ImageURL": "images_icon/cpu.png", "Children": cpu },
                { "Text": "Card", "ImageURL": "images_icon/nvidia.png", "Children": [
                    sensor("/gpu-nvidia/0/temperature/0", "GPU Core", "88 °C")
                ] }
            ] }] })
        };
        let cores = vec![
            sensor("/amdcpu/0/temperature/0", "CCD1", "71 °C"),
            sensor("/amdcpu/0/temperature/1", "Distance to TjMax", "90 °C"),
            sensor("/amdcpu/0/load/0", "CPU Total", "99 %"),
        ];
        assert_eq!(cpu_temperature(&tree(cores.clone())), Some(71.0));
        let mut whole = cores;
        whole.push(sensor(
            "/amdcpu/0/temperature/2",
            "Core (Tctl/Tdie)",
            "65 °C",
        ));
        assert_eq!(cpu_temperature(&tree(whole)), Some(65.0));
        assert_eq!(cpu_temperature(&tree(vec![])), None);
        assert_eq!(cpu_temperature(&json!("no")), None);
    }
}
