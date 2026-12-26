//! The AI provider abstraction — a server-side LLM proxy, PEER to ha.rs / mqtt.rs / stocks.rs.
//! One config (`plugins/llm.json`) holds the provider choice + endpoint + (secret) API key; the key
//! lives server-side ONLY and never crosses the bridge (mirrors the HA token rule). All outbound HTTP
//! is done here in reqwest — the webview CSP (`connect-src 'self' ipc:`) blocks a direct fetch to an
//! LLM host, so the frontend `invoke`s these commands instead.
//!
//! Three providers behind one shape, selected by `provider`:
//!   - `anthropic`: POST `/v1/messages`, `x-api-key` + `anthropic-version` headers, `system` is a top-level field, text in `content[].text`.
//!   - `openai`: POST `/chat/completions`, `Authorization: Bearer`, text in `choices[0].message.content`. Covers any OpenAI-compatible endpoint (Groq, OpenRouter, LM Studio, llama.cpp, Ollama's `/v1`) via a custom `base_url`.
//!   - `ollama`: POST `/api/chat`, keyless (local), text in `message.content`.
//!
//! Outer-ring adapter like its peers: the per-provider request/response/stream logic lives in pure
//! seams (`chat_endpoint`, `build_chat_body`, `parse_chat_text`, `parse_models`, `stream_event_from_line`,
//! `provider_error`) that are unit-tested without a socket. Two surfaces:
//!   - request/response: `llm_complete` (the workhorse — used by the layout assistant + briefing),
//!     `llm_test_connection`, `llm_list_models`.
//!   - streaming: `llm_stream` spawns a task that emits `llm_delta` events token-by-token; `llm_cancel`
//!     aborts an in-flight stream by id. Handles are tracked in the managed `LlmState`.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::async_runtime::{JoinHandle, Mutex};
use tauri::{AppHandle, Emitter, Manager, Runtime, State};

use widgetsack_core::log;

/// Streamed tokens ride their OWN event (not `telemetry`) because a chat transcript is a growing
/// whole-value, not a per-id sensor sample. The frontend `lib/llm/source.ts` listens here.
use widgetsack_core::bridge::LLM_DELTA_EVENT;

fn default_provider() -> String {
    "openai".to_string()
}
fn default_temperature() -> f64 {
    0.7
}
fn default_max_tokens() -> u32 {
    1024
}

/// Server-side AI provider config (`plugins/llm.json`). The `api_key` is the secret — it is written
/// here and NEVER serialized back to the webview (see `LlmStatus`). `#[serde(default)]` everywhere so
/// a partial / older file still parses (AGENTS.md forward-compat rule).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LlmConfig {
    #[serde(default = "default_provider")]
    pub provider: String,
    /// Empty means "use the provider's default base URL" (see `default_base_url`). Set this to point
    /// at a self-hosted / compatible endpoint (e.g. `http://localhost:11434` for Ollama).
    #[serde(default)]
    pub base_url: String,
    /// The secret. Stays in this struct + on disk only.
    #[serde(default)]
    pub api_key: String,
    #[serde(default)]
    pub model: String,
    /// Accept self-signed / invalid TLS (a local endpoint behind a self-signed cert). Mirrors the HA
    /// opt-in: drops BOTH cert and hostname checks.
    #[serde(default)]
    pub insecure: bool,
    #[serde(default = "default_temperature")]
    pub temperature: f64,
    #[serde(default = "default_max_tokens")]
    pub max_tokens: u32,
    /// Opt-in: run the local agent-control server (media/HA actuation over a localhost port). OFF by
    /// default — this opens a token-guarded 127.0.0.1 endpoint (see control.rs).
    #[serde(default)]
    pub agent_control: bool,
    /// Speech-to-text model (whisper-style); blank → `default_stt_model`.
    #[serde(default)]
    pub stt_model: String,
    /// Text-to-speech model (OpenAI-style `/audio/speech`); blank → the provider default (`tts-1`).
    #[serde(default)]
    pub tts_model: String,
    /// Text-to-speech voice (e.g. `alloy`); blank → the provider default.
    #[serde(default)]
    pub tts_voice: String,
}

/// One provider's stored settings inside the multi-provider config file. The provider id is the MAP
/// KEY in `LlmFile.providers`, so it isn't repeated here. Every field defaults so a partial / older
/// entry still parses. The `api_key` is the secret — written here, never serialized back to the webview.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct StoredProvider {
    #[serde(default)]
    pub base_url: String,
    #[serde(default)]
    pub api_key: String,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub insecure: bool,
    #[serde(default)]
    pub stt_model: String,
    #[serde(default)]
    pub tts_model: String,
    #[serde(default)]
    pub tts_voice: String,
}

/// The on-disk `plugins/llm.json` root (multi-provider): per-provider credentials/settings keyed by
/// provider id, an `active` selection, and the GLOBAL generation params (temperature / max tokens) +
/// the agent-control toggle. Authenticating several providers means each keeps its own entry, so
/// switching `active` never discards another's key. Legacy flat files migrate on load (`migrate_flat`).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LlmFile {
    #[serde(default = "default_provider")]
    pub active: String,
    #[serde(default)]
    pub providers: HashMap<String, StoredProvider>,
    #[serde(default = "default_temperature")]
    pub temperature: f64,
    #[serde(default = "default_max_tokens")]
    pub max_tokens: u32,
    #[serde(default)]
    pub agent_control: bool,
}

impl LlmFile {
    fn empty() -> Self {
        LlmFile {
            active: default_provider(),
            providers: HashMap::new(),
            temperature: default_temperature(),
            max_tokens: default_max_tokens(),
            agent_control: false,
        }
    }

    /// Resolve one provider's stored entry (or empty defaults) + the global params into the flat
    /// request config the HTTP seams consume.
    fn resolve(&self, provider: &str) -> LlmConfig {
        let p = self.providers.get(provider).cloned().unwrap_or_default();
        LlmConfig {
            provider: provider.to_string(),
            base_url: p.base_url,
            api_key: p.api_key,
            model: p.model,
            insecure: p.insecure,
            temperature: self.temperature,
            max_tokens: self.max_tokens,
            agent_control: self.agent_control,
            stt_model: p.stt_model,
            tts_model: p.tts_model,
            tts_voice: p.tts_voice,
        }
    }

    fn resolve_active(&self) -> LlmConfig {
        self.resolve(&self.active)
    }
}

/// Convert a legacy flat config (pre-multi-provider `plugins/llm.json`) into the providers-map shape:
/// its single provider becomes the one entry and the active selection. Pure — unit-tested.
fn migrate_flat(old: LlmConfig) -> LlmFile {
    let mut providers = HashMap::new();
    providers.insert(
        old.provider.clone(),
        StoredProvider {
            base_url: old.base_url,
            api_key: old.api_key,
            model: old.model,
            insecure: old.insecure,
            stt_model: old.stt_model,
            tts_model: old.tts_model,
            tts_voice: old.tts_voice,
        },
    );
    LlmFile {
        active: old.provider,
        providers,
        temperature: old.temperature,
        max_tokens: old.max_tokens,
        agent_control: old.agent_control,
    }
}

/// Parse the on-disk JSON, accepting BOTH the new providers-map shape and the legacy flat shape (a file
/// with no `providers` key). Keeps old configs working without a manual migration. Pure — unit-tested.
fn parse_config_json(txt: &str) -> Result<LlmFile, String> {
    let v: Value = serde_json::from_str(txt).map_err(|e| e.to_string())?;
    if v.get("providers").is_some() {
        serde_json::from_value(v).map_err(|e| e.to_string())
    } else {
        let old: LlmConfig = serde_json::from_value(v).map_err(|e| e.to_string())?;
        Ok(migrate_flat(old))
    }
}

/// One provider's NON-SECRET status — everything the webview may learn EXCEPT the key (only `has_key`).
/// camelCase on the wire (matches `ProviderStatus` in `llm-types.ts`).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderStatus {
    /// The EFFECTIVE base url (the provider default when none is set), so the UI can show it.
    pub base_url: String,
    pub model: String,
    /// Whether a key is on file — the only thing the UI learns about the secret.
    pub has_key: bool,
    pub insecure: bool,
    pub stt_model: String,
    pub tts_model: String,
    pub tts_voice: String,
}

/// What the webview is allowed to learn — every configured provider's non-secret status (so the UI can
/// switch the active provider without losing the others' settings), the active selection, and the
/// global generation params. Deliberately WITHOUT any api_key. camelCase on the wire (`llm-types.ts`).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmStatus {
    /// Usable: the ACTIVE provider is keyless (ollama) or has a saved key.
    pub configured: bool,
    /// The active provider id.
    pub active: String,
    /// Per-provider non-secret status, keyed by provider id (only the configured ones).
    pub providers: HashMap<String, ProviderStatus>,
    pub temperature: f64,
    pub max_tokens: u32,
    /// Whether the opt-in agent-control server is enabled (global).
    pub agent_control: bool,
}

/// Result of a successful `llm_test_connection` — the model that answered + a short echo of its reply.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmTestResult {
    pub model: String,
    pub reply: String,
}

/// One selectable model from `llm_list_models`.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmModel {
    pub id: String,
    pub label: String,
}

/// One chat turn the webview sends in. `role` ∈ {system,user,assistant}; the provider mapping
/// (e.g. anthropic lifts `system` out of the list) happens in `build_chat_body`.
#[derive(Clone, Debug, Deserialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

/// One streamed delta emitted over `llm_delta`. camelCase on the wire (mirrors `LlmDelta` in
/// `core/llm.ts`). `done` marks the final frame; `error` is set instead of `token` on failure.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LlmDelta {
    request_id: String,
    token: String,
    done: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

/// Managed state: in-flight stream tasks keyed by their request id, so `llm_cancel` can abort one.
/// Each entry pairs the handle with a monotonic generation so a completing task only reclaims its OWN
/// slot (not one a same-id restart just inserted). `gen` hands out those generations.
#[derive(Default)]
pub struct LlmState {
    streams: Mutex<HashMap<String, (u64, JoinHandle<()>)>>,
    next_gen: AtomicU64,
}

// ---- config I/O (server-side; api_key never leaves) ----

/// Held while a command reads, changes and writes `llm.json`, so two at once can't lose one's change.
static LLM_FILE_WRITE: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn llm_config_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = crate::config_root(app)?;
    Ok(dir.join("plugins").join("llm.json"))
}

/// Read the multi-provider `plugins/llm.json` (migrating a legacy flat file), or `None` if it doesn't
/// exist.
pub fn load_llm_file<R: Runtime>(app: &AppHandle<R>) -> Result<Option<LlmFile>, String> {
    let path = llm_config_path(app)?;
    widgetsack_core::secure_config::read(&path)?
        .map(|txt| parse_config_json(&txt))
        .transpose()
}

