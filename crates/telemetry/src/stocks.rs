//! Optional stock/crypto quotes source — a PEER to the MQTT + Home Assistant sources
//! (stocks.rs ↔ mqtt.rs ↔ ha.rs). A server-side reqwest poller fetches quotes for the configured
//! symbols on an interval and forwards them over the EXISTING `telemetry` event as `stocks.<SYMBOL>.*`
//! samples, so the unchanged frontend hub ingests them like any other sensor (a Text/Gauge/Sparkline
//! meter — or the bespoke Ticker meter — binds them with no extra wiring).
//!
//! Provider: Yahoo Finance's unofficial `/v8/finance/chart/{symbol}` endpoint — keyless (no signup),
//! and it returns BOTH the latest price AND a same-day intraday series in one call (so the sparkline
//! is real, not synthesized). It is undocumented / ToS-gray and can rate-limit (429) or change shape,
//! so this is deliberately best-effort: failures back off and the last-good value is retained by the
//! hub. The config has a `provider` field (default "yahoo") so a keyed provider can be added later.
//!
//! Outer-ring adapter (like mqtt.rs): the pure seams (`quote_to_samples`, `yahoo_chart_url`,
//! `change_pct`) hold the logic and are unit-tested without network. No secrets cross the bridge
//! (Yahoo needs none); `StocksStatus` is fully non-secret.

use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use widgetsack_core::clock::now_ms;
use widgetsack_core::integration_task::{IntegrationTask, poll_wait};

use crate::Telemetry;
use crate::demand::{Demand, wanted_after_report};
use crate::feed::{read_config, write_config};
use crate::samples::{SampleCache, SensorSample, SensorValue};

/// Poll cadence guardrails (seconds). Clamped server-side so a bad config can't hammer the provider.
const MIN_INTERVAL: u64 = 15;
const MAX_INTERVAL: u64 = 3600;
/// An early wake (a newly demanded symbol) waits this long for demand to settle — typing `AAPL` in
/// the Inspector demands `A`, `AA`, `AAP`, `AAPL` in quick succession — before fetching.
const WAKE_DEBOUNCE: Duration = Duration::from_secs(3);
/// An early wake never starts a fetch sooner than this after the previous fetch started, so demand
/// churn can't push the keyless provider into rate-limiting (429).
const MIN_WAKE_SPACING: Duration = Duration::from_secs(30);

fn default_interval() -> u64 {
    60
}
fn default_provider() -> String {
    "yahoo".to_string()
}

/// Server-side stocks config (`plugins/stocks.json`). Yahoo needs no key, so nothing here is secret —
/// but it still lives server-side because the fetch must (the webview CSP blocks external HTTP).
/// `#[serde(default)]` everywhere so a partial file parses.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct StocksConfig {
    #[serde(default = "default_provider")]
    pub provider: String,
    #[serde(default)]
    pub symbols: Vec<String>,
    #[serde(default = "default_interval")]
    pub poll_interval_secs: u64,
}

/// What the webview learns about the config (all non-secret). camelCase on the wire.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StocksStatus {
    pub configured: bool,
    pub provider: String,
    pub symbols: Vec<String>,
    pub poll_seconds: u64,
}

/// Managed state: the running poll task.
#[derive(Default)]
pub struct StocksState {
    task: IntegrationTask,
    /// The latest emitted batch (incl. `stocks.status`), to prime windows that mount between
    /// polls (`primed`).
    latest: SampleCache,
    /// Cuts the poll sleep short when a window starts demanding a symbol the last fetch didn't
    /// cover (a freshly placed Ticker), so it isn't blank for a whole interval.
    wake: tokio::sync::Notify,
    /// Symbols the current worker has already tried to fetch, whether or not they resolved. A
    /// symbol that never resolves is never cached, so without this every re-demand would wake the
    /// poll again.
    attempted: std::sync::Mutex<std::collections::HashSet<String>>,
}

// ---- config I/O (server-side) ----

