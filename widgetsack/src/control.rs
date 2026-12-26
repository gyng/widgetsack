//! Local agent-control server (OPT-IN). A tiny localhost HTTP endpoint that lets an external agent
//! (via the MCP server) ACTUATE the desktop — control media playback and call Home Assistant services —
//! and read what's playing. This is the write-side companion to the file-based MCP reads.
//!
//! Security posture (deliberately conservative, since this can control media + smart-home):
//!   - OFF by default. Only starts when `LlmConfig.agent_control` is true (a settings toggle).
//!   - Binds 127.0.0.1 ONLY (never 0.0.0.0) on an OS-assigned ephemeral port — not reachable off-box.
//!   - Every mutating/reading request requires `Authorization: Bearer <token>` with a per-launch random
//!     token, AND `Content-Type: application/json`. The token is written to `<config>/mcp/control.json`
//!     (readable only by this user account); a malicious web page can't read it and the JSON
//!     content-type forces a CORS preflight we don't answer — together these stop drive-by CSRF.
//!   - `GET /health` is the only unauthenticated route (liveness check).
//!   - `POST /ha` refuses physical-security services outright (`is_denied_service`: lock.unlock /
//!     lock.open, alarm disarm/arm) — 403 + a warn log, regardless of the token.
//!
//! Reuses the existing command logic directly (`media::media_control`, `ha::call_service`) — no new
//! control paths. Pure seams (`parse_head`, `bearer_ok`, `now_playing_from_records`) are unit-tested.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use serde_json::{Value, json};
use tauri::async_runtime::{JoinHandle, Mutex};
use tauri::{AppHandle, Manager, Runtime};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Semaphore;

use crate::AppState;
use widgetsack_core::log;
use widgetsack_telemetry::Telemetry;

const MAX_HEAD: usize = 16 * 1024;
const MAX_BODY: usize = 256 * 1024;
/// A whole request must arrive within this window — defends against slow-loris connections that open a
/// socket and then stall, parking a task forever.
const READ_TIMEOUT: Duration = Duration::from_secs(10);
/// Cap concurrent in-flight connections so a flood of (even slow) connections can't exhaust tasks/FDs.
const MAX_CONNS: usize = 64;

/// Managed state: the running server task (so a toggle can stop/restart it).
#[derive(Default)]
pub struct ControlState {
    handle: Mutex<Option<JoinHandle<()>>>,
}

/// A per-launch CSPRNG token (256 bits → 64 hex). `getrandom` uses the OS RNG.
/// Falls back to a time+pid mix only if the OS RNG is somehow unavailable.
pub(crate) fn gen_token() -> String {
    let mut bytes = [0u8; 32];
    if getrandom::fill(&mut bytes).is_err() {
        let seed = (std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0))
            ^ ((std::process::id() as u128) << 64);
        bytes[..16].copy_from_slice(&seed.to_le_bytes());
        bytes[16..].copy_from_slice(&seed.to_be_bytes());
    }
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

// ---- pure seams (unit-tested) ----

#[derive(Debug)]
pub(crate) struct Head {
    pub(crate) method: String,
    /// Path WITHOUT the query string.
    pub(crate) path: String,
    pub(crate) headers: HashMap<String, String>,
}

