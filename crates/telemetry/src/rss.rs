//! Optional RSS / Atom headlines source — a PEER to weather.rs / stocks.rs. A server-side reqwest
//! poller fetches the configured feed URL on an interval, extracts the item titles + links, and
//! forwards them over the EXISTING `telemetry` event as an `rss.list` JSON sensor (+ `rss.count`), so
//! the unchanged frontend hub ingests them like any other sensor (the RSS widget reads the list).
//!
//! Why a hand-rolled parser (not an XML crate): this app is deliberately lean and a "headlines" widget
//! only needs each item's title + link. The pure `parse_feed_items` seam scans for `<item>` (RSS) /
//! `<entry>` (Atom) blocks and pulls the title (CDATA- + entity-aware) and link — unit-tested without
//! network. Demand-gated (default OFF) like the other external-fetch sources.

use std::time::Duration;

use futures_util::future::join_all;
use serde::{Deserialize, Serialize};
use widgetsack_core::clock::now_ms;

use crate::Telemetry;
use crate::feed::{
    FetchError, MAX_INTERVAL, MIN_INTERVAL, Outcome, Poll, read_config, write_config,
};
use crate::samples::{SensorSample, SensorValue};

const MAX_ITEMS_CAP: u32 = 30;
const MAX_FEEDS: usize = 10;

fn default_interval() -> u64 {
    900 // 15 min
}
fn default_count() -> u32 {
    8
}

/// Server-side RSS config (`plugins/rss.json`). No secrets (public feeds), so all non-secret.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RssConfig {
    #[serde(default)]
    pub url: String,
    #[serde(default = "default_count")]
    pub count: u32,
    /// Optional display name for the feed (shown as the widget header).
    #[serde(default)]
    pub title: String,
    #[serde(default = "default_interval")]
    pub poll_interval_secs: u64,
}

/// What the webview learns about the config (all non-secret). camelCase on the wire.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RssStatus {
    pub configured: bool,
    pub url: String,
    pub count: u32,
    pub title: String,
    pub poll_seconds: u64,
}

/// One headline. Mirrors `FeedItem` in `client/src/lib/core/rss.ts`.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct FeedItem {
    pub title: String,
    pub link: String,
}

// ---- pure seams (unit-tested, no I/O) ----

/// Unescape the XML/HTML entities that show up in feed titles: any numeric one, and the common named
/// ones. One pass, so a double-escaped entity (e.g. `&amp;lt;`) resolves to its single-escaped literal,
/// not past it. Anything else stays as written.
fn unescape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        let entity = rest
            .find(';')
            .and_then(|end| Some((end, entity(&rest[1..end])?)));
        let (len, c) = entity.map_or((1, '&'), |(end, c)| (end + 1, c));
        out.push(c);
        rest = &rest[len..];
    }
    out.push_str(rest);
    out
}

/// The character an entity's name (between `&` and `;`) stands for.
fn entity(name: &str) -> Option<char> {
    if let Some(number) = name.strip_prefix('#') {
        let code = match number.strip_prefix(['x', 'X']) {
            Some(hex) => u32::from_str_radix(hex, 16),
            None => number.parse(),
        };
        return char::from_u32(code.ok()?).filter(|c| !c.is_control());
    }
    Some(match name {
        "lt" => '<',
        "gt" => '>',
        "quot" => '"',
        "apos" => '\'',
        "amp" => '&',
        "nbsp" => '\u{a0}',
        "hellip" => '…',
        "ndash" => '–',
        "mdash" => '—',
        "lsquo" => '‘',
        "rsquo" => '’',
        "ldquo" => '“',
        "rdquo" => '”',
        _ => return None,
    })
}