fn load(t: &Telemetry) -> Result<StocksConfig, String> {
    let saved = read_config(&t.plugin_config("stocks")?)?;
    Ok(saved.unwrap_or_else(|| StocksConfig {
        provider: default_provider(),
        symbols: Vec::new(),
        poll_interval_secs: default_interval(),
    }))
}

// ---- pure seams (unit-tested, no I/O) ----

/// The Yahoo chart endpoint for `symbol` over `range` at `interval` granularity. `^` (indices, e.g.
/// `^GSPC`) is percent-encoded; plain tickers and `BTC-USD` need no encoding.
fn yahoo_chart_url(symbol: &str, interval: &str, range: &str) -> String {
    let enc = symbol.trim().to_uppercase().replace('^', "%5E");
    format!(
        "https://query1.finance.yahoo.com/v8/finance/chart/{enc}?range={range}&interval={interval}"
    )
}

/// Percent change of `price` vs `prev_close`, or `None` when prev is missing / zero (avoids a /0 and a
/// misleading ±∞ on a brand-new listing).
fn change_pct(price: f64, prev_close: f64) -> Option<f64> {
    if prev_close == 0.0 || !prev_close.is_finite() {
        None
    } else {
        Some((price - prev_close) / prev_close * 100.0)
    }
}

/// Map a Yahoo `/v8/finance/chart` JSON body to telemetry samples for `symbol`. Pure: the caller does
/// the fetch. Emits with a STABLE value-kind per id (a single id never alternates kind, to keep the
/// hub's history ring valid), all under the `stocks.<SYMBOL>.` prefix:
///   `.price`     Scalar  regularMarketPrice (the id the hub accumulates into a sparkline)
///   `.change`    Scalar  % change vs previous close
///   `.changeAbs` Scalar  absolute change vs previous close
///   `.prevClose` Scalar  previous close
///   `.currency`  Text    ISO currency code (USD, …)
///   `.state`     Text    market state (REGULAR | PRE | POST | CLOSED | …)
///   `.series`    Series  same-day intraday closes (nulls dropped) — a REAL sparkline
/// A missing/zero price emits no `.price` (so the meter shows its null state, not a misleading 0); an
/// unparseable / error body yields an empty Vec.
fn quote_to_samples(symbol: &str, chart: &Value, ts_ms: u64) -> Vec<SensorSample> {
    let result = &chart["chart"]["result"][0];
    if result.is_null() {
        return Vec::new();
    }
    let meta = &result["meta"];
    let base = format!("stocks.{}", symbol.trim().to_uppercase());
    let mut out = Vec::new();

    let price = meta["regularMarketPrice"]
        .as_f64()
        .filter(|n| n.is_finite());
    let prev = meta["chartPreviousClose"]
        .as_f64()
        .or_else(|| meta["previousClose"].as_f64())
        .filter(|n| n.is_finite());

    if let Some(p) = price {
        out.push(SensorSample::scalar(format!("{base}.price"), ts_ms, p));
        if let Some(pc) = prev {
            if let Some(pct) = change_pct(p, pc) {
                out.push(SensorSample::scalar(format!("{base}.change"), ts_ms, pct));
            }
            out.push(SensorSample::scalar(
                format!("{base}.changeAbs"),
                ts_ms,
                p - pc,
            ));
        }
    }
    if let Some(pc) = prev {
        out.push(SensorSample::scalar(format!("{base}.prevClose"), ts_ms, pc));
    }
    if let Some(cur) = meta["currency"].as_str() {
        out.push(SensorSample::text(format!("{base}.currency"), ts_ms, cur));
    }
    if let Some(state) = meta["marketState"].as_str() {
        out.push(SensorSample::text(format!("{base}.state"), ts_ms, state));
    }

    if let Some(arr) = result["indicators"]["quote"][0]["close"].as_array() {
        let series: Vec<f64> = arr
            .iter()
            .filter_map(|v| v.as_f64())
            .filter(|n| n.is_finite())
            .collect();
        if series.len() >= 2 {
            out.push(SensorSample {
                sensor: format!("{base}.series"),
                ts_ms,
                value: SensorValue::Series(series),
            });
        }
    }
    out
}