/// Parse an HTTP request head (everything before the blank line). Header names are lowercased.
fn parse_head(text: &str) -> Option<Head> {
    let mut lines = text.split("\r\n");
    let mut req = lines.next()?.split_whitespace();
    let method = req.next()?.to_string();
    let raw_path = req.next()?;
    let path = raw_path.split('?').next().unwrap_or(raw_path).to_string();
    let mut headers = HashMap::new();
    for line in lines {
        if line.is_empty() {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }
    Some(Head {
        method,
        path,
        headers,
    })
}

/// Constant-time byte equality (no early-out) — avoids leaking a prefix-length timing oracle.
fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Whether the request carries the exact `Bearer <token>` authorization (constant-time compare).
pub(crate) fn bearer_ok(headers: &HashMap<String, String>, token: &str) -> bool {
    let Some(h) = headers.get("authorization") else {
        return false;
    };
    let Some(got) = h.strip_prefix("Bearer ") else {
        return false;
    };
    ct_eq(got.as_bytes(), token.as_bytes())
}

/// PURE SEAM: Home Assistant services an external agent may NEVER call through `/ha`, whatever the
/// token says — physical-security actuation (unlocking / opening a lock, disarming or arming the alarm)
/// is refused with 403 so a prompt-injected or runaway agent can't open the house. The user's own
/// widgets (button macros in the studio) are not routed through here and stay unaffected. Matching is
/// ASCII-case-insensitive on both parts; `alarm_control_panel.alarm_arm_*` covers every arm mode.
fn is_denied_service(domain: &str, service: &str) -> bool {
    let d = domain.trim().to_ascii_lowercase();
    let s = service.trim().to_ascii_lowercase();
    match d.as_str() {
        "lock" => matches!(s.as_str(), "unlock" | "open"),
        "alarm_control_panel" => s == "alarm_disarm" || s.starts_with("alarm_arm_"),
        _ => false,
    }
}

/// PURE SEAM: why a `/ha` call for `domain.service` must be refused, as `(status, body)`, or `None`
/// when it may proceed. Both parts must be plain HA slugs FIRST — they are formatted raw into the
/// service URL, so `unlock?x`, `alarm_disarm#` or `unl%6Fck` would reach HA as a denied service the
/// denylist never saw — then the physical-security denylist applies.
fn ha_target_rejection(domain: &str, service: &str) -> Option<(&'static str, Value)> {
    // HA lowercases both parts, so the denylist must see (and `ha_call_service` sends) the same
    // lowercased slugs: `Lock.Unlock` is `lock.unlock`.
    let (Some(domain), Some(service)) = (
        widgetsack_telemetry::ha::normalize_service_slug(domain),
        widgetsack_telemetry::ha::normalize_service_slug(service),
    ) else {
        return Some((
            "400 Bad Request",
            json!({ "error": "domain/service must be [a-z0-9_] slugs" }),
        ));
    };
    if is_denied_service(&domain, &service) {
        return Some((
            "403 Forbidden",
            json!({ "error": format!("{domain}.{service} is not allowed via agent control") }),
        ));
    }
    None
}

/// Whether the content type is JSON (forces a CORS preflight a drive-by page can't satisfy).
pub(crate) fn is_json(headers: &HashMap<String, String>) -> bool {
    headers
        .get("content-type")
        .map(|c| c.to_ascii_lowercase().contains("application/json"))
        .unwrap_or(false)
}

/// Extract a compact now-playing list from serialized `SessionRecord`s. The serde shape matches the
/// frontend mirror: `last_media_update = { "Media": [SessionModel, thumb] }` and
/// `last_model_update = { "Model": SessionModel }`, with `media.{title,artist}` + `playback.status`
/// inside the SessionModel. Album-art bytes are ignored. Sessions with no title/artist are skipped.
fn now_playing_from_records(records: &[Value]) -> Vec<Value> {
    let mut out = Vec::new();
    for r in records {
        let media_model = &r["last_media_update"]["Media"][0];
        let model = &r["last_model_update"]["Model"];
        let title = media_model["media"]["title"].as_str().unwrap_or("");
        let artist = media_model["media"]["artist"].as_str().unwrap_or("");
        if title.is_empty() && artist.is_empty() {
            continue;
        }
        let status = model["playback"]["status"]
            .as_str()
            .or_else(|| media_model["playback"]["status"].as_str())
            .unwrap_or("Unknown");
        let source = r["source"].as_str().unwrap_or("");
        out.push(json!({
            "title": title,
            "artist": artist,
            "status": status,
            "source": source,
        }));
    }
    out
}

// ---- config file ----

/// Under the config root (like `mcp/server.json`), so a `--multi` dev instance never overwrites or
/// deletes the installed release's descriptor.
fn control_path<R: Runtime>(app: &AppHandle<R>) -> Option<std::path::PathBuf> {
    let dir = crate::config_root(app).ok()?;
    Some(dir.join("mcp").join("control.json"))
}

fn write_control_file<R: Runtime>(app: &AppHandle<R>, url: &str, token: &str) {
    let Some(path) = control_path(app) else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let body = json!({ "url": url, "token": token }).to_string();
    let _ = widgetsack_core::file_io::atomic_write(&path, &body);
}

fn remove_control_file<R: Runtime>(app: &AppHandle<R>) {
    if let Some(path) = control_path(app) {
        let _ = std::fs::remove_file(path);
    }
}

// ---- HTTP I/O ----

pub(crate) async fn write_resp(stream: &mut TcpStream, status: &str, value: &Value) {
    let body = value.to_string();
    let resp = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(resp.as_bytes()).await;
    let _ = stream.flush().await;
}

fn find_marker(buf: &[u8], marker: &[u8]) -> Option<usize> {
    buf.windows(marker.len()).position(|w| w == marker)
}

/// Read one request (head + body) from the connection. Caps head/body sizes.
pub(crate) async fn read_request(stream: &mut TcpStream) -> Option<(Head, Vec<u8>)> {
    let mut buf = Vec::new();
    let mut tmp = [0u8; 2048];
    let head_end = loop {
        if let Some(pos) = find_marker(&buf, b"\r\n\r\n") {
            break pos + 4;
        }
        if buf.len() > MAX_HEAD {
            return None;
        }
        let n = stream.read(&mut tmp).await.ok()?;
        if n == 0 {
            return None;
        }
        buf.extend_from_slice(&tmp[..n]);
    };
    let head = parse_head(&String::from_utf8_lossy(&buf[..head_end]))?;
    let content_length: usize = head
        .headers
        .get("content-length")
        .map(|v| v.parse().ok())
        .unwrap_or(Some(0))?;
    if content_length > MAX_BODY || head.headers.contains_key("transfer-encoding") {
        return None;
    }
    let mut body = buf[head_end..].to_vec();
    while body.len() < content_length {
        let n = stream.read(&mut tmp).await.ok()?;
        if n == 0 {
            return None;
        }
        body.extend_from_slice(&tmp[..n]);
    }
    body.truncate(content_length);
    Some((head, body))
}

/// Bounds the whole read, so a stalled / slow-loris connection can't park its task forever.
pub(crate) async fn read_in_time(stream: &mut TcpStream) -> Option<(Head, Vec<u8>)> {
    tokio::time::timeout(READ_TIMEOUT, read_request(stream))
        .await
        .ok()?
}

async fn handle_conn<R: Runtime>(app: AppHandle<R>, token: String, mut stream: TcpStream) {
    let Some((head, body)) = read_in_time(&mut stream).await else {
        return;
    };

    // Liveness — the only unauthenticated route.
    if head.method == "GET" && head.path == "/health" {
        write_resp(&mut stream, "200 OK", &json!({ "ok": true })).await;
        return;
    }
    // Everything else needs the bearer token.
    if !bearer_ok(&head.headers, &token) {
        write_resp(
            &mut stream,
            "401 Unauthorized",
            &json!({ "error": "unauthorized" }),
        )
        .await;
        return;
    }

    match (head.method.as_str(), head.path.as_str()) {
        ("GET", "/now_playing") => {
            // Clone records under the lock (a memcpy), then serialize OUTSIDE it — serializing the
            // (large) album-art bytes while holding the lock would briefly stall the live gsmtc updater.
            let records: Vec<crate::state::SessionRecord> = {
                let state: tauri::State<AppState> = app.state();
                let sessions = state.sessions.lock().await;
                sessions.values().cloned().collect()
            };
            let values: Vec<Value> = records
                .iter()
                .filter_map(|r| serde_json::to_value(r).ok())
                .collect();
            write_resp(
                &mut stream,
                "200 OK",
                &json!(now_playing_from_records(&values)),
            )
            .await;
        }
        ("POST", "/media") => {
            if !is_json(&head.headers) {
                write_resp(
                    &mut stream,
                    "415 Unsupported Media Type",
                    &json!({ "error": "send application/json" }),
                )
                .await;
                return;
            }
            let v: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
            let Some(action) = v["action"].as_str().map(String::from) else {
                write_resp(
                    &mut stream,
                    "400 Bad Request",
                    &json!({ "error": "missing action" }),
                )
                .await;
                return;
            };
            let source = v["source"].as_str().map(String::from);
            let value = v["value"].as_f64();
            match crate::media::media_control(action, source, value).await {
                Ok(()) => write_resp(&mut stream, "200 OK", &json!({ "ok": true })).await,
                Err(e) => write_resp(&mut stream, "502 Bad Gateway", &json!({ "error": e })).await,
            }
        }
        ("POST", "/ha") => {
            if !is_json(&head.headers) {
                write_resp(
                    &mut stream,
                    "415 Unsupported Media Type",
                    &json!({ "error": "send application/json" }),
                )
                .await;
                return;
            }
            let v: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
            let domain = v["domain"].as_str().unwrap_or("").to_string();
            let service = v["service"].as_str().unwrap_or("").to_string();
            if domain.is_empty() || service.is_empty() {
                write_resp(
                    &mut stream,
                    "400 Bad Request",
                    &json!({ "error": "missing domain/service" }),
                )
                .await;
                return;
            }
            if let Some((status, body)) = ha_target_rejection(&domain, &service) {
                log::warn("control", "refused an HA service call")
                    .field("status", status)
                    .field("domain", &domain)
                    .field("service", &service)
                    .emit();
                write_resp(&mut stream, status, &body).await;
                return;
            }
            let data = v.get("data").cloned().unwrap_or_else(|| json!({}));
            match widgetsack_telemetry::ha::call_service(
                &app.state::<Telemetry>(),
                domain,
                service,
                data,
            )
            .await
            {
                Ok(res) => {
                    write_resp(&mut stream, "200 OK", &json!({ "ok": true, "result": res })).await
                }
                Err(e) => write_resp(&mut stream, "502 Bad Gateway", &json!({ "error": e })).await,
            }
        }
        _ => {
            write_resp(
                &mut stream,
                "404 Not Found",
                &json!({ "error": "not found" }),
            )
            .await
        }
    }
}

/// Serve on the (already-bound) localhost listener until aborted. Writes `control.json` with the URL +
/// token, then accepts connections — each handled by a task gated by a concurrency semaphore.
async fn run_control_server<R: Runtime>(app: AppHandle<R>, listener: TcpListener, port: u16) {
    let token = gen_token();
    let url = format!("http://127.0.0.1:{port}");
    write_control_file(&app, &url, &token);
    log::info("control", "agent control listening")
        .field("url", &url)
        .emit();

    serve(listener, move |stream| {
        handle_conn(app.clone(), token.clone(), stream)
    })
    .await;
}

/// Answer each connection in a task of its own, until aborted.
pub(crate) async fn serve<F>(listener: TcpListener, answer: impl Fn(TcpStream) -> F)
where
    F: Future<Output = ()> + Send + 'static,
{
    let sem = Arc::new(Semaphore::new(MAX_CONNS));
    loop {
        match listener.accept().await {
            Ok((stream, _addr)) => {
                // Backpressure: wait for a free slot (stalled connections free theirs via READ_TIMEOUT),
                // so a connection flood can't spawn unbounded tasks.
                let Ok(permit) = sem.clone().acquire_owned().await else {
                    continue; // semaphore closed (never, in practice)
                };
                let answered = answer(stream);
                tauri::async_runtime::spawn(async move {
                    let _permit = permit; // released when the connection is done
                    answered.await;
                });
            }
            Err(e) => {
                log::warn("control", "accept failed")
                    .field("error", e.to_string())
                    .emit();
                // Out of file handles, say: it fails again at once.
                tokio::time::sleep(Duration::from_secs(1)).await;
            }
        }
    }
}

// ---- start/stop (managed) ----

/// Start the control server if enabled in config and not already running. Idempotent.
pub async fn start_if_enabled<R: Runtime>(app: AppHandle<R>, state: &ControlState) {
    let enabled = crate::llm::load_llm_config(&app)
        .ok()
        .flatten()
        .map(|c| c.agent_control)
        .unwrap_or(false);
    if !enabled {
        remove_control_file(&app); // clean up any stale descriptor from a prior session
        return;
    }
    let mut guard = state.handle.lock().await;
    if guard.is_some() {
        return;
    }
    // Bind synchronously so a bind failure is observable and does NOT leave a stale Some(handle) that
    // would block every future restart — the handle is stored only on a successful bind.
    let listener = match TcpListener::bind("127.0.0.1:0").await {
        Ok(l) => l,
        Err(e) => {
            log::error("control", "bind failed")
                .field("error", e.to_string())
                .emit();
            return;
        }
    };
    let port = match listener.local_addr() {
        Ok(a) => a.port(),
        Err(e) => {
            log::error("control", "local_addr failed")
                .field("error", e.to_string())
                .emit();
            return;
        }
    };
    let app2 = app.clone();
    *guard = Some(tauri::async_runtime::spawn(async move {
        run_control_server(app2, listener, port).await;
    }));
}

/// Start (called from the settings toggle after enabling). Idempotent. Studio-only.
#[tauri::command]
pub async fn control_start<R: Runtime>(
    window: tauri::WebviewWindow<R>,
    app: AppHandle<R>,
    state: tauri::State<'_, ControlState>,
) -> Result<(), String> {
    if window.label() != "studio" {
        return Err("control_start is only allowed from the studio window".into());
    }
    start_if_enabled(app, &state).await;
    Ok(())
}

/// Stop the control server (if running) and remove control.json. Studio-only.
#[tauri::command]
pub async fn control_stop<R: Runtime>(
    window: tauri::WebviewWindow<R>,
    app: AppHandle<R>,
    state: tauri::State<'_, ControlState>,
) -> Result<(), String> {
    if window.label() != "studio" {
        return Err("control_stop is only allowed from the studio window".into());
    }
    if let Some(handle) = state.handle.lock().await.take() {
        handle.abort();
    }
    remove_control_file(&app);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn rejects_truncated_oversized_and_unsupported_request_bodies() {
        for request in [
            "POST /mcp HTTP/1.1\r\nContent-Length: 5\r\n\r\n{}",
            "POST /mcp HTTP/1.1\r\nContent-Length: 262145\r\n\r\n",
            "POST /mcp HTTP/1.1\r\nContent-Length: bad\r\n\r\n",
            "POST /mcp HTTP/1.1\r\nTransfer-Encoding: chunked\r\n\r\n",
        ] {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let mut client = TcpStream::connect(listener.local_addr().unwrap())
                .await
                .unwrap();
            let (mut server, _) = listener.accept().await.unwrap();
            client.write_all(request.as_bytes()).await.unwrap();
            client.shutdown().await.unwrap();
            assert!(read_request(&mut server).await.is_none(), "{request}");
        }
    }

    #[test]
    fn parse_head_extracts_method_path_and_lowercased_headers() {
        let raw = "POST /media?x=1 HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer abc\r\nContent-Type: application/json\r\n\r\n";
        let h = parse_head(raw).unwrap();
        assert_eq!(h.method, "POST");
        assert_eq!(h.path, "/media"); // query stripped
        assert_eq!(h.headers.get("authorization").unwrap(), "Bearer abc");
        assert!(is_json(&h.headers));
    }

    #[test]
    fn bearer_ok_requires_exact_token() {
        let mut headers = HashMap::new();
        headers.insert("authorization".to_string(), "Bearer secret".to_string());
        assert!(bearer_ok(&headers, "secret"));
        assert!(!bearer_ok(&headers, "other"));
        assert!(!bearer_ok(&HashMap::new(), "secret"));
    }

    #[test]
    fn denies_physical_security_services_only() {
        assert!(is_denied_service("lock", "unlock"));
        assert!(is_denied_service("lock", "open"));
        assert!(is_denied_service("Lock", " UNLOCK "));
        assert!(is_denied_service("alarm_control_panel", "alarm_disarm"));
        assert!(is_denied_service("alarm_control_panel", "alarm_arm_away"));
        assert!(is_denied_service("alarm_control_panel", "alarm_arm_home"));
        assert!(is_denied_service("alarm_control_panel", "alarm_arm_night"));
        assert!(is_denied_service(
            "alarm_control_panel",
            "alarm_arm_vacation"
        ));
        // everything else stays callable (lights, media, locking a lock)
        assert!(!is_denied_service("lock", "lock"));
        assert!(!is_denied_service("light", "turn_on"));
        assert!(!is_denied_service("alarm_control_panel", "alarm_trigger"));
        assert!(!is_denied_service("media_player", "media_play"));
        assert!(!is_denied_service("", ""));
    }

    #[test]
    fn ha_target_check_rejects_denylist_bypasses_before_the_denylist() {
        // Encoded / suffixed variants of denied services would reach HA as `lock/unlock` etc. once
        // the URL is parsed (`?x` and `#` are cut off, `%6F` decodes) — they must never get through.
        for (domain, service) in [
            ("lock", "unlock?x"),
            ("alarm_control_panel", "alarm_disarm#"),
            ("lock", "unl%6Fck"),
            ("lock", "unlock/"),
            ("lo%63k", "unlock"),
            ("", "turn_on"),
            ("light", ""),
        ] {
            let (status, _) = ha_target_rejection(domain, service).expect(service);
            assert_eq!(status, "400 Bad Request", "{domain}.{service}");
        }
        let (status, _) = ha_target_rejection("lock", "unlock").unwrap();
        assert_eq!(status, "403 Forbidden");
        assert!(ha_target_rejection("light", "turn_on").is_none());
        // HA lowercases service names: mixed case is accepted, and still hits the denylist.
        assert!(ha_target_rejection("Light", "Turn_On").is_none());
        let (status, _) = ha_target_rejection("Lock", "UnLock").unwrap();
        assert_eq!(status, "403 Forbidden");
        assert!(ha_target_rejection("lock", "lock").is_none());
    }

    #[test]
    fn gen_token_is_64_hex_chars() {
        let t = gen_token();
        assert_eq!(t.len(), 64);
        assert!(t.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn now_playing_extracts_title_artist_status_and_skips_empty() {
        let records = vec![
            json!({
                "source": "Spotify",
                "last_media_update": { "Media": [ { "media": { "title": "Song", "artist": "Band" }, "playback": { "status": "Paused" } }, null ] },
                "last_model_update": { "Model": { "playback": { "status": "Playing" } } }
            }),
            // no media -> skipped
            json!({ "source": "x", "last_media_update": null, "last_model_update": null }),
        ];
        let np = now_playing_from_records(&records);
        assert_eq!(np.len(), 1);
        assert_eq!(np[0]["title"], "Song");
        assert_eq!(np[0]["artist"], "Band");
        // model playback wins over the media event's
        assert_eq!(np[0]["status"], "Playing");
        assert_eq!(np[0]["source"], "Spotify");
    }
}