/// The text content of the FIRST `<tag>…</tag>` in `block`, CDATA-unwrapped + entity-unescaped, or
/// `None` if absent. Skips the opening tag's attributes. Pure.
fn extract_tag(block: &str, tag: &str) -> Option<String> {
    let start = block.find(&format!("<{tag}"))?;
    let gt = block[start..].find('>')? + start;
    let close = format!("</{tag}>");
    let end = block[gt + 1..].find(&close)? + gt + 1;
    let raw = block[gt + 1..end].trim();
    if let Some(inner) = raw
        .strip_prefix("<![CDATA[")
        .and_then(|s| s.strip_suffix("]]>"))
    {
        Some(inner.trim().to_string())
    } else {
        Some(unescape(raw))
    }
}

/// The item link: RSS `<link>URL</link>` first, else an Atom `<link href="URL" …/>`. Empty if neither.
fn extract_link(block: &str) -> String {
    if let Some(url) = extract_tag(block, "link").filter(|u| !u.is_empty()) {
        return url;
    }
    if let Some(i) = block.find("<link")
        && let Some(h) = block[i..].find("href=")
    {
        let value = &block[i + h + 5..];
        if let Some(quote) = value.chars().next().filter(|c| matches!(c, '"' | '\''))
            && let Some(end) = value[1..].find(quote)
        {
            return unescape(&value[1..end + 1]);
        }
    }
    String::new()
}

/// Parse up to `max` headline items from an RSS or Atom feed body. RSS uses `<item>`, Atom `<entry>`;
/// the channel/feed title sits OUTSIDE those blocks so it's never picked up. Pure seam — fully tested.
pub fn parse_feed_items(xml: &str, max: usize) -> Vec<FeedItem> {
    let (open, close) = if xml.contains("<item") {
        ("<item", "</item>")
    } else {
        ("<entry", "</entry>")
    };
    let mut out = Vec::new();
    let mut rest = xml;
    while out.len() < max {
        let Some(s) = rest.find(open) else { break };
        let after = &rest[s..];
        let Some(e) = after.find(close) else { break };
        let block = &after[..e];
        if let Some(title) = extract_tag(block, "title").filter(|t| !t.is_empty()) {
            out.push(FeedItem {
                title,
                link: extract_link(block),
            });
        }
        rest = &after[e + close.len()..];
    }
    out
}

/// Build the `rss.*` samples from parsed items. Pure seam.
fn feed_to_samples(items: &[FeedItem], ts: u64) -> Vec<SensorSample> {
    let list = serde_json::to_value(items).unwrap_or(serde_json::Value::Null);
    vec![
        SensorSample {
            sensor: "rss.list".into(),
            ts_ms: ts,
            value: SensorValue::Json(list),
        },
        SensorSample::scalar("rss.count", ts, items.len() as f64),
    ]
}

// ---- config I/O (server-side) ----

fn load(t: &Telemetry) -> Result<RssConfig, String> {
    let saved = read_config(&t.plugin_config("rss")?)?;
    Ok(saved.unwrap_or_else(|| RssConfig {
        url: String::new(),
        count: default_count(),
        title: String::new(),
        poll_interval_secs: default_interval(),
    }))
}

/// The addresses in `url`: one, or several apart by spaces or line breaks.
fn feed_urls(cfg: &RssConfig) -> Vec<&str> {
    cfg.url
        .split_whitespace()
        .filter(|u| u.starts_with("http://") || u.starts_with("https://"))
        .take(MAX_FEEDS)
        .collect()
}

/// Headlines of several feeds in turns, so a busy feed doesn't push out the others. Pure.
fn take_turns(feeds: Vec<Vec<FeedItem>>, max: usize) -> Vec<FeedItem> {
    let mut feeds: Vec<_> = feeds.into_iter().map(Vec::into_iter).collect();
    let mut out: Vec<FeedItem> = Vec::new();
    while out.len() < max {
        let round: Vec<_> = feeds.iter_mut().filter_map(Iterator::next).collect();
        if round.is_empty() {
            break;
        }
        for item in round {
            if out.len() < max && !out.contains(&item) {
                out.push(item);
            }
        }
    }
    out
}