/// The per-symbol field suffixes `quote_to_samples` emits — mirrors `FIELDS` in
/// `client/src/lib/widgets/plugins/stocks-source.ts`. Used to tell a real `stocks.<SYM>.<field>` id
/// apart from the `stocks.status` sentinel when reverse-deriving which symbols are in demand.
const SYMBOL_FIELDS: &[&str] = &[
    "price",
    "change",
    "changeAbs",
    "prevClose",
    "currency",
    "state",
    "series",
];

/// Reverse-derive the uppercased stock symbols implied by a set of active sensor ids. An id shaped
/// `stocks.<SYM>.<field>` (where `<field>` is one we emit) contributes `<SYM>`; the `stocks.status`
/// sentinel, the `*` wildcard, and unrelated sensors are skipped. The symbol is taken with
/// `rsplit_once('.')` so multi-dot tickers (e.g. `BRK.B`) survive intact. De-duped, order-preserving.
/// Pure — the caller supplies the ids.
fn symbols_from_active<'a>(ids: impl Iterator<Item = &'a str>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for id in ids {
        let Some(rest) = id.strip_prefix("stocks.") else {
            continue;
        };
        let Some((sym, field)) = rest.rsplit_once('.') else {
            continue; // e.g. `stocks.status` — no field, not a symbol
        };
        if !SYMBOL_FIELDS.contains(&field) {
            continue;
        }
        let sym = sym.trim().to_uppercase();
        if !sym.is_empty() && !out.contains(&sym) {
            out.push(sym);
        }
    }
    out
}

/// Union the persisted config symbols with the widget-demanded ones — uppercased, trimmed, de-duped,
/// config first. The fetch list the poll loop actually walks. Pure.
fn merge_symbols(configured: &[String], active: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for s in configured.iter().chain(active.iter()) {
        let s = s.trim().to_uppercase();
        if !s.is_empty() && !out.contains(&s) {
            out.push(s);
        }
    }
    out
}

/// When an early-woken poll may fetch: once demand has been quiet for `WAKE_DEBOUNCE` (from `now`,
/// the latest wake) AND `MIN_WAKE_SPACING` has passed since the previous fetch started — but never
/// later than the normal interval `deadline`. Pure.
fn wake_fetch_at(now: Instant, fetch_started: Instant, deadline: Instant) -> Instant {
    (now + WAKE_DEBOUNCE)
        .max(fetch_started + MIN_WAKE_SPACING)
        .min(deadline)
}

// ---- telemetry emission ----

/// Surface the feed state to widgets as a `stocks.status` text sample (a Text meter / the settings
/// badge bind it) — mirrors mqtt.rs / ha.rs's single-status-transport design.
fn emit_status(t: &Telemetry, status: &str) {
    emit_batch(t, &[SensorSample::text("stocks.status", now_ms(), status)]);
}

/// Emit `batch` and remember it, for windows that open before the next poll.
fn emit_batch(t: &Telemetry, batch: &[SensorSample]) {
    if !batch.is_empty() {
        t.stocks.latest.remember(batch);
        t.emit(batch);
    }
}

impl StocksState {
    /// The cached samples among the ids a window just started consuming. Also wakes the poll loop
    /// when a newly demanded symbol has nothing cached yet.
    pub(crate) fn primed(&self, added: &[String]) -> Vec<SensorSample> {
        let wake = {
            let attempted = self.attempted();
            has_uncached_symbol(added, |sym| {
                let prefix = format!("stocks.{sym}.");
                attempted.contains(sym) || self.latest.any(|id| id.starts_with(&prefix))
            })
        };
        if wake {
            self.wake.notify_one();
        }
        self.latest.primed(added)
    }