/// The resolved ACTIVE provider config (the flat request config the HTTP seams consume), or `None`
/// when nothing is saved. Peers (control.rs) read `.agent_control` from this.
pub fn load_llm_config<R: Runtime>(app: &AppHandle<R>) -> Result<Option<LlmConfig>, String> {
    Ok(load_llm_file(app)?.map(|f| f.resolve_active()))
}

// ---- pure seams (unit-tested, no I/O) ----

/// Whether the provider needs an API key. Ollama is local/keyless; everything else is keyed.
fn needs_key(provider: &str) -> bool {
    !matches!(provider, "ollama")
}

/// The default base URL for a provider (used when the config leaves `base_url` blank).
fn default_base_url(provider: &str) -> &'static str {
    match provider {
        "anthropic" => "https://api.anthropic.com",
        "ollama" => "http://localhost:11434",
        // openai + any OpenAI-compatible default
        _ => "https://api.openai.com/v1",
    }
}

/// The effective base URL for a provider (override, else the provider default), trailing slash stripped.
fn effective_base_of(provider: &str, base_url: &str) -> String {
    let b = base_url.trim().trim_end_matches('/');
    if b.is_empty() {
        default_base_url(provider).to_string()
    } else {
        b.to_string()
    }
}

/// The effective base URL of a resolved config.
fn effective_base(cfg: &LlmConfig) -> String {
    effective_base_of(&cfg.provider, &cfg.base_url)
}

/// The chat-completion endpoint for a provider given its (already-normalized) base URL.
fn chat_endpoint(provider: &str, base: &str) -> String {
    match provider {
        "anthropic" => format!("{base}/v1/messages"),
        "ollama" => format!("{base}/api/chat"),
        _ => format!("{base}/chat/completions"),
    }
}

/// The model-list endpoint (GET) for a provider.
fn models_endpoint(provider: &str, base: &str) -> String {
    match provider {
        "anthropic" => format!("{base}/v1/models"),
        "ollama" => format!("{base}/api/tags"),
        _ => format!("{base}/models"),
    }
}

/// The OpenAI-style speech-to-text endpoint (whisper). anthropic + ollama have none.
fn transcribe_endpoint(base: &str) -> String {
    format!("{base}/audio/transcriptions")
}

/// Whether the provider exposes an OpenAI-style transcription endpoint. anthropic + ollama do not.
fn supports_transcription(provider: &str) -> bool {
    !matches!(provider, "anthropic" | "ollama")
}

/// A file extension for the recorded audio's mime type (the API infers the format from the filename).
fn mime_ext(mime: &str) -> &'static str {
    if mime.contains("webm") {
        "webm"
    } else if mime.contains("ogg") {
        "ogg"
    } else if mime.contains("wav") {
        "wav"
    } else if mime.contains("mp4") || mime.contains("m4a") || mime.contains("mpeg") {
        "m4a"
    } else {
        "webm"
    }
}

/// The form field for the spoken language: OpenAI's newer models take a list.
fn language_field(model: &str) -> &'static str {
    if model == "gpt-transcribe" {
        "languages[]"
    } else {
        "language"
    }
}

/// Pull the transcript text out of a transcription response (`{ "text": "..." }`).
fn parse_transcription(v: &Value) -> Option<String> {
    v["text"]
        .as_str()
        .map(str::to_string)
        .filter(|s| !s.is_empty())
}

/// The OpenAI-style text-to-speech endpoint. Shares `supports_transcription`'s provider gate (the same
/// OpenAI-compatible providers expose `/audio/speech`); anthropic + ollama have none.
fn tts_endpoint(base: &str) -> String {
    format!("{base}/audio/speech")
}

/// Whether the provider exposes an OpenAI-style text-to-speech endpoint (same set as transcription).
fn supports_tts(provider: &str) -> bool {
    supports_transcription(provider)
}

/// Sensible default TTS model / voice when the user hasn't picked one (OpenAI's defaults).
fn default_tts_model() -> &'static str {
    "tts-1"
}
fn default_tts_voice() -> &'static str {
    "alloy"
}

/// Build the JSON body for an OpenAI-style `/audio/speech` request. `response_format` mp3 so the
/// webview can play the bytes via an <audio> element. Pure — unit-tested.
fn build_tts_body(model: &str, voice: &str, text: &str) -> Value {
    json!({ "model": model, "voice": voice, "input": text, "response_format": "mp3" })
}

/// Synthesized audio handed back to the webview: raw bytes + their mime type (so the frontend can build
/// a Blob and play it). camelCase on the wire (mirrors `LlmAudio` in `llm-types.ts`).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LlmAudio {
    pub audio: Vec<u8>,
    pub mime: String,
}

/// A reasonable default model name per provider when the user hasn't picked one (a starting point — the
/// user configures the real one). Names drift, so this is best-effort, not authoritative.
fn default_model(provider: &str) -> &'static str {
    match provider {
        "anthropic" => "claude-sonnet-5-6",
        "ollama" => "llama3.2",
        _ => "gpt-6-luna",
    }
}

/// Speech to text when none is picked. Other OpenAI-style servers know Whisper's name.
fn default_stt_model(cfg: &LlmConfig) -> &'static str {
    if on_default_server(cfg) {
        "gpt-transcribe"
    } else {
        "whisper-1"
    }
}

/// What earlier versions wrote into the settings as the default. Their makers retire them (OpenAI's in
/// January and February 2027), so on the maker's own server they stand for today's default.
const FORMER_DEFAULTS: [&str; 3] = ["claude-sonnet-4-5", "gpt-4o-mini", "whisper-1"];

fn on_default_server(cfg: &LlmConfig) -> bool {
    effective_base(cfg) == default_base_url(&cfg.provider)
}

fn picked_model<'a>(cfg: &LlmConfig, model: &'a str) -> Option<&'a str> {
    let model = model.trim();
    let former = FORMER_DEFAULTS.contains(&model) && on_default_server(cfg);
    (!model.is_empty() && !former).then_some(model)
}

fn model_or_default(cfg: &LlmConfig) -> String {
    picked_model(cfg, &cfg.model)
        .unwrap_or_else(|| default_model(&cfg.provider))
        .to_string()
}

/// Map the incoming messages to a provider's wire array. For anthropic, system turns are EXCLUDED
/// (they are lifted into the top-level `system` field by `build_chat_body`) and any non-`assistant`
/// role is coerced to `user` (anthropic only accepts user/assistant in the list).
fn messages_json(provider: &str, messages: &[ChatMessage]) -> Vec<Value> {
    messages
        .iter()
        .filter(|m| !(provider == "anthropic" && m.role == "system"))
        .map(|m| {
            let role = if provider == "anthropic" && m.role != "assistant" {
                "user"
            } else {
                m.role.as_str()
            };
            json!({ "role": role, "content": m.content })
        })
        .collect()
}

/// Concatenate all `system`-role messages (anthropic carries the system prompt out-of-band).
fn system_text(messages: &[ChatMessage]) -> String {
    messages
        .iter()
        .filter(|m| m.role == "system")
        .map(|m| m.content.as_str())
        .collect::<Vec<_>>()
        .join("\n\n")
}

/// Build the JSON request body for a chat completion, per provider.
fn build_chat_body(
    provider: &str,
    model: &str,
    messages: &[ChatMessage],
    temperature: f64,
    max_tokens: u32,
    stream: bool,
) -> Value {
    match provider {
        "anthropic" => {
            let mut body = json!({
                "model": model,
                "stream": stream,
                "messages": messages_json(provider, messages),
            });
            if claude_takes_temperature(model) {
                body["max_tokens"] = json!(max_tokens);
                // The API's limit is 1; the setting goes up to 2 for OpenAI.
                body["temperature"] = json!(temperature.min(1.0));
            } else {
                body["max_tokens"] = json!(max_tokens.saturating_add(THINKING_ROOM));
                if max_tokens < SHORT_ANSWER {
                    body["output_config"] = json!({ "effort": "low" });
                }
            }
            let sys = system_text(messages);
            if !sys.is_empty() {
                body["system"] = json!(sys);
            }
            body
        }
        "ollama" => json!({
            "model": model,
            "messages": messages_json(provider, messages),
            "stream": stream,
            "options": { "temperature": temperature, "num_predict": max_tokens },
        }),
        _ => {
            let mut body = json!({
                "model": model,
                "messages": messages_json(provider, messages),
                "stream": stream,
            });
            if uses_completion_tokens(model) {
                // Next-gen / reasoning OpenAI models (gpt-5*, o-series) REJECT the legacy `max_tokens`
                // ("use max_completion_tokens instead") and also reject a non-default `temperature`, so
                // send the new field and omit temperature — otherwise every request 400s.
                body["max_completion_tokens"] = json!(max_tokens.saturating_add(THINKING_ROOM));
            } else {
                body["temperature"] = json!(temperature);
                body["max_tokens"] = json!(max_tokens);
            }
            body
        }
    }
}

/// Models that think count it against the same limit as the reply. Without room for it, a short limit
/// is used up before the first word.
const THINKING_ROOM: u32 = 4096;
/// Below this limit a caller wants a line or two, which needs little thinking.
const SHORT_ANSWER: u32 = 512;

/// Whether a Claude model still accepts `temperature`: the 4.6 generation and older. Newer ones refuse
/// the whole request, and so may any name that isn't known here.
fn claude_takes_temperature(model: &str) -> bool {
    let m = model.trim();
    [
        "claude-2",
        "claude-3",
        "claude-opus-4-0",
        "claude-opus-4-1",
        "claude-opus-4-2025",
        "claude-opus-4-5",
        "claude-opus-4-6",
        "claude-sonnet-4",
        "claude-haiku-4",
    ]
    .iter()
    .any(|known| m.starts_with(known))
}

/// Whether an OpenAI-style model needs `max_completion_tokens` (and no custom temperature) instead of
/// the legacy `max_tokens`: the o-series, and GPT-5 and later. Older models (gpt-4o…) and most
/// OpenAI-compatible servers still take `max_tokens`.
fn uses_completion_tokens(model: &str) -> bool {
    let m = model.trim();
    let number = |rest: &str| -> Option<u32> {
        let digits = rest.find(|c: char| !c.is_ascii_digit());
        rest[..digits.unwrap_or(rest.len())].parse().ok()
    };
    m.strip_prefix("gpt-")
        .and_then(number)
        .is_some_and(|n| n >= 5)
        || m.strip_prefix('o').and_then(number).is_some()
}

/// Why a reply holds nothing usable, when the model says so.
fn refusal(provider: &str, v: &Value) -> Option<String> {
    let refused = match provider {
        "anthropic" => v["stop_reason"] == "refusal" || v["delta"]["stop_reason"] == "refusal",
        "ollama" => false,
        _ => v["choices"][0]["finish_reason"] == "content_filter",
    };
    refused.then(|| "the model declined to answer this".to_string())
}