// ---- connection / poll task ----

fn http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent("widgetsack/rss")
        .build()
        .map_err(|e| e.to_string())
}

/// Body cap for a polled feed (RSS / ICS): a feed is tens of KiB; a hostile or misconfigured
/// server must not make us buffer an unbounded body into memory.
pub(crate) const FEED_BODY_CAP: usize = 1024 * 1024;

/// GET `url` and return its body as text, enforcing `cap` WHILE STREAMING (`Content-Length` is
/// checked first, then every chunk — a chunked/lying server can't exceed it either). Shared by
/// the RSS and Agenda pollers.
pub(crate) async fn fetch_text_capped(
    client: &reqwest::Client,
    url: &str,
    cap: usize,
) -> Result<String, FetchError> {
    use futures_util::StreamExt;
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(FetchError::unreached)?;
    if !resp.status().is_success() {
        return Err(FetchError::Refused(format!("HTTP {}", resp.status())));
    }
    if let Some(len) = resp.content_length()
        && len > cap as u64
    {
        return Err(FetchError::Refused(format!(
            "body too large ({len} bytes; cap {cap})"
        )));
    }
    let mut buf: Vec<u8> = Vec::new();
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(FetchError::unreached)?;
        if buf.len() + bytes.len() > cap {
            return Err(FetchError::Refused(format!(
                "body exceeded the {cap}-byte cap"
            )));
        }
        buf.extend_from_slice(&bytes);
    }
    Ok(decode_feed_body(&buf))
}

/// Feeds are overwhelmingly UTF-8; a lossy decode keeps a stray byte from failing the poll. A
/// leading UTF-8 byte-order mark is dropped so line-oriented parsers (ICS `BEGIN:VCALENDAR`) see
/// the first line as sent. Pure.
fn decode_feed_body(buf: &[u8]) -> String {
    let buf = buf.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(buf);
    String::from_utf8_lossy(buf).into_owned()
}

async fn fetch_text(client: &reqwest::Client, url: &str) -> Result<String, FetchError> {
    fetch_text_capped(client, url, FEED_BODY_CAP).await
}

/// Poll the configured feeds while an RSS widget is mounted. Runs until stopped.
async fn run(t: Telemetry, cfg: RssConfig) {
    let feed = &t.rss;
    let mut poll = Poll::new(&t, feed, cfg.poll_interval_secs);
    let urls = feed_urls(&cfg);
    if urls.is_empty() {
        return std::future::pending().await; // a saved address restarts the worker
    }
    let client = match http_client() {
        Ok(c) => c,
        Err(err) => {
            eprintln!("rss: client build failed: {err}");
            feed.emit_status(&t, "error");
            return;
        }
    };
    // Each feed's last answer, so one that fails for a while keeps its headlines.
    let mut last: Vec<Vec<FeedItem>> = vec![Vec::new(); urls.len()];
    let max = cfg.count.clamp(1, MAX_ITEMS_CAP) as usize;
    loop {
        poll.ready().await;
        let bodies = join_all(urls.iter().map(|url| fetch_text(&client, url))).await;
        poll.settle(Outcome::of_all(&bodies));
        let read = bodies.iter().any(Result::is_ok);
        {
            // Time the CPU work (parse + emit) only — the fetch above is network wait.
            let _t = t.timings.start("plugin.rss");
            for (items, body) in last.iter_mut().zip(bodies) {
                match body {
                    Ok(body) => *items = parse_feed_items(&body, max),
                    Err(err) => eprintln!("rss: fetch {err}"),
                }
            }
            if read {
                feed.emit(
                    &t,
                    &feed_to_samples(&take_turns(last.clone(), max), now_ms()),
                );
            }
        }
        feed.emit_status(&t, if read { "connected" } else { "error" });
    }
}

// ---- what the app calls ----