    fn attempted(&self) -> std::sync::MutexGuard<'_, std::collections::HashSet<String>> {
        self.attempted.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// Whether `added` demands a symbol (`stocks.<SYM>.<field>`) for which `cached(SYM)` is false — i.e.
/// no fetch has covered (or tried) it yet and the poll loop should run early. Pure.
fn has_uncached_symbol(added: &[String], cached: impl Fn(&str) -> bool) -> bool {
    symbols_from_active(added.iter().map(String::as_str))
        .iter()
        .any(|sym| !cached(sym))
}

/// What to fetch now: the saved symbols plus the ones a mounted Ticker subscribes to. `None` while no
/// ticker is mounted, or when only the studio's `*` wildcard asks and names nothing concrete.
fn wanted_symbols(demand: &Demand, configured: &[String]) -> Option<Vec<String>> {
    let active = demand.read(|map, reported| {
        wanted_after_report(map, reported, |id| id.starts_with("stocks."))
            .then(|| symbols_from_active(map.values().flatten().map(String::as_str)))
    })?;
    Some(merge_symbols(configured, &active)).filter(|symbols| !symbols.is_empty())
}

// ---- connection / poll task ----

/// A reqwest client with a browser-ish User-Agent + timeout. Yahoo's keyless endpoint rejects a bare
/// client (429/401), so a realistic UA is required; this is the ToS-gray part, documented at the top.
fn http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) \
             Chrome/123.0 Safari/537.36",
        )
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())
}

/// Whether the provider answered the question: a quote, or 404 for a symbol it doesn't know (half typed,
/// say), which must not count as an outage and delay the corrected one.
fn answered(status: reqwest::StatusCode) -> bool {
    status.is_success() || status == reqwest::StatusCode::NOT_FOUND
}

async fn fetch_chart(client: &reqwest::Client, symbol: &str) -> Result<Value, String> {
    let url = yahoo_chart_url(symbol, "2m", "1d");
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(widgetsack_core::http_response::request_error)?;
    if !answered(resp.status()) {
        return Err(format!("{symbol}: HTTP {}", resp.status()));
    }
    if !resp.status().is_success() {
        return Ok(Value::Null);
    }
    widgetsack_core::http_response::read_json(resp, 8 * 1024 * 1024).await
}