/// Extract the assistant's reply text from a non-streamed response body, per provider.
fn parse_chat_text(provider: &str, v: &Value) -> Option<String> {
    let text = match provider {
        "anthropic" => v["content"]
            .as_array()
            .map(|blocks| {
                blocks
                    .iter()
                    .filter_map(|b| b["text"].as_str())
                    .collect::<Vec<_>>()
                    .join("")
            })
            .unwrap_or_default(),
        "ollama" => v["message"]["content"].as_str().unwrap_or("").to_string(),
        _ => v["choices"][0]["message"]["content"]
            .as_str()
            .unwrap_or("")
            .to_string(),
    };
    if text.is_empty() { None } else { Some(text) }
}

/// Pull a human-readable error message out of an error response body (best-effort).
fn provider_error(v: &Value) -> Option<String> {
    v["error"]["message"]
        .as_str()
        .or_else(|| v["error"].as_str())
        .or_else(|| v["message"].as_str())
        .map(String::from)
}

/// Map a model-list response body to selectable models, per provider.
fn parse_models(provider: &str, v: &Value) -> Vec<LlmModel> {
    let ids: Vec<String> = match provider {
        "ollama" => v["models"]
            .as_array()
            .map(|a| {
                a.iter()
                    .filter_map(|m| m["name"].as_str().map(String::from))
                    .collect()
            })
            .unwrap_or_default(),
        // anthropic + openai both use `data: [{ id }]`
        _ => v["data"]
            .as_array()
            .map(|a| {
                a.iter()
                    .filter_map(|m| m["id"].as_str().map(String::from))
                    .collect()
            })
            .unwrap_or_default(),
    };
    ids.into_iter()
        .map(|id| LlmModel {
            label: id.clone(),
            id,
        })
        .collect()
}

/// What a single line of a streamed response means.
#[derive(Debug, PartialEq)]
enum StreamEvent {
    Token(String),
    Done,
    Ignore,
    Error(String),
}

/// Parse ONE line of a streamed body into a `StreamEvent`. SSE providers (anthropic/openai) prefix
/// payloads with `data: `; ollama emits a raw JSON object per line. Pure — the task owns the buffering.
fn stream_event_from_line(provider: &str, line: &str) -> StreamEvent {
    let line = line.trim();
    if line.is_empty() {
        return StreamEvent::Ignore;
    }
    if provider == "ollama" {
        let Ok(v) = serde_json::from_str::<Value>(line) else {
            return StreamEvent::Ignore;
        };
        if let Some(message) = provider_error(&v) {
            return StreamEvent::Error(message);
        }
        if v["done"].as_bool() == Some(true) {
            return StreamEvent::Done;
        }
        return match v["message"]["content"].as_str() {
            Some(t) if !t.is_empty() => StreamEvent::Token(t.to_string()),
            _ => StreamEvent::Ignore,
        };
    }
    // SSE
    let Some(rest) = line.strip_prefix("data:") else {
        return StreamEvent::Ignore; // `event:` / comment lines
    };
    let rest = rest.trim();
    if rest == "[DONE]" {
        return StreamEvent::Done;
    }
    let Ok(v) = serde_json::from_str::<Value>(rest) else {
        return StreamEvent::Ignore;
    };
    if let Some(message) = provider_error(&v) {
        return StreamEvent::Error(message);
    }
    if let Some(declined) = refusal(provider, &v) {
        return StreamEvent::Error(declined);
    }
    if provider == "anthropic" {
        match v["type"].as_str() {
            Some("message_stop") => StreamEvent::Done,
            Some("content_block_delta") => match v["delta"]["text"].as_str() {
                Some(t) => StreamEvent::Token(t.to_string()),
                None => StreamEvent::Ignore,
            },
            _ => StreamEvent::Ignore,
        }
    } else {
        match v["choices"][0]["delta"]["content"].as_str() {
            Some(t) if !t.is_empty() => StreamEvent::Token(t.to_string()),
            _ => StreamEvent::Ignore,
        }
    }
}

const STREAM_LINE_LIMIT: usize = 1024 * 1024;
const STREAM_BODY_LIMIT: usize = 64 * 1024 * 1024;

fn stream_events_from_chunk(
    provider: &str,
    pending: &mut Vec<u8>,
    total: &mut usize,
    bytes: &[u8],
) -> Result<Vec<StreamEvent>, String> {
    if bytes.len() > STREAM_BODY_LIMIT.saturating_sub(*total) {
        return Err("AI response exceeded the 64 MiB stream limit".into());
    }
    *total += bytes.len();
    let mut events = Vec::new();
    for part in bytes.split_inclusive(|&b| b == b'\n') {
        if part.len() > STREAM_LINE_LIMIT.saturating_sub(pending.len()) {
            return Err("AI response exceeded the 1 MiB line limit".into());
        }
        pending.extend_from_slice(part);
        if part.last() == Some(&b'\n') {
            let event = stream_event_from_line(provider, &String::from_utf8_lossy(pending));
            pending.clear();
            let terminal = matches!(event, StreamEvent::Done | StreamEvent::Error(_));
            events.push(event);
            if terminal {
                break;
            }
        }
    }
    Ok(events)
}

const AI_JSON_LIMIT: usize = 16 * 1024 * 1024;
const AI_ERROR_LIMIT: usize = 256 * 1024;
const AI_AUDIO_LIMIT: usize = 32 * 1024 * 1024;

async fn read_ai_body(response: reqwest::Response, limit: usize) -> Result<Vec<u8>, String> {
    widgetsack_core::http_response::read_body(response, limit).await
}

async fn read_ai_text(response: reqwest::Response, limit: usize) -> Result<String, String> {
    let body = read_ai_body(response, limit).await?;
    Ok(String::from_utf8_lossy(&body).into_owned())
}

fn ai_request_error(error: reqwest::Error) -> String {
    widgetsack_core::http_response::request_error(error)
}

// ---- HTTP ----

/// A reqwest client honouring the `insecure` opt-in (mirrors ha_http_client). The 120s limit is an
/// IDLE timeout per read, not a total deadline: a slow local model may stream for minutes.
fn llm_http_client(insecure: bool) -> Result<reqwest::Client, String> {
    llm_http_client_with(insecure, Duration::from_secs(120))
}

/// Total deadline for the NON-streaming calls (one-shot completion, model list, transcription,
/// speech). The streaming chat has no total deadline — only the client's per-read idle timeout —
/// so a slow local model can keep generating for as long as it keeps sending.
const NON_STREAM_TIMEOUT: Duration = Duration::from_secs(600);

/// PURE SEAM: a redirect the LLM client may follow. Anthropic's key travels in a custom
/// `x-api-key` header, which reqwest does not strip on a cross-host redirect (it only strips
/// Authorization/Cookie), so the host must never change. Allowed: the same origin, or an upgrade
/// of the same host from http to https (a local TLS proxy in front of Ollama), where the port may
/// change too. Never a downgrade to http, and never another port on the same scheme.
fn redirect_allowed(from: &reqwest::Url, to: &reqwest::Url) -> bool {
    if from.host_str() != to.host_str() {
        return false;
    }
    match (from.scheme(), to.scheme()) {
        (a, b) if a == b => from.port_or_known_default() == to.port_or_known_default(),
        ("http", "https") => true,
        _ => false,
    }
}