/// Persist `plugins/rss.json`.
pub fn save(
    t: &Telemetry,
    url: String,
    count: u32,
    title: String,
    poll_seconds: u64,
) -> Result<(), String> {
    let cfg = RssConfig {
        url: url.trim().to_string(),
        count: count.clamp(1, MAX_ITEMS_CAP),
        title,
        poll_interval_secs: poll_seconds.clamp(MIN_INTERVAL, MAX_INTERVAL),
    };
    write_config(&t.plugin_config("rss")?, &cfg)
}

/// The (non-secret) config.
pub async fn status(t: &Telemetry) -> Result<RssStatus, String> {
    let cfg = crate::load_blocking(t, load).await?;
    Ok(RssStatus {
        configured: !feed_urls(&cfg).is_empty(),
        url: cfg.url,
        count: cfg.count,
        title: cfg.title,
        poll_seconds: cfg.poll_interval_secs,
    })
}

/// Start the poll task if not already running, or replace it with `restart`.
pub async fn connect(t: &Telemetry, restart: bool) -> Result<(), String> {
    let make = || load(t).map(|cfg| Some(run(t.clone(), cfg)));
    t.rss.task.start(restart, make).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn feed_errors_do_not_disclose_private_subscription_urls() {
        let private_url =
            reqwest::Url::parse("https://example.invalid/private-calendar?token=secret-test-token")
                .unwrap();
        let error = reqwest::Client::new()
            .get("invalid URL")
            .build()
            .unwrap_err()
            .with_url(private_url);
        let message = FetchError::unreached(error).to_string();
        assert!(!message.contains("secret-test-token"), "{message}");
        assert!(!message.contains("private-calendar"), "{message}");
        assert!(message.contains("builder"), "{message}");
    }

    #[test]
    fn decode_feed_body_drops_a_leading_bom_and_tolerates_bad_bytes() {
        assert_eq!(
            decode_feed_body(b"\xEF\xBB\xBFBEGIN:VCALENDAR"),
            "BEGIN:VCALENDAR"
        );
        assert_eq!(decode_feed_body(b"<rss>"), "<rss>");
        assert_eq!(decode_feed_body(b"a\xFFb"), "a\u{fffd}b");
    }

    #[test]
    fn unescape_handles_entities_amp_last() {
        assert_eq!(unescape("Tom &amp; Jerry"), "Tom & Jerry");
        assert_eq!(unescape("a &lt;b&gt; c"), "a <b> c");
        assert_eq!(unescape("&quot;hi&#39;s&quot;"), "\"hi's\"");
        // double-escaped resolves one level (to the single-escaped literal).
        assert_eq!(unescape("&amp;lt;"), "&lt;");
        assert_eq!(
            unescape("WordPress 7.2 &#8220;Vince&#x201D;&hellip;"),
            "WordPress 7.2 “Vince”…"
        );
        // Not entities: kept as written.
        assert_eq!(
            unescape("Q&A; R&D &#0; &#xFFFFFFFF; &"),
            "Q&A; R&D &#0; &#xFFFFFFFF; &"
        );
    }

    #[test]
    fn atom_links_are_unescaped_with_either_quote() {
        assert_eq!(
            extract_link(r#"<link rel="alternate" href="https://ex.com/?a=1&amp;b=2"/>"#),
            "https://ex.com/?a=1&b=2"
        );
        assert_eq!(
            extract_link("<link href='https://ex.com/x'/>"),
            "https://ex.com/x"
        );
    }

    #[test]
    fn parses_rss_items_with_cdata_and_entities() {
        let xml = r#"<?xml version="1.0"?><rss><channel>
            <title>The Channel Title</title>
            <item><title>First &amp; Foremost</title><link>https://ex.com/1</link></item>
            <item><title><![CDATA[Second <b>story</b>]]></title><link>https://ex.com/2</link></item>
            <item><title>Third</title><link>https://ex.com/3</link></item>
        </channel></rss>"#;
        let items = parse_feed_items(xml, 10);
        assert_eq!(items.len(), 3);
        // The channel title is NOT picked up — only item titles.
        assert_eq!(
            items[0],
            FeedItem {
                title: "First & Foremost".into(),
                link: "https://ex.com/1".into()
            }
        );
        assert_eq!(items[1].title, "Second <b>story</b>"); // CDATA kept literal
        assert_eq!(items[1].link, "https://ex.com/2");
    }

    #[test]
    fn parses_atom_entries_with_href_links() {
        let xml = r#"<feed xmlns="http://www.w3.org/2005/Atom">
            <title>Atom Feed</title>
            <entry><title>Alpha</title><link href="https://ex.com/a" rel="alternate"/></entry>
            <entry><title>Beta</title><link href="https://ex.com/b"/></entry>
        </feed>"#;
        let items = parse_feed_items(xml, 10);
        assert_eq!(items.len(), 2);
        assert_eq!(
            items[0],
            FeedItem {
                title: "Alpha".into(),
                link: "https://ex.com/a".into()
            }
        );
        assert_eq!(items[1].link, "https://ex.com/b");
    }

    #[test]
    fn respects_the_max_and_skips_titleless_items() {
        let xml = "<rss><item><title>A</title></item><item><link>x</link></item><item><title>C</title></item></rss>";
        let items = parse_feed_items(xml, 2);
        assert_eq!(items.len(), 2);
        // The middle item has no title → skipped; "C" fills the second slot.
        assert_eq!(items[0].title, "A");
        assert_eq!(items[1].title, "C");
        assert_eq!(items[0].link, ""); // no link present
    }

    #[test]
    fn feed_to_samples_emits_json_list_and_count() {
        let items = vec![FeedItem {
            title: "X".into(),
            link: "u".into(),
        }];
        let s = feed_to_samples(&items, 5);
        assert_eq!(s[0].sensor, "rss.list");
        assert!(matches!(s[0].value, SensorValue::Json(_)));
        let json = serde_json::to_value(&s[0].value).unwrap();
        assert_eq!(json["kind"], "json");
        assert_eq!(json["value"][0]["title"], "X");
        assert_eq!(s[1].sensor, "rss.count");
    }

    #[test]
    fn only_http_addresses_are_feeds() {
        let mk = |u: &str| RssConfig {
            url: u.into(),
            count: 8,
            title: String::new(),
            poll_interval_secs: 900,
        };
        assert!(!feed_urls(&mk("https://example.com/feed.xml")).is_empty());
        assert!(!feed_urls(&mk("http://lan.local/rss")).is_empty());
        assert!(feed_urls(&mk("")).is_empty());
        assert!(feed_urls(&mk("example.com")).is_empty());
    }

    #[test]
    fn status_serializes_camelcase() {
        let v = serde_json::to_value(RssStatus {
            configured: true,
            url: "https://x/feed".into(),
            count: 8,
            title: "News".into(),
            poll_seconds: 900,
        })
        .unwrap();
        assert_eq!(v["pollSeconds"], 900);
        assert_eq!(v["count"], 8);
    }

    #[test]
    fn several_feeds_take_turns() {
        let feed = |name: &str, n: usize| -> Vec<FeedItem> {
            (0..n)
                .map(|i| FeedItem {
                    title: format!("{name}{i}"),
                    link: String::new(),
                })
                .collect()
        };
        let titles = |feeds, max| -> Vec<String> {
            take_turns(feeds, max)
                .into_iter()
                .map(|i| i.title)
                .collect()
        };
        assert_eq!(
            titles(vec![feed("a", 9), feed("b", 1), feed("c", 2)], 6),
            ["a0", "b0", "c0", "a1", "c1", "a2"]
        );
        // The same story in two feeds shows once.
        assert_eq!(titles(vec![feed("a", 1), feed("a", 1)], 6), ["a0"]);
        assert!(titles(vec![vec![], vec![]], 6).is_empty());
    }
}