/// Poll the in-demand symbols on the interval, emitting `stocks.*` telemetry: the saved ones (for
/// binding `stocks.*` onto Text/Gauge/Sparkline widgets) and whatever a mounted Ticker demands, so
/// dropping a Ticker and typing a symbol works without a separate settings step. Waits, without
/// touching the network, while nothing is mounted. Runs until stopped.
async fn run(t: Telemetry, cfg: StocksConfig) {
    let stocks = &t.stocks;
    // A new worker (or a new config) starts without the previous one's values.
    stocks.latest.clear();
    stocks.attempted().clear();
    let client = match http_client() {
        Ok(c) => c,
        Err(err) => {
            eprintln!("stocks: client build failed: {err}");
            emit_status(&t, "error");
            return;
        }
    };
    let interval = Duration::from_secs(cfg.poll_interval_secs.clamp(MIN_INTERVAL, MAX_INTERVAL));
    if cfg.provider != "yahoo" {
        eprintln!(
            "stocks: provider '{}' is not implemented; using yahoo",
            cfg.provider
        );
    }

    // `idle` re-emits a fresh "connecting" when a ticker (re)mounts after an idle gap; `fails` drives
    // exponential backoff on consecutive fetch failures so a rate-limited / down provider isn't
    // hammered every interval.
    let mut idle = true;
    let mut fails: u32 = 0;
    loop {
        let symbols = match wanted_symbols(&t.demand, &cfg.symbols) {
            Some(symbols) => symbols,
            None => {
                idle = true;
                t.demand
                    .until(|demand| wanted_symbols(demand, &cfg.symbols))
                    .await
            }
        };
        if idle {
            emit_status(&t, "connecting");
            idle = false;
        }
        // `fetched` = at least one request SUCCEEDED at the HTTP level, regardless of whether the
        // symbol was known — so an unknown ticker (empty samples) still reads as connected, and only a
        // genuine fetch failure (network / 429) trips "error" + backoff.
        let mut fetched = false;
        let fetch_started = Instant::now();
        // A wake stored before this fetch (Notify keeps one permit when nobody waits) is answered
        // by this fetch; drop it so it can't cut the next interval short.
        let _ = futures_util::FutureExt::now_or_never(stocks.wake.notified());
        stocks.attempted().extend(symbols.iter().cloned());
        for symbol in &symbols {
            match fetch_chart(&client, symbol).await {
                Ok(json) => {
                    fetched = true;
                    // Time the CPU work (parse + emit) only — the fetch above is network wait.
                    let _t = t.timings.start("plugin.stocks");
                    emit_batch(&t, &quote_to_samples(symbol, &json, now_ms()));
                }
                Err(err) => eprintln!("stocks: fetch {err}"),
            }
        }
        // Shared status vocabulary (haStatus.ts badge): connecting | connected | error.
        emit_status(&t, if fetched { "connected" } else { "error" });
        fails = if fetched { 0 } else { (fails + 1).min(5) };
        let wait = poll_wait(interval, fails, Duration::from_secs(1800));
        // A newly demanded, never-tried symbol ends the wait early — but never during a failure
        // backoff, so a rate-limited provider isn't hammered by widgets (re)mounting — and only once
        // demand settles and the previous fetch is far enough back (`wake_fetch_at`).
        let deadline = Instant::now() + wait;
        tokio::select! {
            _ = tokio::time::sleep(wait) => {}
            _ = stocks.wake.notified(), if fails == 0 => loop {
                let at = wake_fetch_at(Instant::now(), fetch_started, deadline);
                tokio::select! {
                    _ = tokio::time::sleep_until(at.into()) => break,
                    // Another newly demanded symbol: restart the debounce.
                    _ = stocks.wake.notified() => {}
                }
            },
        }
    }
}

// ---- what the app calls ----

/// Persist `plugins/stocks.json`.
pub fn save(
    t: &Telemetry,
    provider: String,
    symbols: Vec<String>,
    poll_seconds: u64,
) -> Result<(), String> {
    let cfg = StocksConfig {
        provider: if provider.is_empty() {
            default_provider()
        } else {
            provider
        },
        symbols,
        poll_interval_secs: poll_seconds.clamp(MIN_INTERVAL, MAX_INTERVAL),
    };
    write_config(&t.plugin_config("stocks")?, &cfg)
}

/// The (non-secret) config.
pub async fn status(t: &Telemetry) -> Result<StocksStatus, String> {
    let cfg = crate::load_blocking(t, load).await?;
    Ok(StocksStatus {
        configured: cfg.symbols.iter().any(|s| !s.trim().is_empty()),
        provider: cfg.provider,
        symbols: cfg.symbols,
        poll_seconds: cfg.poll_interval_secs,
    })
}

/// Start the poll task if not already running, or replace it with `restart`. Starts even with no saved
/// symbols: a Ticker widget supplies its symbol purely via telemetry demand.
pub async fn connect(t: &Telemetry, restart: bool) -> Result<(), String> {
    let make = || load(t).map(|cfg| Some(run(t.clone(), cfg)));
    t.stocks.task.start(restart, make).await
}