fn llm_http_client_with(insecure: bool, idle: Duration) -> Result<reqwest::Client, String> {
    let mut builder = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            let allowed = attempt.previous().len() < 5
                && attempt
                    .previous()
                    .last()
                    .is_some_and(|from| redirect_allowed(from, attempt.url()));
            if allowed {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .connect_timeout(Duration::from_secs(15))
        // Idle limit between reads. No client-wide total deadline: it would cut off a long
        // streamed generation; one-shot calls set `NON_STREAM_TIMEOUT` per request instead.
        .read_timeout(idle);
    if insecure {
        builder = builder
            .danger_accept_invalid_certs(true)
            .danger_accept_invalid_hostnames(true);
    }
    builder.build().map_err(|e| e.to_string())
}

/// Attach the provider's auth headers to a request. The key never leaves this process.
fn apply_auth(
    rb: reqwest::RequestBuilder,
    provider: &str,
    api_key: &str,
) -> reqwest::RequestBuilder {
    match provider {
        "anthropic" => rb
            .header("x-api-key", api_key)
            .header("anthropic-version", "2023-06-01"),
        "ollama" => rb, // keyless
        _ => rb.bearer_auth(api_key),
    }
}

/// A non-streamed chat completion. Loads nothing — the caller passes a resolved config.
async fn chat_once(cfg: &LlmConfig, messages: &[ChatMessage]) -> Result<String, String> {
    if needs_key(&cfg.provider) && cfg.api_key.trim().is_empty() {
        return Err("no API key configured — set one in the AI Provider settings".into());
    }
    check_request_base_url(&cfg.provider, &cfg.base_url)?;
    let base = effective_base(cfg);
    let url = chat_endpoint(&cfg.provider, &base);
    let body = build_chat_body(
        &cfg.provider,
        &model_or_default(cfg),
        messages,
        cfg.temperature,
        cfg.max_tokens,
        false,
    );
    let client = llm_http_client(cfg.insecure)?;
    let resp = apply_auth(client.post(&url), &cfg.provider, &cfg.api_key)
        .json(&body)
        .timeout(NON_STREAM_TIMEOUT)
        .send()
        .await
        .map_err(ai_request_error)?;
    // Read the body as text first so a NON-JSON error (a proxy 502, an HTML block page, a wrong base
    // URL) surfaces the HTTP status instead of a confusing serde "expected value" error. Mirrors the
    // streaming path's error handling.
    let status = resp.status();
    let limit = if status.is_success() {
        AI_JSON_LIMIT
    } else {
        AI_ERROR_LIMIT
    };
    let body = read_ai_text(resp, limit).await?;
    if !status.is_success() {
        let msg = serde_json::from_str::<Value>(&body)
            .ok()
            .and_then(|v| provider_error(&v))
            .unwrap_or_else(|| format!("LLM request failed: HTTP {status}"));
        return Err(msg);
    }
    let v: Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
    if let Some(declined) = refusal(&cfg.provider, &v) {
        return Err(declined);
    }
    parse_chat_text(&cfg.provider, &v).ok_or_else(|| "the model returned no text".into())
}

/// PURE SEAM: may an ad-hoc (unsaved) request with a BLANK key fall back to the provider's SAVED key?
/// Only when it would go to the same place the key was saved for: the effective base URL must equal
/// the saved one, and the request must not switch TLS verification off. Otherwise a caller (a
/// compromised webview, a hostile page in an unsandboxed frame with a bridge) could point `base_url`
/// at its own host and have us send the stored secret there — so an explicit key is required.
fn key_fallback_allowed(saved_base: &str, requested_base: &str, insecure: bool) -> bool {
    !insecure && saved_base.trim_end_matches('/') == requested_base.trim_end_matches('/')
}

/// Whether `host` is this PC or the local network: loopback, private/link-local addresses, or a
/// `.local` / `.lan` / `.home.arpa` name (a model server on another machine at home). Pure.
fn local_host(host: &str) -> bool {
    let h = host
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_ascii_lowercase(); // IPv6 literal brackets
    if h == "localhost"
        || [".localhost", ".local", ".lan", ".home.arpa"]
            .iter()
            .any(|s| h.ends_with(s))
    {
        return true;
    }
    match h.parse::<std::net::IpAddr>() {
        Ok(std::net::IpAddr::V4(ip)) => ip.is_loopback() || ip.is_private() || ip.is_link_local(),
        Ok(std::net::IpAddr::V6(ip)) => {
            ip.is_loopback() || ip.is_unique_local() || ip.is_unicast_link_local()
        }
        Err(_) => false,
    }
}

/// PURE SEAM: a `base_url` that will carry a key must be `https://`; `http://` is accepted ONLY for
/// this PC or the local network (`local_host` — a local Ollama / LM Studio), so an API key is never
/// sent in the clear across the internet. Blank means "the provider default" (always fine).
fn check_base_url(base_url: &str) -> Result<(), String> {
    let b = base_url.trim();
    if b.is_empty() {
        return Ok(());
    }
    let u = reqwest::Url::parse(b).map_err(|e| format!("invalid base URL: {e}"))?;
    match u.scheme() {
        "https" => Ok(()),
        "http" => {
            if u.host_str().is_some_and(local_host) {
                Ok(())
            } else {
                Err("base URL must be https:// (plain http:// is only allowed for this PC or the local network)".into())
            }
        }
        other => Err(format!("base URL must be https:// (got {other}://)")),
    }
}

/// PURE SEAM: the save-time twin of `check_base_url` + `key_fallback_allowed`. When the saved entry
/// will hold a key, its target must be https:// (or loopback http://), and a BLANK incoming key may keep
/// the saved one only for the saved base URL with TLS verification on. Keyless entries have nothing to
/// protect, so a LAN `http://` Ollama stays saveable.
fn check_saved_key_target(
    provider: &str,
    saved: Option<&StoredProvider>,
    base_url: &str,
    insecure: bool,
    incoming_key: &str,
) -> Result<(), String> {
    let saved_key = saved.is_some_and(|s| !s.api_key.trim().is_empty());
    if !needs_key(provider) || (incoming_key.is_empty() && !saved_key) {
        return Ok(());
    }
    check_base_url(base_url)?;
    let saved_base = effective_base_of(provider, saved.map_or("", |s| &s.base_url));
    if incoming_key.is_empty()
        && !key_fallback_allowed(
            &saved_base,
            &effective_base_of(provider, base_url),
            // Only a NEW switch to insecure TLS needs the key re-entered.
            insecure && !saved.is_some_and(|s| s.insecure),
        )
    {
        return Err(
            "enter the API key again to save a different base URL or an insecure connection".into(),
        );
    }
    Ok(())
}

/// Validate an ad-hoc base URL only when the request can carry a key; keyless providers send none.
fn check_request_base_url(provider: &str, base_url: &str) -> Result<(), String> {
    if needs_key(provider) {
        check_base_url(base_url)
    } else {
        Ok(())
    }
}

/// Resolve the api_key for an ad-hoc (UNSAVED) request to `provider`: a blank incoming key means "use
/// that provider's saved one" (the UI holds the key write-only, so testing a changed model must reuse
/// the stored secret) — but ONLY when the request targets the saved base URL with TLS verification on
/// (`key_fallback_allowed`); a changed URL or `insecure` needs an explicit key.
fn resolve_key<R: Runtime>(
    app: &AppHandle<R>,
    provider: &str,
    incoming: String,
    requested_base: &str,
    insecure: bool,
) -> Result<String, String> {
    if !incoming.is_empty() {
        return Ok(incoming);
    }
    let Some(saved) = load_llm_file(app)?.and_then(|f| f.providers.get(provider).cloned()) else {
        return Ok(String::new());
    };
    if saved.api_key.trim().is_empty() {
        return Ok(String::new());
    }
    let saved_base = effective_base_of(provider, &saved.base_url);
    if !key_fallback_allowed(&saved_base, requested_base, insecure) {
        return Err(
            "enter the API key explicitly to test a different base URL or an insecure connection"
                .into(),
        );
    }
    Ok(saved.api_key)
}

// ---- Tauri commands ----

/// Persist ONLY the global agent-control toggle. The toggle applies immediately, so it must not save
/// (or activate) whatever unsaved provider/base URL/key the settings form currently shows. Studio-only.
#[tauri::command]
pub async fn set_agent_control(
    window: tauri::WebviewWindow,
    app: AppHandle,
    enabled: bool,
) -> Result<(), String> {
    if window.label() != "studio" {
        return Err("set_agent_control is only allowed from the studio window".into());
    }
    let path = llm_config_path(&app)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let _write = LLM_FILE_WRITE.lock().unwrap_or_else(|e| e.into_inner());
    let mut file = load_llm_file(&app)?.unwrap_or_else(LlmFile::empty);
    file.agent_control = enabled;
    let txt = serde_json::to_string_pretty(&file).map_err(|e| e.to_string())?;
    widgetsack_core::secure_config::write(&path, &txt)
}

/// Persist one provider's entry in `plugins/llm.json` and make it the ACTIVE provider (creates
/// `plugins/`). The api_key is written server-side only; a blank `api_key` keeps that provider's
/// previously-saved one (write-only UI). Other providers' entries are preserved untouched, so several
/// can stay authenticated at once. `temperature`/`max_tokens`/`agent_control` are global. Studio-only.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn save_llm_config(
    window: tauri::WebviewWindow,
    app: AppHandle,
    provider: String,
    base_url: Option<String>,
    api_key: String,
    model: Option<String>,
    insecure: Option<bool>,
    temperature: Option<f64>,
    max_tokens: Option<u32>,
    agent_control: Option<bool>,
    stt_model: Option<String>,
    tts_model: Option<String>,
    tts_voice: Option<String>,
) -> Result<(), String> {
    if window.label() != "studio" {
        return Err("save_llm_config is only allowed from the studio window".into());
    }
    let path = llm_config_path(&app)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let id = if provider.is_empty() {
        default_provider()
    } else {
        provider
    };
    let _write = LLM_FILE_WRITE.lock().unwrap_or_else(|e| e.into_inner());
    let mut file = load_llm_file(&app)?.unwrap_or_else(LlmFile::empty);
    // Merge into THIS provider's entry — leave the others (and their keys) alone.
    let saved = file.providers.get(&id);
    check_saved_key_target(
        &id,
        saved,
        base_url
            .as_deref()
            .unwrap_or_else(|| saved.map_or("", |s| &s.base_url)),
        insecure.unwrap_or_else(|| saved.is_some_and(|s| s.insecure)),
        &api_key,
    )?;
    let mut entry = saved.cloned().unwrap_or_default();
    if !api_key.is_empty() {
        entry.api_key = api_key; // blank keeps the saved one
    }
    if let Some(b) = base_url {
        entry.base_url = b;
    }
    if let Some(m) = model {
        entry.model = m;
    }
    if let Some(i) = insecure {
        entry.insecure = i;
    }
    if let Some(s) = stt_model {
        entry.stt_model = s;
    }
    if let Some(t) = tts_model {
        entry.tts_model = t;
    }
    if let Some(v) = tts_voice {
        entry.tts_voice = v;
    }
    file.providers.insert(id.clone(), entry);
    file.active = id;
    if let Some(t) = temperature {
        file.temperature = t;
    }
    if let Some(m) = max_tokens {
        file.max_tokens = m;
    }
    if let Some(a) = agent_control {
        file.agent_control = a;
    }
    let txt = serde_json::to_string_pretty(&file).map_err(|e| e.to_string())?;
    widgetsack_core::secure_config::write(&path, &txt)?;
    let _ = app.emit(widgetsack_core::bridge::LLM_CONFIG_CHANGED_EVENT, ());
    Ok(())
}

/// Forget `provider`'s saved API key, keeping the rest of its entry (URL / model / audio) and every
/// other provider untouched. Returns whether a key was actually removed. Pure — unit-tested.
fn clear_provider_key(file: &mut LlmFile, provider: &str) -> bool {
    match file.providers.get_mut(provider) {
        Some(entry) if !entry.api_key.is_empty() => {
            entry.api_key.clear();
            true
        }
        _ => false,
    }
}

/// Remove one provider's saved API key from `plugins/llm.json` (the settings form's "Clear saved
/// key"). A no-op when nothing is saved. Studio-only, like every other settings write.
#[tauri::command]
pub async fn llm_clear_key(
    window: tauri::WebviewWindow,
    app: AppHandle,
    provider: String,
) -> Result<(), String> {
    if window.label() != "studio" {
        return Err("llm_clear_key is only allowed from the studio window".into());
    }
    let _write = LLM_FILE_WRITE.lock().unwrap_or_else(|e| e.into_inner());
    let Some(mut file) = load_llm_file(&app)? else {
        return Ok(());
    };
    if !clear_provider_key(&mut file, &provider) {
        return Ok(());
    }
    let txt = serde_json::to_string_pretty(&file).map_err(|e| e.to_string())?;
    widgetsack_core::secure_config::write(&llm_config_path(&app)?, &txt)?;
    let _ = app.emit(widgetsack_core::bridge::LLM_CONFIG_CHANGED_EVENT, ());
    Ok(())
}

/// The (non-secret) config for EVERY configured provider + the active selection — never any api_key,
/// only per-provider `has_key`. The UI uses the map to switch the active provider without a round-trip.
#[tauri::command]
pub async fn llm_config_status<R: Runtime>(app: AppHandle<R>) -> Result<LlmStatus, String> {
    // The file read + DPAPI decrypt run on the blocking pool: a sync command would do them on
    // the UI thread, and this is polled by every window's settings/status probe.
    let file = tokio::task::spawn_blocking(move || load_llm_file(&app))
        .await
        .map_err(|e| e.to_string())??
        .unwrap_or_else(LlmFile::empty);
    let providers = file
        .providers
        .iter()
        .map(|(id, p)| {
            (
                id.clone(),
                ProviderStatus {
                    base_url: effective_base_of(id, &p.base_url),
                    model: p.model.clone(),
                    has_key: !p.api_key.trim().is_empty(),
                    insecure: p.insecure,
                    stt_model: p.stt_model.clone(),
                    tts_model: p.tts_model.clone(),
                    tts_voice: p.tts_voice.clone(),
                },
            )
        })
        .collect();
    let active_has_key = file
        .providers
        .get(&file.active)
        .map(|p| !p.api_key.trim().is_empty())
        .unwrap_or(false);
    Ok(LlmStatus {
        configured: !needs_key(&file.active) || active_has_key,
        active: file.active,
        providers,
        temperature: file.temperature,
        max_tokens: file.max_tokens,
        agent_control: file.agent_control,
    })
}