/// Stop the poll task (if any).
pub async fn disconnect(t: &Telemetry) {
    t.stocks.task.stop().await;
    t.stocks.latest.clear();
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn an_unknown_symbol_is_an_answer_not_an_outage() {
        use reqwest::StatusCode;
        assert!(answered(StatusCode::OK));
        assert!(answered(StatusCode::NOT_FOUND));
        assert!(!answered(StatusCode::TOO_MANY_REQUESTS));
        assert!(!answered(StatusCode::BAD_GATEWAY));
        assert!(quote_to_samples("ZZNOTREAL", &Value::Null, 0).is_empty());
    }

    #[test]
    fn only_an_uncached_demanded_symbol_wakes_the_poll() {
        let cached = |sym: &str| sym == "AAPL";
        assert!(!has_uncached_symbol(&["stocks.AAPL.price".into()], cached));
        assert!(has_uncached_symbol(
            &["stocks.AAPL.price".into(), "stocks.msft.series".into()],
            cached
        ));
        // Status / the wildcard / other sources name no symbol.
        assert!(!has_uncached_symbol(
            &["stocks.status".into(), "*".into(), "cpu.total".into()],
            cached
        ));
    }

    #[test]
    fn early_wakes_are_debounced_spaced_from_the_last_fetch_and_capped_by_the_interval() {
        let t0 = Instant::now();
        let deadline = t0 + Duration::from_secs(600);
        // Right after a fetch: wait out the minimum spacing, not just the debounce.
        assert_eq!(
            wake_fetch_at(t0 + Duration::from_secs(1), t0, deadline),
            t0 + MIN_WAKE_SPACING
        );
        // Long after the last fetch: a wake still waits for demand to settle.
        let late = t0 + Duration::from_secs(100);
        assert_eq!(wake_fetch_at(late, t0, deadline), late + WAKE_DEBOUNCE);
        // Never later than the regular poll would have run anyway.
        let soon = t0 + Duration::from_secs(10);
        assert_eq!(wake_fetch_at(t0 + Duration::from_secs(1), t0, soon), soon);
    }

    #[test]
    fn url_encodes_caret_and_uppercases() {
        assert_eq!(
            yahoo_chart_url("aapl", "2m", "1d"),
            "https://query1.finance.yahoo.com/v8/finance/chart/AAPL?range=1d&interval=2m"
        );
        assert!(yahoo_chart_url("^gspc", "2m", "1d").contains("/chart/%5EGSPC?"));
        assert!(yahoo_chart_url("btc-usd", "2m", "1d").contains("/chart/BTC-USD?"));
    }

    #[test]
    fn change_pct_guards_zero_and_nonfinite() {
        assert_eq!(change_pct(110.0, 100.0), Some(10.0));
        assert_eq!(change_pct(90.0, 100.0), Some(-10.0));
        assert_eq!(change_pct(10.0, 0.0), None);
        assert_eq!(change_pct(10.0, f64::NAN), None);
    }

    fn sample_chart() -> Value {
        json!({
            "chart": {
                "result": [{
                    "meta": {
                        "currency": "USD",
                        "symbol": "AAPL",
                        "regularMarketPrice": 110.0,
                        "chartPreviousClose": 100.0,
                        "marketState": "REGULAR"
                    },
                    "indicators": { "quote": [{ "close": [100.0, null, 105.0, 110.0] }] }
                }],
                "error": null
            }
        })
    }

    fn find<'a>(samples: &'a [SensorSample], id: &str) -> Option<&'a SensorSample> {
        samples.iter().find(|s| s.sensor == id)
    }

    #[test]
    fn quote_emits_price_change_currency_state_and_series() {
        let s = quote_to_samples("aapl", &sample_chart(), 7);

        let price = find(&s, "stocks.AAPL.price").unwrap();
        let pv = serde_json::to_value(price).unwrap();
        assert_eq!(pv["value"]["kind"], "scalar");
        assert_eq!(pv["value"]["value"], 110.0);

        let change = find(&s, "stocks.AAPL.change").unwrap();
        assert_eq!(
            serde_json::to_value(change).unwrap()["value"]["value"],
            10.0
        );
        assert_eq!(
            serde_json::to_value(find(&s, "stocks.AAPL.changeAbs").unwrap()).unwrap()["value"]["value"],
            10.0
        );
        assert_eq!(
            serde_json::to_value(find(&s, "stocks.AAPL.currency").unwrap()).unwrap()["value"]["value"],
            "USD"
        );
        assert_eq!(
            serde_json::to_value(find(&s, "stocks.AAPL.state").unwrap()).unwrap()["value"]["value"],
            "REGULAR"
        );

        // The intraday series drops the null and keeps a stable Series kind.
        let series = find(&s, "stocks.AAPL.series").unwrap();
        let sv = serde_json::to_value(series).unwrap();
        assert_eq!(sv["value"]["kind"], "series");
        assert_eq!(sv["value"]["value"], json!([100.0, 105.0, 110.0]));
    }

    #[test]
    fn unknown_symbol_yields_no_samples() {
        let empty = json!({ "chart": { "result": null, "error": { "code": "Not Found" } } });
        assert!(quote_to_samples("nope", &empty, 0).is_empty());
    }

    #[test]
    fn missing_price_emits_no_price_scalar() {
        // A body with prev-close but no regularMarketPrice must not invent a 0 price.
        let body = json!({
            "chart": { "result": [{ "meta": { "chartPreviousClose": 100.0 }, "indicators": {} }] }
        });
        let s = quote_to_samples("x", &body, 0);
        assert!(find(&s, "stocks.X.price").is_none());
        assert!(find(&s, "stocks.X.change").is_none());
        assert!(find(&s, "stocks.X.prevClose").is_some());
    }

    #[test]
    fn symbols_from_active_extracts_symbols_and_skips_sentinels() {
        let ids = [
            "stocks.NVDA.price",
            "stocks.NVDA.change", // duplicate symbol — deduped
            "stocks.AAPL.series",
            "stocks.status",        // status sentinel: not a symbol
            "*",                    // studio wildcard: not a symbol
            "cpu.total",            // unrelated sensor
            "stocks.btc-usd.price", // lowercased -> uppercased; hyphen kept
            "stocks.NVDA.bogus",    // unknown field -> ignored (not a real stocks id)
        ];
        assert_eq!(
            symbols_from_active(ids.iter().copied()),
            vec!["NVDA", "AAPL", "BTC-USD"]
        );
    }

    #[test]
    fn symbols_from_active_keeps_dotted_and_caret_symbols() {
        // Berkshire B (BRK.B) and an index (^GSPC) must survive the field split (rsplit on the LAST
        // dot), so a multi-dot symbol isn't truncated to its first segment.
        let ids = ["stocks.BRK.B.price", "stocks.^GSPC.series"];
        assert_eq!(
            symbols_from_active(ids.iter().copied()),
            vec!["BRK.B", "^GSPC"]
        );
    }

    #[test]
    fn merge_symbols_unions_config_first_uppercased_deduped() {
        let configured = vec!["aapl".to_string(), "MSFT".to_string(), "  ".to_string()];
        let active = vec!["MSFT".to_string(), "nvda".to_string()];
        assert_eq!(
            merge_symbols(&configured, &active),
            vec!["AAPL", "MSFT", "NVDA"]
        );
        // Nothing configured and nothing demanded -> empty (drives the loop's idle-skip guard).
        assert!(merge_symbols(&[], &[]).is_empty());
        // Widget-only demand (the no-plugin-config path this fix enables).
        assert_eq!(merge_symbols(&[], &active), vec!["MSFT", "NVDA"]);
    }

    #[test]
    fn config_defaults_keep_a_minimal_json_valid() {
        let cfg: StocksConfig = serde_json::from_str(r#"{ "symbols": ["AAPL"] }"#).unwrap();
        assert_eq!(cfg.provider, "yahoo");
        assert_eq!(cfg.poll_interval_secs, 60);
    }

    #[test]
    fn status_serializes_camelcase_and_carries_no_secret() {
        let v = serde_json::to_value(StocksStatus {
            configured: true,
            provider: "yahoo".to_string(),
            symbols: vec!["AAPL".to_string()],
            poll_seconds: 60,
        })
        .unwrap();
        assert_eq!(v["pollSeconds"], 60);
        assert_eq!(v["provider"], "yahoo");
        assert!(v.get("api_key").is_none() && v.get("apiKey").is_none());
    }
}