/// Validate an UNSAVED provider/url/key/model by sending a tiny prompt, so the settings UI can tell
/// "bad key" / "unreachable" / "wrong model" apart before persisting. Studio-only.
#[tauri::command]
pub async fn llm_test_connection(
    window: tauri::WebviewWindow,
    app: AppHandle,
    provider: String,
    base_url: Option<String>,
    api_key: String,
    model: Option<String>,
    insecure: Option<bool>,
) -> Result<LlmTestResult, String> {
    if window.label() != "studio" {
        return Err("llm_test_connection is only allowed from the studio window".into());
    }
    let id = if provider.is_empty() {
        default_provider()
    } else {
        provider
    };
    let base_url = base_url.unwrap_or_default();
    check_request_base_url(&id, &base_url)?;
    let insecure = insecure.unwrap_or(false);
    let requested_base = effective_base_of(&id, &base_url);
    let cfg = LlmConfig {
        api_key: resolve_key(&app, &id, api_key, &requested_base, insecure)?,
        provider: id,
        base_url,
        model: model.unwrap_or_default(),
        insecure,
        temperature: 0.0,
        max_tokens: 32,
        agent_control: false,
        stt_model: String::new(),
        tts_model: String::new(),
        tts_voice: String::new(),
    };
    let messages = vec![ChatMessage {
        role: "user".into(),
        content: "Reply with the single word: OK".into(),
    }];
    let reply = chat_once(&cfg, &messages).await?;
    Ok(LlmTestResult {
        model: model_or_default(&cfg),
        reply: reply.trim().chars().take(120).collect(),
    })
}

/// One-shot completion — the workhorse used across the app (layout assistant, briefing). Loads the
/// saved config, runs the messages, returns the assistant's text. NOT studio-guarded: any window may
/// ask (the overlay's briefing widget runs here too); the key never crosses the bridge regardless.
#[tauri::command]
pub async fn llm_complete<R: Runtime>(
    app: AppHandle<R>,
    messages: Vec<ChatMessage>,
    temperature: Option<f64>,
    max_tokens: Option<u32>,
) -> Result<String, String> {
    let mut cfg = load_llm_config(&app)?.ok_or("AI provider not configured")?;
    if let Some(t) = temperature {
        cfg.temperature = t;
    }
    if let Some(m) = max_tokens {
        cfg.max_tokens = m;
    }
    chat_once(&cfg, &messages).await
}

/// The available models for the settings model picker. Best-effort: an empty list when the provider
/// has no catalog endpoint, an error string when the call fails. Accepts the settings form's
/// (possibly UNSAVED) provider / url / key / insecure so the picker can refresh BEFORE Save — mirrors
/// `llm_test_connection`. With no provider it falls back to the saved active config; a blank key
/// resolves to that provider's saved one (the UI holds the key write-only) ONLY for the saved base
/// URL with TLS on (`resolve_key`). Studio-only: it can carry the stored key to an ad-hoc URL.
#[tauri::command]
pub async fn llm_list_models<R: Runtime>(
    window: tauri::WebviewWindow<R>,
    app: AppHandle<R>,
    provider: Option<String>,
    base_url: Option<String>,
    api_key: Option<String>,
    insecure: Option<bool>,
) -> Result<Vec<LlmModel>, String> {
    if window.label() != "studio" {
        return Err("llm_list_models is only allowed from the studio window".into());
    }
    let (provider, base, key, insecure) = match provider.filter(|p| !p.is_empty()) {
        Some(p) => {
            let base_url = base_url.unwrap_or_default();
            check_request_base_url(&p, &base_url)?;
            let insecure = insecure.unwrap_or(false);
            let base = effective_base_of(&p, &base_url);
            let key = resolve_key(&app, &p, api_key.unwrap_or_default(), &base, insecure)?;
            (p, base, key, insecure)
        }
        None => {
            let cfg = load_llm_config(&app)?.ok_or("AI provider not configured")?;
            (
                cfg.provider.clone(),
                effective_base(&cfg),
                cfg.api_key,
                cfg.insecure,
            )
        }
    };
    let url = models_endpoint(&provider, &base);
    let client = llm_http_client(insecure)?;
    let resp = apply_auth(client.get(&url), &provider, &key)
        .timeout(NON_STREAM_TIMEOUT)
        .send()
        .await
        .map_err(ai_request_error)?;
    if !resp.status().is_success() {
        return Err(format!("could not list models: HTTP {}", resp.status()));
    }
    let body = read_ai_body(resp, AI_JSON_LIMIT).await?;
    let v: Value = serde_json::from_slice(&body).map_err(|e| e.to_string())?;
    Ok(parse_models(&provider, &v))
}

/// Transcribe recorded audio (speech-to-text). The webview captures the mic (getUserMedia/MediaRecorder)
/// and hands the raw bytes here; this uploads them to the provider's OpenAI-style transcription endpoint
/// (key server-side) and returns the text. Only OpenAI-compatible providers expose this — anthropic and
/// ollama do not.
#[tauri::command]
pub async fn llm_transcribe<R: Runtime>(
    app: AppHandle<R>,
    audio: Vec<u8>,
    mime: Option<String>,
    model: Option<String>,
    language: Option<String>,
) -> Result<String, String> {
    let cfg = load_llm_config(&app)?.ok_or("AI provider not configured")?;
    if !supports_transcription(&cfg.provider) {
        return Err(format!(
            "the '{}' provider has no speech-to-text endpoint — use an OpenAI-compatible provider",
            cfg.provider
        ));
    }
    if needs_key(&cfg.provider) && cfg.api_key.trim().is_empty() {
        return Err("no API key configured".into());
    }
    check_request_base_url(&cfg.provider, &cfg.base_url)?;
    if audio.is_empty() {
        return Err("no audio captured".into());
    }
    let base = effective_base(&cfg);
    let url = transcribe_endpoint(&base);
    // The widget's own model wins, then the one in the settings.
    let model = picked_model(&cfg, model.as_deref().unwrap_or_default())
        .or_else(|| picked_model(&cfg, &cfg.stt_model))
        .unwrap_or_else(|| default_stt_model(&cfg))
        .to_string();
    let language_field = language_field(&model);
    let mime = mime.unwrap_or_else(|| "audio/webm".to_string());
    let part = reqwest::multipart::Part::bytes(audio)
        .file_name(format!("audio.{}", mime_ext(&mime)))
        .mime_str(&mime)
        .map_err(|e| e.to_string())?;
    let mut form = reqwest::multipart::Form::new()
        .text("model", model)
        .part("file", part);
    // An explicit spoken-language hint (ISO code) improves accuracy; "auto"/blank = let Whisper detect.
    if let Some(lang) = language {
        let lang = lang.trim();
        if !lang.is_empty() && !lang.eq_ignore_ascii_case("auto") {
            form = form.text(language_field, lang.to_string());
        }
    }
    let client = llm_http_client(cfg.insecure)?;
    let resp = apply_auth(client.post(&url), &cfg.provider, &cfg.api_key)
        .multipart(form)
        .timeout(NON_STREAM_TIMEOUT)
        .send()
        .await
        .map_err(ai_request_error)?;
    let status = resp.status();
    let limit = if status.is_success() {
        AI_JSON_LIMIT
    } else {
        AI_ERROR_LIMIT
    };
    let body = read_ai_text(resp, limit).await?;
    if !status.is_success() {
        return Err(serde_json::from_str::<Value>(&body)
            .ok()
            .and_then(|v| provider_error(&v))
            .unwrap_or_else(|| format!("transcription failed: HTTP {status}")));
    }
    let v: Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
    parse_transcription(&v).ok_or_else(|| "no transcription text in response".into())
}

/// Synthesize speech (text-to-speech) for `text` via the ACTIVE provider's OpenAI-style `/audio/speech`
/// endpoint, returning the raw audio bytes + mime so the webview can play them. The model/voice come
/// from the provider's saved config (defaults `tts-1` / `alloy`). Only OpenAI-compatible providers
/// expose this — anthropic + ollama do not (the frontend falls back to the browser's Web Speech voice).
/// NOT studio-guarded: the overlay's widgets read it aloud too; the key never crosses the bridge.
#[tauri::command]
pub async fn llm_synthesize<R: Runtime>(
    app: AppHandle<R>,
    text: String,
) -> Result<LlmAudio, String> {
    let cfg = load_llm_config(&app)?.ok_or("AI provider not configured")?;
    if !supports_tts(&cfg.provider) {
        return Err(format!(
            "the '{}' provider has no text-to-speech endpoint — use an OpenAI-compatible provider",
            cfg.provider
        ));
    }
    if needs_key(&cfg.provider) && cfg.api_key.trim().is_empty() {
        return Err("no API key configured".into());
    }
    check_request_base_url(&cfg.provider, &cfg.base_url)?;
    let text = text.trim();
    if text.is_empty() {
        return Err("nothing to speak".into());
    }
    let model = if cfg.tts_model.trim().is_empty() {
        default_tts_model().to_string()
    } else {
        cfg.tts_model.trim().to_string()
    };
    let voice = if cfg.tts_voice.trim().is_empty() {
        default_tts_voice().to_string()
    } else {
        cfg.tts_voice.trim().to_string()
    };
    let base = effective_base(&cfg);
    let url = tts_endpoint(&base);
    let body = build_tts_body(&model, &voice, text);
    let client = llm_http_client(cfg.insecure)?;
    let resp = apply_auth(client.post(&url), &cfg.provider, &cfg.api_key)
        .json(&body)
        .timeout(NON_STREAM_TIMEOUT)
        .send()
        .await
        .map_err(ai_request_error)?;
    let status = resp.status();
    if !status.is_success() {
        // The error body is JSON (audio is only returned on success), so surface the provider message.
        let body = read_ai_text(resp, AI_ERROR_LIMIT).await.unwrap_or_default();
        return Err(serde_json::from_str::<Value>(&body)
            .ok()
            .and_then(|v| provider_error(&v))
            .unwrap_or_else(|| format!("speech synthesis failed: HTTP {status}")));
    }
    let mime = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("audio/mpeg")
        .to_string();
    let audio = read_ai_body(resp, AI_AUDIO_LIMIT).await?;
    if audio.is_empty() {
        return Err("speech synthesis returned no audio".into());
    }
    Ok(LlmAudio { audio, mime })
}

fn emit_delta<R: Runtime>(
    app: &AppHandle<R>,
    request_id: &str,
    token: &str,
    done: bool,
    error: Option<String>,
) {
    let _ = app.emit(
        LLM_DELTA_EVENT,
        &LlmDelta {
            request_id: request_id.to_string(),
            token: token.to_string(),
            done,
            error,
        },
    );
}

/// The streaming worker: open the streamed response and emit `llm_delta` frames token-by-token, then a
/// final `{ done: true }`. Errors emit a `{ done: true, error }` frame so the UI always terminates.
async fn run_stream<R: Runtime>(
    app: AppHandle<R>,
    request_id: String,
    cfg: LlmConfig,
    messages: Vec<ChatMessage>,
) {
    if needs_key(&cfg.provider) && cfg.api_key.trim().is_empty() {
        emit_delta(
            &app,
            &request_id,
            "",
            true,
            Some("no API key configured".into()),
        );
        return;
    }
    if let Err(e) = check_request_base_url(&cfg.provider, &cfg.base_url) {
        return emit_delta(&app, &request_id, "", true, Some(e));
    }
    let base = effective_base(&cfg);
    let url = chat_endpoint(&cfg.provider, &base);
    let body = build_chat_body(
        &cfg.provider,
        &model_or_default(&cfg),
        &messages,
        cfg.temperature,
        cfg.max_tokens,
        true,
    );
    let client = match llm_http_client(cfg.insecure) {
        Ok(c) => c,
        Err(e) => return emit_delta(&app, &request_id, "", true, Some(e)),
    };
    let resp = match apply_auth(client.post(&url), &cfg.provider, &cfg.api_key)
        .json(&body)
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return emit_delta(&app, &request_id, "", true, Some(ai_request_error(e))),
    };
    if !resp.status().is_success() {
        let status = resp.status();
        let msg = read_ai_text(resp, AI_ERROR_LIMIT)
            .await
            .ok()
            .and_then(|t| serde_json::from_str::<Value>(&t).ok())
            .and_then(|v| provider_error(&v))
            .unwrap_or_else(|| format!("HTTP {status}"));
        return emit_delta(&app, &request_id, "", true, Some(msg));
    }

    // Buffer RAW bytes (not a String) and decode only COMPLETE lines: a multi-byte UTF-8 char split
    // across two network chunks would be mangled by a per-chunk lossy decode, but a full line is valid.
    let mut stream = resp.bytes_stream();
    let mut buf: Vec<u8> = Vec::new();
    let mut total = 0;
    while let Some(chunk) = stream.next().await {
        let bytes = match chunk {
            Ok(b) => b,
            Err(e) => return emit_delta(&app, &request_id, "", true, Some(ai_request_error(e))),
        };
        let events = match stream_events_from_chunk(&cfg.provider, &mut buf, &mut total, &bytes) {
            Ok(events) => events,
            Err(error) => return emit_delta(&app, &request_id, "", true, Some(error)),
        };
        for event in events {
            match event {
                StreamEvent::Token(t) => emit_delta(&app, &request_id, &t, false, None),
                StreamEvent::Done => return emit_delta(&app, &request_id, "", true, None),
                StreamEvent::Error(error) => {
                    return emit_delta(&app, &request_id, "", true, Some(error));
                }
                StreamEvent::Ignore => {}
            }
        }
    }
    // Flush any final buffered line (a stream that ends without a trailing newline).
    if !buf.is_empty() {
        let line = String::from_utf8_lossy(&buf);
        match stream_event_from_line(&cfg.provider, &line) {
            StreamEvent::Token(t) => emit_delta(&app, &request_id, &t, false, None),
            StreamEvent::Error(error) => {
                return emit_delta(&app, &request_id, "", true, Some(error));
            }
            StreamEvent::Done | StreamEvent::Ignore => {}
        }
    }
    emit_delta(&app, &request_id, "", true, None);
}

/// Start a streamed completion identified by `request_id`. Tokens arrive over the `llm_delta` event;
/// `llm_cancel(request_id)` aborts. A duplicate id aborts the previous stream first (idempotent start).
#[tauri::command]
pub async fn llm_stream<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, LlmState>,
    request_id: String,
    messages: Vec<ChatMessage>,
) -> Result<(), String> {
    let cfg = load_llm_config(&app)?.ok_or("AI provider not configured")?;
    let my_gen = state.next_gen.fetch_add(1, Ordering::Relaxed);
    let mut streams = state.streams.lock().await;
    if let Some((_, prev)) = streams.remove(&request_id) {
        prev.abort();
    }
    let app_for_task = app.clone();
    let id = request_id.clone();
    let handle = tauri::async_runtime::spawn(async move {
        run_stream(app_for_task.clone(), id.clone(), cfg, messages).await;
        // Reclaim our own slot on natural completion (an aborted task never reaches here), but only if a
        // same-id restart hasn't already replaced it — the generation tag guards that race.
        let state = app_for_task.state::<LlmState>();
        let mut streams = state.streams.lock().await;
        if streams.get(&id).map(|(g, _)| *g) == Some(my_gen) {
            streams.remove(&id);
        }
    });
    streams.insert(request_id, (my_gen, handle));
    Ok(())
}

/// Abort an in-flight stream (if any) and emit a terminal `done` frame so the UI settles.
#[tauri::command]
pub async fn llm_cancel<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, LlmState>,
    request_id: String,
) -> Result<(), String> {
    if let Some((_, handle)) = state.streams.lock().await.remove(&request_id) {
        handle.abort();
        log::info("llm", "stream cancelled")
            .field("id", &request_id)
            .emit();
        emit_delta(&app, &request_id, "", true, None);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stream_limits_reject_oversized_lines_and_responses() {
        let mut pending = vec![b'x'; STREAM_LINE_LIMIT];
        let mut total = STREAM_LINE_LIMIT;
        assert!(stream_events_from_chunk("openai", &mut pending, &mut total, b"x").is_err());
        let mut pending = Vec::new();
        let mut total = STREAM_BODY_LIMIT;
        assert!(stream_events_from_chunk("openai", &mut pending, &mut total, b"\n").is_err());
    }

    #[test]
    fn stream_provider_errors_are_not_silently_ignored() {
        for (provider, line, message) in [
            (
                "openai",
                r#"data: {"error":{"message":"Rate limited"}}"#,
                "Rate limited",
            ),
            (
                "anthropic",
                r#"data: {"type":"error","error":{"message":"Overloaded"}}"#,
                "Overloaded",
            ),
            ("ollama", r#"{"error":"Model failed"}"#, "Model failed"),
        ] {
            assert_eq!(
                stream_event_from_line(provider, line),
                StreamEvent::Error(message.into()),
                "{provider}"
            );
        }
    }

    #[test]
    fn stream_chunks_preserve_utf8_and_stop_at_terminal_frames() {
        let input = "data: {\"choices\":[{\"delta\":{\"content\":\"café\"}}]}\n".as_bytes();
        let split = input.iter().position(|&b| b == 0xc3).unwrap() + 1;
        let mut pending = Vec::new();
        let mut total = 0;
        assert!(
            stream_events_from_chunk("openai", &mut pending, &mut total, &input[..split])
                .unwrap()
                .is_empty()
        );
        assert_eq!(
            stream_events_from_chunk("openai", &mut pending, &mut total, &input[split..]).unwrap(),
            vec![StreamEvent::Token("café".into())]
        );
        assert!(pending.is_empty());
        assert_eq!(
            stream_events_from_chunk(
                "openai",
                &mut pending,
                &mut total,
                b"data: [DONE]\ntrailing ignored bytes"
            )
            .unwrap(),
            vec![StreamEvent::Done]
        );
        assert!(pending.is_empty());
        assert_eq!(
            stream_events_from_chunk(
                "ollama",
                &mut pending,
                &mut total,
                b"{\"error\":\"failed\"}\ntrailing"
            )
            .unwrap(),
            vec![StreamEvent::Error("failed".into())]
        );
        assert!(pending.is_empty());
    }

    #[test]
    fn line_limit_accepts_boundary_and_rejects_a_complete_oversized_line() {
        let mut pending = Vec::new();
        let mut total = 0;
        let mut bytes = vec![b'x'; STREAM_LINE_LIMIT - 1];
        bytes.push(b'\n');
        assert_eq!(
            stream_events_from_chunk("openai", &mut pending, &mut total, &bytes).unwrap(),
            vec![StreamEvent::Ignore]
        );
        bytes.insert(0, b'x');
        assert!(stream_events_from_chunk("openai", &mut pending, &mut total, &bytes).is_err());
        assert!(pending.is_empty());
    }

    #[test]
    fn ai_transport_errors_do_not_expose_private_endpoint_urls() {
        let error = reqwest::Client::new()
            .get("invalid URL")
            .build()
            .unwrap_err()
            .with_url(
                reqwest::Url::parse("https://private.invalid/secret-path?key=test-secret").unwrap(),
            );
        let message = ai_request_error(error);
        assert!(!message.contains("test-secret"), "{message}");
        assert!(!message.contains("secret-path"), "{message}");
        assert!(message.contains("builder"), "{message}");
    }

    #[tokio::test]
    async fn ai_body_rejects_declared_and_chunked_overflow() {
        use std::io::{Read, Write};
        for wire in [
            "HTTP/1.1 200 OK\r\nContent-Length: 5\r\nConnection: close\r\n\r\nabcde",
            "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n",
        ] {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let address = listener.local_addr().unwrap();
            let server = std::thread::spawn(move || {
                let (mut socket, _) = listener.accept().unwrap();
                socket
                    .set_read_timeout(Some(Duration::from_secs(2)))
                    .unwrap();
                let mut request = [0; 1024];
                assert!(socket.read(&mut request).unwrap() > 0);
                socket.write_all(wire.as_bytes()).unwrap();
            });
            let response = reqwest::Client::new()
                .get(format!("http://{address}/"))
                .timeout(Duration::from_secs(2))
                .send()
                .await
                .unwrap();
            let result = read_ai_body(response, 4).await;
            server.join().unwrap();
            assert!(result.is_err(), "oversized response was accepted");
        }
    }

    fn msg(role: &str, content: &str) -> ChatMessage {
        ChatMessage {
            role: role.into(),
            content: content.into(),
        }
    }

    #[test]
    fn endpoints_per_provider() {
        assert_eq!(
            chat_endpoint("anthropic", "https://api.anthropic.com"),
            "https://api.anthropic.com/v1/messages"
        );
        assert_eq!(
            chat_endpoint("openai", "https://api.openai.com/v1"),
            "https://api.openai.com/v1/chat/completions"
        );
        assert_eq!(
            chat_endpoint("ollama", "http://localhost:11434"),
            "http://localhost:11434/api/chat"
        );
        assert_eq!(
            models_endpoint("ollama", "http://localhost:11434"),
            "http://localhost:11434/api/tags"
        );
    }

    #[test]
    fn effective_base_defaults_and_trims() {
        let mut cfg = LlmConfig {
            provider: "anthropic".into(),
            base_url: String::new(),
            api_key: String::new(),
            model: String::new(),
            insecure: false,
            temperature: 0.7,
            max_tokens: 1024,
            agent_control: false,
            stt_model: String::new(),
            tts_model: String::new(),
            tts_voice: String::new(),
        };
        assert_eq!(effective_base(&cfg), "https://api.anthropic.com");
        cfg.base_url = "http://localhost:11434/".into();
        assert_eq!(effective_base(&cfg), "http://localhost:11434");
    }

    #[test]
    fn anthropic_body_lifts_system_and_coerces_roles() {
        let messages = vec![
            msg("system", "you are terse"),
            msg("user", "hi"),
            msg("tool", "noise"), // non-assistant -> user
        ];
        let body = build_chat_body("anthropic", "claude", &messages, 0.5, 200, false);
        assert_eq!(body["system"], "you are terse");
        let arr = body["messages"].as_array().unwrap();
        // system is lifted out, so only the two non-system turns remain
        assert_eq!(arr.len(), 2);
        assert_eq!(arr[0]["role"], "user");
        assert_eq!(arr[1]["role"], "user"); // coerced from "tool"
    }

    #[test]
    fn anthropic_clamps_temperature_to_one() {
        let old = "claude-sonnet-4-6";
        let body = build_chat_body("anthropic", old, &[msg("user", "hi")], 1.7, 200, false);
        assert_eq!(body["temperature"], 1.0);
        assert_eq!(body["max_tokens"], 200);
        // OpenAI is NOT clamped (it accepts up to 2).
        let oai = build_chat_body("openai", "gpt", &[msg("user", "hi")], 1.7, 200, false);
        assert_eq!(oai["temperature"], 1.7);
    }

    #[test]
    fn newer_claude_models_get_no_temperature_and_room_to_think() {
        for model in ["claude-sonnet-5-6", "claude-opus-4-8", "claude-haiku-5-5"] {
            let ask =
                |max| build_chat_body("anthropic", model, &[msg("user", "hi")], 0.4, max, false);
            assert!(ask(200).get("temperature").is_none(), "{model}");
            assert_eq!(ask(200)["max_tokens"], 200 + THINKING_ROOM);
            assert_eq!(ask(200)["output_config"]["effort"], "low");
            assert!(ask(2000).get("output_config").is_none());
        }
        for model in [
            "claude-opus-4-6",
            "claude-haiku-4-5",
            "claude-3-5-haiku-latest",
        ] {
            assert!(claude_takes_temperature(model), "{model}");
        }
    }

    #[test]
    fn a_former_default_stands_for_the_new_one_on_its_makers_server() {
        let mut cfg = LlmFile::empty().resolve("openai");
        cfg.model = "gpt-4o-mini".into();
        assert_eq!(model_or_default(&cfg), "gpt-6-luna");
        assert_eq!(picked_model(&cfg, "whisper-1"), None);
        assert_eq!(default_stt_model(&cfg), "gpt-transcribe");
        assert_eq!(picked_model(&cfg, " gpt-6-sol "), Some("gpt-6-sol"));
        cfg.base_url = "https://api.groq.com/openai/v1".into();
        assert_eq!(model_or_default(&cfg), "gpt-4o-mini");
        assert_eq!(picked_model(&cfg, "whisper-1"), Some("whisper-1"));
        assert_eq!(default_stt_model(&cfg), "whisper-1");
        assert_eq!(language_field("gpt-transcribe"), "languages[]");
        assert_eq!(language_field("whisper-1"), "language");
    }

    #[test]
    fn a_declined_reply_says_so() {
        let declined = StreamEvent::Error("the model declined to answer this".into());
        assert_eq!(
            stream_event_from_line(
                "anthropic",
                r#"data: {"type":"message_delta","delta":{"stop_reason":"refusal"}}"#
            ),
            declined
        );
        assert_eq!(
            stream_event_from_line(
                "openai",
                r#"data: {"choices":[{"delta":{},"finish_reason":"content_filter"}]}"#
            ),
            declined
        );
        let whole = serde_json::json!({ "content": [], "stop_reason": "refusal" });
        assert!(refusal("anthropic", &whole).is_some());
        let fine = serde_json::json!({ "content": [], "stop_reason": "end_turn" });
        assert!(refusal("anthropic", &fine).is_none());
        assert!(refusal("ollama", &whole).is_none());
    }

    #[test]
    fn openai_body_keeps_system_in_list_and_max_tokens() {
        let messages = vec![msg("system", "sys"), msg("user", "q")];
        let body = build_chat_body("openai", "gpt", &messages, 0.5, 200, true);
        let arr = body["messages"].as_array().unwrap();
        assert_eq!(arr.len(), 2);
        assert_eq!(arr[0]["role"], "system");
        assert_eq!(body["stream"], true);
        assert_eq!(body["max_tokens"], 200);
    }

    #[test]
    fn ollama_body_uses_options() {
        let body = build_chat_body("ollama", "llama3.2", &[msg("user", "q")], 0.3, 64, false);
        assert_eq!(body["options"]["temperature"], 0.3);
        assert_eq!(body["options"]["num_predict"], 64);
    }

    #[test]
    fn parse_text_per_provider() {
        let anth = serde_json::json!({ "content": [ { "type": "text", "text": "he" }, { "type": "text", "text": "llo" } ] });
        assert_eq!(
            parse_chat_text("anthropic", &anth).as_deref(),
            Some("hello")
        );
        let oai = serde_json::json!({ "choices": [ { "message": { "content": "hi there" } } ] });
        assert_eq!(parse_chat_text("openai", &oai).as_deref(), Some("hi there"));
        let oll = serde_json::json!({ "message": { "content": "yo" } });
        assert_eq!(parse_chat_text("ollama", &oll).as_deref(), Some("yo"));
        // empty -> None (so the caller surfaces "no text" rather than an empty string)
        assert_eq!(parse_chat_text("openai", &serde_json::json!({})), None);
    }

    #[test]
    fn parse_models_per_provider() {
        let oai = serde_json::json!({ "data": [ { "id": "gpt-4o" }, { "id": "gpt-4o-mini" } ] });
        let m = parse_models("openai", &oai);
        assert_eq!(m.len(), 2);
        assert_eq!(m[0].id, "gpt-4o");
        let oll = serde_json::json!({ "models": [ { "name": "llama3.2" } ] });
        assert_eq!(parse_models("ollama", &oll)[0].id, "llama3.2");
    }

    #[test]
    fn uses_completion_tokens_matches_next_gen_families() {
        for m in [
            "gpt-5",
            "gpt-5-nano",
            "gpt-5.1",
            "gpt-6-luna",
            "gpt-10",
            "o1",
            "o1-mini",
            "o3-mini",
            "o4-mini",
        ] {
            assert!(
                uses_completion_tokens(m),
                "{m} should use max_completion_tokens"
            );
        }
        for m in [
            "gpt-4o",
            "gpt-4o-mini",
            "gpt-4-turbo",
            "gpt-oss:20b",
            "olmo",
            "llama3.2",
            "",
        ] {
            assert!(!uses_completion_tokens(m), "{m} should keep max_tokens");
        }
    }

    #[test]
    fn openai_body_picks_the_right_token_param_per_model() {
        let msgs = vec![ChatMessage {
            role: "user".into(),
            content: "hi".into(),
        }];
        // Legacy model: temperature + max_tokens, no max_completion_tokens.
        let legacy = build_chat_body("openai", "gpt-4o-mini", &msgs, 0.5, 100, false);
        assert_eq!(legacy["max_tokens"], 100);
        assert_eq!(legacy["temperature"], 0.5);
        assert!(legacy.get("max_completion_tokens").is_none());
        // Next-gen model: max_completion_tokens, and NO max_tokens / NO temperature (both 400 there).
        let next = build_chat_body("openai", "gpt-5-nano", &msgs, 0.5, 100, false);
        assert_eq!(next["max_completion_tokens"], 100 + THINKING_ROOM);
        assert!(next.get("max_tokens").is_none());
        assert!(next.get("temperature").is_none());
    }

    #[test]
    fn provider_error_extracts_message() {
        let v = serde_json::json!({ "error": { "message": "invalid api key" } });
        assert_eq!(provider_error(&v).as_deref(), Some("invalid api key"));
        let v2 = serde_json::json!({ "error": "model not found" });
        assert_eq!(provider_error(&v2).as_deref(), Some("model not found"));
    }

    #[test]
    fn openai_sse_lines() {
        assert_eq!(
            stream_event_from_line(
                "openai",
                "data: {\"choices\":[{\"delta\":{\"content\":\"Hi\"}}]}"
            ),
            StreamEvent::Token("Hi".into())
        );
        assert_eq!(
            stream_event_from_line("openai", "data: [DONE]"),
            StreamEvent::Done
        );
        // a role-only opening delta carries no content -> Ignore
        assert_eq!(
            stream_event_from_line(
                "openai",
                "data: {\"choices\":[{\"delta\":{\"role\":\"assistant\"}}]}"
            ),
            StreamEvent::Ignore
        );
        assert_eq!(stream_event_from_line("openai", ""), StreamEvent::Ignore);
    }

    #[test]
    fn anthropic_sse_lines() {
        assert_eq!(
            stream_event_from_line(
                "anthropic",
                "data: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"Hel\"}}"
            ),
            StreamEvent::Token("Hel".into())
        );
        assert_eq!(
            stream_event_from_line("anthropic", "data: {\"type\":\"message_stop\"}"),
            StreamEvent::Done
        );
        // `event:` lines are ignored (anthropic sends both event: and data:)
        assert_eq!(
            stream_event_from_line("anthropic", "event: content_block_delta"),
            StreamEvent::Ignore
        );
    }

    #[test]
    fn ollama_stream_lines() {
        assert_eq!(
            stream_event_from_line(
                "ollama",
                "{\"message\":{\"content\":\"yo\"},\"done\":false}"
            ),
            StreamEvent::Token("yo".into())
        );
        assert_eq!(
            stream_event_from_line("ollama", "{\"message\":{\"content\":\"\"},\"done\":true}"),
            StreamEvent::Done
        );
    }

    #[test]
    fn transcription_seams() {
        assert_eq!(
            transcribe_endpoint("https://api.openai.com/v1"),
            "https://api.openai.com/v1/audio/transcriptions"
        );
        assert!(supports_transcription("openai"));
        assert!(!supports_transcription("anthropic"));
        assert!(!supports_transcription("ollama"));
        assert_eq!(mime_ext("audio/webm;codecs=opus"), "webm");
        assert_eq!(mime_ext("audio/wav"), "wav");
        assert_eq!(mime_ext("audio/mp4"), "m4a");
        assert_eq!(mime_ext("application/octet-stream"), "webm"); // fallback
        assert_eq!(
            parse_transcription(&serde_json::json!({ "text": "hello world" })).as_deref(),
            Some("hello world")
        );
        assert_eq!(
            parse_transcription(&serde_json::json!({ "text": "" })),
            None
        );
    }

    #[test]
    fn needs_key_only_for_keyed_providers() {
        assert!(needs_key("anthropic"));
        assert!(needs_key("openai"));
        assert!(!needs_key("ollama"));
    }

    #[test]
    fn config_defaults_keep_a_minimal_json_valid() {
        let cfg: LlmConfig = serde_json::from_str(r#"{ "provider": "anthropic" }"#).unwrap();
        assert_eq!(cfg.temperature, 0.7);
        assert_eq!(cfg.max_tokens, 1024);
        assert!(cfg.api_key.is_empty());
    }

    #[test]
    fn saving_cannot_redirect_a_stored_key_or_send_one_over_plain_http() {
        let saved = StoredProvider {
            api_key: "sk-saved".into(),
            ..Default::default()
        };
        let keyless = StoredProvider::default();
        // Same target with a blank key keeps the saved key.
        assert!(check_saved_key_target("openai", Some(&saved), "", false, "").is_ok());
        assert!(
            check_saved_key_target(
                "openai",
                Some(&saved),
                "https://api.openai.com/v1/",
                false,
                ""
            )
            .is_ok()
        );
        // A new target or insecure TLS needs the key re-entered.
        assert!(
            check_saved_key_target(
                "openai",
                Some(&saved),
                "https://other.example/v1",
                false,
                ""
            )
            .is_err()
        );
        assert!(check_saved_key_target("openai", Some(&saved), "", true, "").is_err());
        assert!(
            check_saved_key_target(
                "openai",
                Some(&saved),
                "https://other.example/v1",
                true,
                "sk-new"
            )
            .is_ok()
        );
        // A key never goes over plain http to a non-loopback host.
        for key in ["", "sk-new"] {
            assert!(
                check_saved_key_target(
                    "openai",
                    Some(&saved),
                    "http://models.example/v1",
                    false,
                    key
                )
                .is_err()
            );
        }
        assert!(
            check_saved_key_target(
                "openai",
                Some(&saved),
                "http://localhost:1234/v1",
                false,
                "sk"
            )
            .is_ok()
        );
        // Nothing to protect: keyless providers and providers without any key.
        assert!(
            check_saved_key_target("ollama", None, "http://192.168.1.5:11434", false, "").is_ok()
        );
        assert!(
            check_saved_key_target("openai", Some(&keyless), "http://192.168.1.5/v1", false, "")
                .is_ok()
        );
        assert!(check_saved_key_target("openai", None, "ftp://x", false, "").is_ok());
        assert!(check_request_base_url("ollama", "http://192.168.1.5:11434").is_ok());
        assert!(check_request_base_url("openai", "http://192.168.1.5:11434").is_ok());
        assert!(check_request_base_url("openai", "http://models.example/v1").is_err());
        // An entry already saved insecure keeps its key; only newly switching insecure on needs it.
        let insecure_saved = StoredProvider {
            api_key: "sk-saved".into(),
            insecure: true,
            ..Default::default()
        };
        assert!(check_saved_key_target("openai", Some(&insecure_saved), "", true, "").is_ok());
    }

    #[test]
    fn only_same_host_redirects_without_a_downgrade_are_followed() {
        let url = |s: &str| reqwest::Url::parse(s).unwrap();
        let api = url("https://api.anthropic.com/v1/messages");
        assert!(redirect_allowed(
            &api,
            &url("https://api.anthropic.com/v2/messages")
        ));
        assert!(redirect_allowed(
            &api,
            &url("https://api.anthropic.com:443/x")
        ));
        assert!(!redirect_allowed(
            &api,
            &url("https://evil.example/v1/messages")
        ));
        assert!(!redirect_allowed(
            &api,
            &url("http://api.anthropic.com/v1/messages")
        ));
        assert!(!redirect_allowed(
            &api,
            &url("https://api.anthropic.com:8443/v1")
        ));
        // A local proxy upgrading plain http to https on the same host is fine, port change included…
        let local = url("http://ollama.local:11434/api/chat");
        assert!(redirect_allowed(
            &local,
            &url("https://ollama.local/api/chat")
        ));
        assert!(redirect_allowed(
            &local,
            &url("https://ollama.local:8443/api/chat")
        ));
        // …but never to another host, and never a port change without the upgrade.
        assert!(!redirect_allowed(
            &local,
            &url("https://evil.example/api/chat")
        ));
        assert!(!redirect_allowed(
            &local,
            &url("http://ollama.local:8080/api/chat")
        ));
        // A downgrade is refused even on the default ports.
        assert!(!redirect_allowed(
            &url("https://ollama.local/api/chat"),
            &url("http://ollama.local/api/chat")
        ));
    }

    #[tokio::test]
    async fn slow_streams_are_not_cut_off_while_bytes_keep_arriving() {
        use tokio::io::AsyncWriteExt;
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        let server = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut head = [0u8; 1024];
            let _ = tokio::io::AsyncReadExt::read(&mut stream, &mut head).await;
            stream
                .write_all(b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n")
                .await
                .unwrap();
            for _ in 0..6 {
                tokio::time::sleep(Duration::from_millis(60)).await;
                stream.write_all(b"1\r\nx\r\n").await.unwrap();
            }
            stream.write_all(b"0\r\n\r\n").await.unwrap();
        });
        let client = llm_http_client_with(false, Duration::from_millis(200)).unwrap();
        let body = client.get(url).send().await.unwrap().text().await;
        server.await.unwrap();
        assert_eq!(body.unwrap(), "xxxxxx");
    }

    #[test]
    fn key_fallback_only_for_the_saved_base_with_tls_on() {
        let saved = "https://api.openai.com/v1";
        assert!(key_fallback_allowed(
            saved,
            "https://api.openai.com/v1",
            false
        ));
        assert!(key_fallback_allowed(
            saved,
            "https://api.openai.com/v1/",
            false
        )); // slash-insensitive
        assert!(!key_fallback_allowed(
            saved,
            "https://evil.example/v1",
            false
        )); // different host
        assert!(!key_fallback_allowed(
            saved,
            "https://api.openai.com/v2",
            false
        )); // different path
        assert!(!key_fallback_allowed(saved, saved, true)); // insecure needs an explicit key
    }

    #[test]
    fn base_url_must_be_https_except_loopback_http() {
        assert!(check_base_url("").is_ok()); // blank = provider default
        assert!(check_base_url("https://api.openai.com/v1").is_ok());
        assert!(check_base_url("http://localhost:11434").is_ok());
        assert!(check_base_url("http://LOCALHOST:1234/v1").is_ok());
        assert!(check_base_url("http://ollama.localhost").is_ok());
        assert!(check_base_url("http://127.0.0.1:8080/v1").is_ok());
        assert!(check_base_url("http://127.1.2.3/v1").is_ok());
        assert!(check_base_url("http://[::1]:11434").is_ok());
        // The local network is allowed; the public internet is not.
        for local in [
            "http://192.168.1.5:1234/v1",
            "http://10.0.0.2/v1",
            "http://172.16.4.1/v1",
            "http://169.254.1.1/v1",
            "http://[fd00::1]:8080/v1",
            "http://[fe80::1]/v1",
            "http://studio.local:1234/v1",
            "http://gpu-box.lan/v1",
            "http://gpu.home.arpa/v1",
        ] {
            assert!(check_base_url(local).is_ok(), "{local}");
        }
        assert!(check_base_url("http://8.8.8.8/v1").is_err());
        assert!(check_base_url("http://172.32.0.1/v1").is_err());
        assert!(check_base_url("http://evil.locals.example/v1").is_err());
        assert!(check_base_url("http://api.openai.com/v1").is_err());
        assert!(check_base_url("http://evil.example").is_err());
        assert!(check_base_url("ftp://x").is_err());
        assert!(check_base_url("not a url").is_err());
    }

    #[test]
    fn status_never_serializes_the_api_key() {
        let mut providers = HashMap::new();
        providers.insert(
            "openai".to_string(),
            ProviderStatus {
                base_url: "https://api.openai.com/v1".into(),
                model: "gpt-4o-mini".into(),
                has_key: true,
                insecure: false,
                stt_model: String::new(),
                tts_model: String::new(),
                tts_voice: String::new(),
            },
        );
        let v = serde_json::to_value(LlmStatus {
            configured: true,
            active: "openai".into(),
            providers,
            temperature: 0.7,
            max_tokens: 1024,
            agent_control: false,
        })
        .unwrap();
        assert!(v.get("api_key").is_none() && v.get("apiKey").is_none());
        assert_eq!(v["providers"]["openai"]["hasKey"], true);
        assert_eq!(
            v["providers"]["openai"]["baseUrl"],
            "https://api.openai.com/v1"
        );
        assert_eq!(v["maxTokens"], 1024);
    }

    #[test]
    fn clearing_a_key_keeps_the_entry_and_other_providers() {
        let mut file = parse_config_json(
            r#"{ "active": "openai", "providers": { "openai": { "api_key": "sk-a", "model": "gpt-x", "base_url": "https://api.example/v1" }, "anthropic": { "api_key": "sk-b" } } }"#,
        )
        .unwrap();
        assert!(clear_provider_key(&mut file, "openai"));
        let openai = &file.providers["openai"];
        assert!(openai.api_key.is_empty());
        assert_eq!(openai.model, "gpt-x");
        assert_eq!(openai.base_url, "https://api.example/v1");
        assert_eq!(file.providers["anthropic"].api_key, "sk-b");
        assert_eq!(file.active, "openai");
        // Nothing (left) to clear: reported so the command skips the write.
        assert!(!clear_provider_key(&mut file, "openai"));
        assert!(!clear_provider_key(&mut file, "ollama"));
        // The written file no longer carries the secret.
        let txt = serde_json::to_string(&file).unwrap();
        assert!(!txt.contains("sk-a") && txt.contains("sk-b"));
    }

    #[test]
    fn migrates_legacy_flat_config_into_providers_map() {
        // A pre-multi-provider file (no `providers` key) → one entry, active = its provider, globals kept.
        let file = parse_config_json(
			r#"{ "provider": "anthropic", "api_key": "sk-x", "model": "claude-x", "max_tokens": 2048 }"#,
		)
		.unwrap();
        assert_eq!(file.active, "anthropic");
        assert_eq!(file.max_tokens, 2048);
        let entry = file.providers.get("anthropic").unwrap();
        assert_eq!(entry.api_key, "sk-x");
        assert_eq!(entry.model, "claude-x");
        // The resolved active config flattens the entry + the globals back together.
        let cfg = file.resolve_active();
        assert_eq!(cfg.provider, "anthropic");
        assert_eq!(cfg.api_key, "sk-x");
        assert_eq!(cfg.max_tokens, 2048);
    }

    #[test]
    fn parses_new_multi_provider_config() {
        let file = parse_config_json(
            r#"{ "active": "ollama", "providers": { "ollama": { "model": "llama3.2" }, "openai": { "api_key": "k", "stt_model": "whisper-1" } } }"#,
        )
        .unwrap();
        assert_eq!(file.active, "ollama");
        assert_eq!(file.providers.len(), 2);
        assert_eq!(file.providers["openai"].stt_model, "whisper-1");
        // Switching the resolved provider picks a different entry — both stay authenticated.
        assert_eq!(file.resolve("openai").api_key, "k");
        assert_eq!(file.resolve("ollama").model, "llama3.2");
    }

    #[test]
    fn tts_seams() {
        assert_eq!(
            tts_endpoint("https://api.openai.com/v1"),
            "https://api.openai.com/v1/audio/speech"
        );
        assert!(supports_tts("openai"));
        assert!(!supports_tts("anthropic"));
        assert!(!supports_tts("ollama"));
        let body = build_tts_body("tts-1", "alloy", "hello");
        assert_eq!(body["model"], "tts-1");
        assert_eq!(body["voice"], "alloy");
        assert_eq!(body["input"], "hello");
        assert_eq!(body["response_format"], "mp3");
    }
}
