//! Optional Agenda source — upcoming events from an ICS (iCalendar) feed URL. A PEER to rss.rs: a
//! server-side reqwest poller fetches the `.ics` on an interval, parses the VEVENTs (summary + start),
//! and forwards a minimal ICS snapshot over `telemetry` as the `agenda.calendar` JSON sensor (+
//! `agenda.count`). A frontend worker expands recurrences and timezones. The renderer filters
//! upcoming events and formats local labels. Demand-gated (default OFF).
//!
//! The pure seams (`unfold`, `ics_to_iso`, `parse_ics_events`, `unescape_ics`) hold the logic and are
//! unit-tested without network. DTSTART is reformatted to an ISO-8601 string so the frontend can
//! `new Date()` it directly (JS doesn't parse the ICS basic format); no epoch/leap-year math here.

use std::time::Duration;

use futures_util::future::join_all;
use serde::{Deserialize, Serialize};
use widgetsack_core::clock::now_ms;
use widgetsack_core::secure_config;

use crate::Telemetry;
use crate::feed::{FetchError, MAX_INTERVAL, MIN_INTERVAL, Outcome, Poll};
use crate::samples::{SensorSample, SensorValue};

fn default_interval() -> u64 {
    1800 // 30 min — calendars change slowly
}

/// Server-side agenda config (`plugins/agenda.json`). The `url` IS a secret: a calendar's "private
/// address" embeds an unguessable token that reads the whole calendar, so the file is stored via
/// `secure_config` (DPAPI on Windows — like the HA / LLM / MQTT tokens) and the URL never crosses the
/// bridge back to the webview (the status carries only its host).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct AgendaConfig {
    /// One address on each line.
    #[serde(default)]
    pub url: String,
    /// Optional display name for the calendar.
    #[serde(default)]
    pub title: String,
    #[serde(default = "default_interval")]
    pub poll_interval_secs: u64,
}

/// What the webview learns about the config — never the URL itself, only its host. camelCase on the
/// wire; mirrors `AgendaStatus` in `client/src/lib/widgets/plugins/agenda-types.ts`.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgendaStatus {
    pub configured: bool,
    /// The hostname of each saved calendar, in order.
    pub hosts: Vec<String>,
    pub title: String,
    pub poll_seconds: u64,
}

/// One basic event for the source count and parser tests. The rendered list uses the calendar
/// snapshot from feed_to_samples and a frontend-expanded agenda.list array. `start` is an ISO-8601
/// string (UTC `…Z`, floating, or a date-only `YYYY-MM-DD` for all-day events).
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgendaEvent {
    pub summary: String,
    pub start: String,
    pub all_day: bool,
    pub location: String,
}

// ---- pure seams (unit-tested, no I/O) ----

/// Unfold ICS content lines: a line beginning with a space or tab is a continuation of the previous
/// one (RFC 5545 folding). Returns the logical lines, CR-stripped. A leading UTF-8 BOM (some
/// servers send one) is dropped so the first line still reads `BEGIN:VCALENDAR`. Pure.
fn unfold(ics: &str) -> Vec<String> {
    let ics = ics.strip_prefix('\u{feff}').unwrap_or(ics);
    let mut lines: Vec<String> = Vec::new();
    for raw in ics.split('\n') {
        let line = raw.strip_suffix('\r').unwrap_or(raw);
        if (line.starts_with(' ') || line.starts_with('\t')) && !lines.is_empty() {
            lines.last_mut().unwrap().push_str(&line[1..]);
        } else {
            lines.push(line.to_string());
        }
    }
    lines
}

/// Unescape the RFC-5545 text escapes (`\n` `\,` `\;` `\\`). `\n` becomes a space (single-line display).
fn unescape_ics(s: &str) -> String {
    s.replace("\\n", " ")
        .replace("\\N", " ")
        .replace("\\,", ",")
        .replace("\\;", ";")
        .replace("\\\\", "\\")
}

/// The value of property `name` on a content line (`NAME:value` or `NAME;params:value`), or `None` if
/// the line is a different property. Pure.
fn prop_value<'a>(line: &'a str, name: &str) -> Option<&'a str> {
    let rest = line.strip_prefix(name)?;
    if !rest.starts_with(':') && !rest.starts_with(';') {
        return None;
    }
    Some(split_line(line)?.1)
}

/// A content line's name with its parameters, and its value. They part at the first `:` outside quotes:
/// a parameter such as `TZID="(UTC+01:00) Amsterdam"` can hold one of its own. Pure.
fn split_line(line: &str) -> Option<(&str, &str)> {
    let mut quoted = false;
    let colon = line.find(|c| {
        quoted ^= c == '"';
        c == ':' && !quoted
    })?;
    Some((&line[..colon], &line[colon + 1..]))
}

/// Reformat an ICS DTSTART value to ISO-8601 + whether it's an all-day (date-only) event. Handles
/// `YYYYMMDD` (all-day), `YYYYMMDDTHHMMSS` (floating) and `…Z` (UTC). `None` if it isn't one of those.
fn ics_to_iso(value: &str) -> Option<(String, bool)> {
    let v = value.trim();
    if v.len() == 8 && v.bytes().all(|b| b.is_ascii_digit()) {
        return Some((format!("{}-{}-{}", &v[0..4], &v[4..6], &v[6..8]), true));
    }
    let bytes = v.as_bytes();
    let datetime_length = bytes.len() == 15 || (bytes.len() == 16 && bytes[15] == b'Z');
    if datetime_length && bytes[8] == b'T' {
        let date_ok = bytes[..8].iter().all(u8::is_ascii_digit);
        let time_ok = bytes[9..15].iter().all(u8::is_ascii_digit);
        if date_ok && time_ok {
            let z = if v.ends_with('Z') { "Z" } else { "" };
            return Some((
                format!(
                    "{}-{}-{}T{}:{}:{}{}",
                    &v[0..4],
                    &v[4..6],
                    &v[6..8],
                    &v[9..11],
                    &v[11..13],
                    &v[13..15],
                    z
                ),
                false,
            ));
        }
    }
    None
}

/// Parse up to `max` VEVENTs from an ICS body into agenda events (summary + ISO start). Events with no
/// summary or unparseable start are skipped. Order is feed order; the frontend sorts + filters. Pure.
pub fn parse_ics_events(ics: &str, max: usize) -> Vec<AgendaEvent> {
    let lines = unfold(ics);
    let mut out = Vec::new();
    let mut in_event = false;
    let mut summary = String::new();
    let mut location = String::new();
    let mut start: Option<(String, bool)> = None;
    for line in &lines {
        match line.trim_end() {
            "BEGIN:VEVENT" => {
                in_event = true;
                summary.clear();
                location.clear();
                start = None;
            }
            "END:VEVENT" => {
                if in_event
                    && !summary.is_empty()
                    && let Some((s, all_day)) = start.take()
                {
                    out.push(AgendaEvent {
                        summary: unescape_ics(&summary),
                        start: s,
                        all_day,
                        location: unescape_ics(&location),
                    });
                    if out.len() >= max {
                        break;
                    }
                }
                in_event = false;
            }
            _ if in_event => {
                if let Some(v) = prop_value(line, "SUMMARY") {
                    summary = v.to_string();
                } else if let Some(v) = prop_value(line, "LOCATION") {
                    location = v.to_string();
                } else if let Some(v) = prop_value(line, "DTSTART") {
                    start = ics_to_iso(v);
                }
            }
            _ => {}
        }
    }
    out
}

/// Days since 1970-01-01 → `YYYYMMDD` (proleptic Gregorian; Hinnant's civil_from_days). Pure.
fn yyyymmdd_from_days(days: i64) -> u32 {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    (year * 10_000 + month * 100 + day) as u32
}

/// `YYYYMMDD` → days since 1970-01-01 (inverse of [`yyyymmdd_from_days`]; Hinnant's
/// days_from_civil). Pure.
fn days_from_yyyymmdd(date: u32) -> i64 {
    let (year, month, day) = (
        i64::from(date / 10_000),
        i64::from(date / 100 % 100),
        i64::from(date % 100),
    );
    let year = year - i64::from(month <= 2);
    let era = year.div_euclid(400);
    let yoe = year.rem_euclid(400);
    let mp = (month + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// The `UNTIL` date of an RRULE line (`RRULE:FREQ=WEEKLY;UNTIL=20200101T000000Z`), or `None` for
/// a COUNT-limited or unbounded rule. Pure.
fn rule_until(line: &str) -> Option<u32> {
    let rule = line.split_once(':')?.1;
    rule.split(';').find_map(|part| {
        let (key, value) = part.split_once('=')?;
        if !key.trim().eq_ignore_ascii_case("UNTIL") {
            return None;
        }
        value.trim().get(..8)?.parse().ok()
    })
}

/// The first `YYYYMMDD` an event must reach to be bridged: two days before `ts_ms`, which covers
/// any time zone's "today" without parsing zones.
fn bridge_cutoff(ts_ms: u64) -> u32 {
    yyyymmdd_from_days((ts_ms / 86_400_000) as i64 - 2)
}

/// The `YYYYMMDD` date of a DTSTART/DTEND line (`DTSTART;TZID=…:20261014T093000`). Pure.
fn property_date(line: &str) -> Option<u32> {
    split_line(line)?.1.get(..8)?.parse().ok()
}

/// One buffered VEVENT and what decides whether it can still appear in the agenda.
#[derive(Default)]
struct BridgedEvent {
    text: String,
    start: Option<u32>,
    end: Option<u32>,
    open_ended: bool,
    /// RRULE lines, and the UNTIL dates of those that have one.
    rules: usize,
    untils: Vec<u32>,
    rdate: bool,
    /// An override's RECURRENCE-ID date, and whether it applies RANGE=THISANDFUTURE.
    recurrence_id: Option<u32>,
    this_and_future: bool,
    /// The revision group the client picks ONE (the newest SEQUENCE/DTSTAMP) from: UID plus the raw
    /// RECURRENCE-ID value. No UID → the client never merges it with anything.
    uid: Option<String>,
    recurrence_value: Option<String>,
}

impl BridgedEvent {
    /// Whether nothing of this VEVENT can appear on or after `cutoff`:
    /// - a one-off event that ended before it;
    /// - an override whose RECURRENCE-ID AND own start/end are both before it (an override of a
    ///   later occurrence must stay, even when moved into the past — it hides that occurrence);
    /// - a series whose every RRULE has an UNTIL before it, allowing for its occurrence length.
    ///
    /// Kept: RANGE=THISANDFUTURE overrides, RDATE sets, COUNT-limited or unbounded rules (their
    /// end needs full expansion), and anything whose end is only known from a DURATION.
    fn ended_before(&self, cutoff: u32) -> bool {
        if self.open_ended || self.rdate || self.this_and_future {
            return false;
        }
        let before = |date: Option<u32>| date.is_some_and(|d| d < cutoff);
        if self.recurrence_id.is_some() && !before(self.recurrence_id) {
            return false;
        }
        if self.rules > 0 {
            if self.untils.len() < self.rules {
                return false;
            }
            let (Some(&until), Some(start)) = (self.untils.iter().max(), self.start) else {
                return false;
            };
            let span = self.end.map_or(0, |end| {
                (days_from_yyyymmdd(end) - days_from_yyyymmdd(start)).max(0)
            });
            return days_from_yyyymmdd(until) + span < days_from_yyyymmdd(cutoff);
        }
        match self.recurrence_id {
            // A cancelled override may carry no DTSTART: its RECURRENCE-ID alone dates it.
            Some(_) => self.end.or(self.start).is_none_or(|d| d < cutoff),
            None => before(self.end.or(self.start)),
        }
    }
}

// Keep only fields used by the calendar renderer. Private notes, attendee addresses,
// attachments, calendar URLs, and alarms do not cross the bridge. Events, overrides and finite
// series that ended before `cutoff` (YYYYMMDD) are dropped (`BridgedEvent::ended_before`): a
// multi-year feed would otherwise exceed the webview's size and event limits with history the
// agenda never shows.
fn calendar_for_bridge(body: &str, cutoff: u32) -> String {
    let mut output = String::from("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n");
    // VEVENTs are decided per revision group once the whole feed is read (`pruned_events`), so the
    // body is assembled from chunks: plain text, or the index of a buffered VEVENT.
    let mut chunks: Vec<Result<String, usize>> = Vec::new();
    let mut events: Vec<BridgedEvent> = Vec::new();
    let mut event: Option<BridgedEvent> = None;
    let mut stack: Vec<String> = Vec::new();
    let mut started = false;
    let mut ended = false;
    let kept = |path: &[String]| {
        if path.len() > 3 {
            return false;
        }
        matches!(
            path.iter()
                .map(String::as_str)
                .collect::<Vec<_>>()
                .as_slice(),
            ["VCALENDAR", "VEVENT"]
                | ["VCALENDAR", "VTIMEZONE"]
                | ["VCALENDAR", "VTIMEZONE", "STANDARD"]
                | ["VCALENDAR", "VTIMEZONE", "DAYLIGHT"]
        )
    };
    for line in unfold(body) {
        // Component names never contain whitespace; a trailing space must not unbalance the frames.
        let field = line
            .split_once(':')
            .map(|(key, value)| (key, value.trim_end()));
        if let Some((_, name)) = field.filter(|(key, _)| key.eq_ignore_ascii_case("BEGIN")) {
            if stack.is_empty() {
                if started || !name.eq_ignore_ascii_case("VCALENDAR") {
                    return "invalid calendar".into();
                }
                started = true;
            }
            if stack.len() >= 16 {
                return "invalid calendar".into();
            }
            stack.push(name.to_ascii_uppercase());
            if stack == ["VCALENDAR", "VEVENT"] {
                event = Some(BridgedEvent {
                    text: "BEGIN:VEVENT\r\n".into(),
                    ..Default::default()
                });
            } else if kept(&stack) {
                chunks.push(Ok(format!("BEGIN:{}\r\n", stack.last().unwrap())));
            }
            continue;
        }
        if let Some((_, name)) = field.filter(|(key, _)| key.eq_ignore_ascii_case("END")) {
            if stack
                .last()
                .is_some_and(|last| last.eq_ignore_ascii_case(name))
            {
                if stack == ["VCALENDAR", "VEVENT"] {
                    if let Some(mut done) = event.take() {
                        done.text.push_str("END:VEVENT\r\n");
                        chunks.push(Err(events.len()));
                        events.push(done);
                    }
                } else if kept(&stack) {
                    chunks.push(Ok(format!("END:{}\r\n", name.to_ascii_uppercase())));
                }
                if stack.len() == 1 {
                    ended = true;
                }
                stack.pop();
            } else {
                return "invalid calendar".into();
            }
            continue;
        }
        if stack.len() > 3 {
            continue;
        }
        let property = line
            .split([';', ':'])
            .next()
            .unwrap_or("")
            .to_ascii_uppercase();
        let keep = match stack
            .iter()
            .map(String::as_str)
            .collect::<Vec<_>>()
            .as_slice()
        {
            ["VCALENDAR"] => property == "METHOD",
            ["VCALENDAR", "VEVENT"] => matches!(
                property.as_str(),
                "UID"
                    | "SUMMARY"
                    | "LOCATION"
                    | "DTSTART"
                    | "DTEND"
                    | "DURATION"
                    | "RRULE"
                    | "RDATE"
                    | "EXDATE"
                    | "EXRULE"
                    | "RECURRENCE-ID"
                    | "STATUS"
                    | "SEQUENCE"
                    | "DTSTAMP"
            ),
            ["VCALENDAR", "VTIMEZONE"] => property == "TZID",
            ["VCALENDAR", "VTIMEZONE", "STANDARD"] | ["VCALENDAR", "VTIMEZONE", "DAYLIGHT"] => {
                matches!(
                    property.as_str(),
                    "DTSTART"
                        | "TZOFFSETFROM"
                        | "TZOFFSETTO"
                        | "RRULE"
                        | "RDATE"
                        | "EXDATE"
                        | "TZNAME"
                )
            }
            _ => false,
        };
        if !keep {
            continue;
        }
        match event.as_mut() {
            Some(current) if stack.len() == 2 => {
                match property.as_str() {
                    "RRULE" => {
                        current.rules += 1;
                        current.untils.extend(rule_until(&line));
                    }
                    "RDATE" => current.rdate = true,
                    "RECURRENCE-ID" => {
                        // An unreadable RECURRENCE-ID dates nothing: keep the override.
                        current.recurrence_id = Some(property_date(&line).unwrap_or(u32::MAX));
                        current.recurrence_value =
                            split_line(&line).map(|(_, v)| v.trim().to_string());
                        current.this_and_future = split_line(&line).is_some_and(|(params, _)| {
                            params.to_ascii_uppercase().contains("RANGE=THISANDFUTURE")
                        });
                    }
                    "UID" => current.uid = line.split_once(':').map(|(_, v)| v.to_string()),
                    "DTSTART" => current.start = property_date(&line),
                    "DTEND" => current.end = property_date(&line),
                    "DURATION" => current.open_ended = true,
                    _ => {}
                }
                current.text.push_str(&line);
                current.text.push_str("\r\n");
            }
            _ => chunks.push(Ok(format!("{line}\r\n"))),
        }
    }
    if !started || !ended || !stack.is_empty() {
        return "invalid calendar".into();
    }
    let pruned = pruned_events(&events, cutoff);
    for chunk in chunks {
        match chunk {
            Ok(text) => output.push_str(&text),
            Err(index) if !pruned[index] => output.push_str(&events[index].text),
            Err(_) => {}
        }
    }
    output.push_str("END:VCALENDAR\r\n");
    output
}

/// Which buffered VEVENTs to drop. The client keeps only the newest revision (SEQUENCE/DTSTAMP) per
/// UID + RECURRENCE-ID, so pruning decides per revision group: dropping a newer past revision on
/// its own would resurrect an older one that is still upcoming. A group goes only when EVERY
/// revision in it ended before `cutoff`; an event without a UID is its own group. Pure.
fn pruned_events(events: &[BridgedEvent], cutoff: u32) -> Vec<bool> {
    let group = |event: &BridgedEvent| {
        event
            .uid
            .as_deref()
            .map(|uid| (uid.to_string(), event.recurrence_value.clone()))
    };
    let mut live: std::collections::HashMap<(String, Option<String>), bool> = Default::default();
    for event in events {
        if let Some(key) = group(event) {
            *live.entry(key).or_default() |= !event.ended_before(cutoff);
        }
    }
    events
        .iter()
        .map(|event| match group(event) {
            Some(key) => !live[&key],
            None => event.ended_before(cutoff),
        })
        .collect()
}

/// The largest bridged calendar the webview worker accepts, in UTF-8 bytes. MIRRORS
/// `CALENDAR_BODY_LIMIT` in client/src/lib/core/calendarFeedContract.ts — change both together.
const CALENDAR_BRIDGE_LIMIT: usize = 1_048_576;

/// What is kept of one calendar between polls, so one that fails for a while keeps its events.
#[derive(Clone, Default)]
struct ReadCalendar {
    /// Everything inside `VCALENDAR` that the client needs.
    parts: String,
    count: usize,
}

const CALENDAR_HEAD: &str = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n";
const CALENDAR_END: &str = "END:VCALENDAR\r\n";

// The HTTP reader bounds the source body. The worker expands this minimal ICS snapshot,
// preserving timezone and recurrence rules. agenda.count remains the source event count.
/// `None` when the body is not a calendar.
fn read_calendar(body: &str, ts: u64) -> Option<ReadCalendar> {
    let calendar = calendar_for_bridge(body, bridge_cutoff(ts));
    let parts = calendar
        .strip_prefix(CALENDAR_HEAD)?
        .strip_suffix(CALENDAR_END)?;
    // METHOD speaks for its own calendar only: a cancelled one has no events, whatever it lists.
    let (methods, rest): (Vec<&str>, Vec<&str>) = parts.split_inclusive("\r\n").partition(|line| {
        line.split([';', ':'])
            .next()
            .is_some_and(|name| name.eq_ignore_ascii_case("METHOD"))
    });
    let cancelled = methods.iter().any(|line| {
        split_line(line).is_some_and(|(_, value)| value.trim().eq_ignore_ascii_case("CANCEL"))
    });
    Some(ReadCalendar {
        parts: if cancelled {
            String::new()
        } else {
            rest.concat()
        },
        count: parse_ics_events(body, usize::MAX).len(),
    })
}

// A snapshot still over the worker's limit after pruning would render as an empty agenda, so
// it reports "error" (shown as such in Settings) rather than "connected".
/// Every calendar as one, and which of them could not be read this time.
fn calendars_to_samples(
    calendars: &[ReadCalendar],
    failed: &[usize],
    ts: u64,
) -> Vec<SensorSample> {
    let parts: String = calendars.iter().map(|c| c.parts.as_str()).collect();
    let calendar = [CALENDAR_HEAD, &parts, CALENDAR_END].concat();
    let ok = failed.len() < calendars.len() && calendar.len() <= CALENDAR_BRIDGE_LIMIT;
    let json = |id: &str, value| SensorSample {
        sensor: id.into(),
        ts_ms: ts,
        value: SensorValue::Json(value),
    };
    let mut samples = vec![json("agenda.failed", serde_json::json!(failed))];
    if ok {
        let count: usize = calendars.iter().map(|c| c.count).sum();
        samples.push(json(
            "agenda.calendar",
            serde_json::json!({ "version": 1, "calendar": calendar }),
        ));
        samples.push(SensorSample::scalar("agenda.count", ts, count as f64));
    }
    let status = if ok { "connected" } else { "error" };
    samples.push(SensorSample::text("agenda.status", ts, status));
    samples
}

// ---- config I/O ----

/// Load the config. `secure_config::read` decrypts a protected file and MIGRATES a legacy plaintext
/// `agenda.json` (written before the URL was treated as a secret) to the protected form on first read.
fn load(t: &Telemetry) -> Result<AgendaConfig, String> {
    match secure_config::read(&t.plugin_config("agenda")?)? {
        Some(txt) => serde_json::from_str(&txt).map_err(|e| e.to_string()),
        None => Ok(AgendaConfig {
            url: String::new(),
            title: String::new(),
            poll_interval_secs: default_interval(),
        }),
    }
}

/// The hostname of a feed URL for the status line (`webcal://` normalised like the poller does), or
/// '' when it doesn't parse. Pure — the only part of the URL the webview ever sees.
fn feed_host(url: &str) -> String {
    reqwest::Url::parse(&normalize_url(url))
        .ok()
        .and_then(|u| u.host_str().map(str::to_string))
        .unwrap_or_default()
}

/// Whether `url` is an address a calendar can be fetched from.
fn is_feed(url: &str) -> bool {
    reqwest::Url::parse(&normalize_url(url))
        .is_ok_and(|url| matches!(url.scheme(), "http" | "https") && url.host_str().is_some())
}

const MAX_CALENDARS: usize = 10;

/// The usable addresses of the config, in order.
fn feed_urls(cfg: &AgendaConfig) -> Vec<&str> {
    cfg.url.split_whitespace().filter(|u| is_feed(u)).collect()
}

/// The saved addresses that stay (all of them without `keep`), then the new ones. Pure.
fn changed_urls(saved: &[&str], keep: Option<&[usize]>, new: &str) -> Result<String, String> {
    let mut urls: Vec<&str> = Vec::new();
    for (index, url) in saved.iter().enumerate() {
        if keep.is_none_or(|keep| keep.contains(&index)) {
            urls.push(url);
        }
    }
    for url in new.split_whitespace() {
        if !is_feed(url) {
            return Err("Enter a valid HTTP, HTTPS, or webcal calendar address".into());
        }
        if !urls.contains(&url) {
            urls.push(url);
        }
    }
    if urls.len() > MAX_CALENDARS {
        return Err(format!("At most {MAX_CALENDARS} calendars"));
    }
    Ok(urls.join("\n"))
}

/// Normalise a webcal:// subscription URL to https:// for the HTTP client. Pure.
fn normalize_url(url: &str) -> String {
    let u = url.trim();
    if let Some((scheme, rest)) = u.split_once("://")
        && scheme.eq_ignore_ascii_case("webcal")
    {
        format!("https://{rest}")
    } else {
        u.to_string()
    }
}

// ---- poll task ----

fn http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent("widgetsack/agenda")
        .build()
        .map_err(|e| e.to_string())
}

const CALENDAR_BODY_CAP: usize = 16 * 1024 * 1024;

async fn fetch_text(client: &reqwest::Client, url: &str) -> Result<String, FetchError> {
    // A multi-year Google/Outlook feed is several MiB; calendar_for_bridge prunes it to what can
    // still be shown before it crosses the bridge.
    crate::rss::fetch_text_capped(client, url, CALENDAR_BODY_CAP).await
}

/// Poll the configured calendars while an Agenda widget is mounted. Runs until stopped.
async fn run(t: Telemetry, cfg: AgendaConfig) {
    let feed = &t.agenda;
    let mut poll = Poll::new(&t, feed, cfg.poll_interval_secs);
    let urls: Vec<String> = feed_urls(&cfg).into_iter().map(normalize_url).collect();
    if urls.is_empty() {
        return std::future::pending().await; // a saved address restarts the worker
    }
    let client = match http_client() {
        Ok(c) => c,
        Err(err) => {
            eprintln!("agenda: client build failed: {err}");
            feed.emit_status(&t, "error");
            return;
        }
    };
    let mut calendars = vec![ReadCalendar::default(); urls.len()];
    loop {
        poll.ready().await;
        let bodies = join_all(urls.iter().map(|url| fetch_text(&client, url))).await;
        let outcome = Outcome::of_all(&bodies);
        let ts = now_ms();
        // Parsing/pruning bodies of up to 16 MiB is CPU work: keep it off the async workers that
        // also drive every other integration and IPC command.
        let parse = tokio::task::spawn_blocking(move || {
            bodies
                .into_iter()
                .map(|body| match body {
                    Ok(body) => read_calendar(&body, ts).ok_or("not a calendar".to_string()),
                    Err(err) => Err(err.to_string()),
                })
                .collect::<Vec<_>>()
        });
        let read = {
            let _t = t.timings.start("plugin.agenda");
            parse.await
        };
        let read = match read {
            Ok(read) => read,
            Err(err) => {
                eprintln!("agenda: parse task failed: {err}");
                feed.emit_status(&t, "error");
                poll.settle(Outcome::Refused);
                continue;
            }
        };
        let mut failed = Vec::new();
        for (index, calendar) in read.into_iter().enumerate() {
            match calendar {
                Ok(calendar) => calendars[index] = calendar,
                Err(err) => {
                    eprintln!("agenda: calendar {}: {err}", index + 1);
                    failed.push(index);
                }
            }
        }
        // An answer that is not a calendar is a refusal, however well it arrived.
        poll.settle(
            if outcome == Outcome::Fetched && failed.len() == urls.len() {
                Outcome::Refused
            } else {
                outcome
            },
        );
        feed.emit(&t, &calendars_to_samples(&calendars, &failed, ts));
    }
}

// ---- what the app calls ----

/// Persist the config, sealed. Addresses are write-only: the settings only learn their hosts. `url`
/// adds calendars, and `keep` says which of the saved ones stay (all of them when it is absent).
pub fn save(
    t: &Telemetry,
    url: String,
    keep: Option<Vec<usize>>,
    title: String,
    poll_seconds: u64,
) -> Result<(), String> {
    let path = t.plugin_config("agenda")?;
    crate::ensure_parent(&path)?;
    let saved = load(t)?;
    let cfg = AgendaConfig {
        url: changed_urls(&feed_urls(&saved), keep.as_deref(), &url)?,
        title,
        poll_interval_secs: poll_seconds.clamp(MIN_INTERVAL, MAX_INTERVAL),
    };
    let txt = serde_json::to_string_pretty(&cfg).map_err(|e| e.to_string())?;
    secure_config::write(&path, &txt)
}

/// The config without the address itself.
pub async fn status(t: &Telemetry) -> Result<AgendaStatus, String> {
    let cfg = crate::load_blocking(t, load).await?;
    Ok(AgendaStatus {
        configured: !feed_urls(&cfg).is_empty(),
        hosts: feed_urls(&cfg).into_iter().map(feed_host).collect(),
        title: cfg.title,
        poll_seconds: cfg.poll_interval_secs,
    })
}

/// Start the poll task if not already running, or replace it with `restart`.
pub async fn connect(t: &Telemetry, restart: bool) -> Result<(), String> {
    let make = || load(t).map(|cfg| Some(run(t.clone(), cfg)));
    t.agenda.task.start(restart, make).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn feed_to_samples(body: &str, ts: u64) -> Vec<SensorSample> {
        match read_calendar(body, ts) {
            Some(calendar) => calendars_to_samples(&[calendar], &[], ts),
            None => calendars_to_samples(&[ReadCalendar::default()], &[0], ts),
        }
    }

    fn calendar_of(samples: &[SensorSample]) -> &serde_json::Value {
        let sample = samples.iter().find(|s| s.sensor == "agenda.calendar");
        let Some(SensorValue::Json(payload)) = sample.map(|s| &s.value) else {
            panic!("calendar payload");
        };
        payload
    }

    #[test]
    fn a_colon_in_a_quoted_time_zone_name_is_not_the_value() {
        let line = r#"DTSTART;TZID="(UTC+01:00) Amsterdam":20260105T090000"#;
        assert_eq!(prop_value(line, "DTSTART"), Some("20260105T090000"));
        assert_eq!(property_date(line), Some(20260105));
        assert_eq!(property_date("DTSTART:20260105"), Some(20260105));
        assert_eq!(
            prop_value(r#"SUMMARY:"Call": Anna"#, "SUMMARY"),
            Some(r#""Call": Anna"#)
        );
    }

    #[test]
    fn unfold_joins_continuation_lines() {
        let ics = "SUMMARY:Long event\r\n  that wraps\r\nDTSTART:20261231";
        let lines = unfold(ics);
        assert_eq!(lines[0], "SUMMARY:Long event that wraps");
        assert_eq!(lines[1], "DTSTART:20261231");
    }

    #[test]
    fn ics_to_iso_handles_the_three_forms() {
        assert_eq!(ics_to_iso("20261231"), Some(("2026-12-31".into(), true)));
        assert_eq!(
            ics_to_iso("20261231T180000Z"),
            Some(("2026-12-31T18:00:00Z".into(), false))
        );
        assert_eq!(
            ics_to_iso("20261231T093000"),
            Some(("2026-12-31T09:30:00".into(), false))
        );
        assert_eq!(ics_to_iso("garbage"), None);
    }

    #[test]
    fn malformed_date_text_does_not_panic_or_accept_suffixes() {
        for value in [
            "20261231T12345é",
            "20261231T123456garbage",
            "20261231T123456ZZ",
        ] {
            assert_eq!(ics_to_iso(value), None, "{value}");
        }
    }

    #[test]
    fn unescape_ics_decodes_text_escapes() {
        assert_eq!(
            unescape_ics("Lunch with Bob\\, then gym"),
            "Lunch with Bob, then gym"
        );
        assert_eq!(unescape_ics("line1\\nline2"), "line1 line2");
    }

    #[test]
    fn parses_vevents_with_params_and_skips_incomplete() {
        let ics = "BEGIN:VCALENDAR\r\n\
            BEGIN:VEVENT\r\n\
            SUMMARY:Standup\r\n\
            DTSTART;TZID=Europe/London:20261231T093000\r\n\
            LOCATION:Room 2\r\n\
            END:VEVENT\r\n\
            BEGIN:VEVENT\r\n\
            SUMMARY;LANGUAGE=en:All-day off\r\n\
            DTSTART;VALUE=DATE:20270101\r\n\
            END:VEVENT\r\n\
            BEGIN:VEVENT\r\n\
            DTSTART:20270102T100000Z\r\n\
            END:VEVENT\r\n\
            END:VCALENDAR";
        let ev = parse_ics_events(ics, 10);
        assert_eq!(ev.len(), 2); // the third (no SUMMARY) is skipped
        assert_eq!(
            ev[0],
            AgendaEvent {
                summary: "Standup".into(),
                start: "2026-12-31T09:30:00".into(),
                all_day: false,
                location: "Room 2".into(),
            }
        );
        assert_eq!(ev[1].summary, "All-day off");
        assert!(ev[1].all_day);
        assert_eq!(ev[1].start, "2027-01-01");
    }

    #[test]
    fn respects_the_max() {
        let mut ics = String::from("BEGIN:VCALENDAR\n");
        for i in 0..5 {
            ics.push_str(&format!(
                "BEGIN:VEVENT\nSUMMARY:E{i}\nDTSTART:2027010{}T100000Z\nEND:VEVENT\n",
                i + 1
            ));
        }
        ics.push_str("END:VCALENDAR");
        assert_eq!(parse_ics_events(&ics, 3).len(), 3);
    }

    #[test]
    fn invalid_feed_reports_error_instead_of_connected() {
        let samples = feed_to_samples("<html>Not a calendar</html>", 9);
        assert!(samples.iter().any(|sample| sample.sensor == "agenda.status"
            && matches!(&sample.value, SensorValue::Text(status) if status == "error")));
    }

    #[test]
    fn a_leading_bom_and_trailing_frame_whitespace_still_read_as_a_calendar() {
        let body = "\u{feff}BEGIN:VCALENDAR \r\nBEGIN:VEVENT\t\r\nUID:a\r\nSUMMARY:Standup\r\n\
            DTSTART:20261014T090000Z\r\nEND:VEVENT \r\nEND:VCALENDAR\r\n";
        let samples = feed_to_samples(body, 1_791_979_200_000);
        assert!(samples.iter().any(|sample| sample.sensor == "agenda.status"
            && matches!(&sample.value, SensorValue::Text(status) if status == "connected")));
        let calendar = calendar_for_bridge(body, 20261012);
        assert!(calendar.starts_with("BEGIN:VCALENDAR\r\n"));
        assert!(calendar.contains("BEGIN:VEVENT\r\nUID:a\r\n"));
        assert!(calendar.ends_with("END:VEVENT\r\nEND:VCALENDAR\r\n"));
        assert_eq!(parse_ics_events(body, 10).len(), 1);
    }

    #[test]
    fn rule_until_and_day_numbers_round_trip() {
        assert_eq!(
            rule_until("RRULE:FREQ=WEEKLY;UNTIL=20210101T000000Z;BYDAY=MO"),
            Some(20210101)
        );
        assert_eq!(
            rule_until("RRULE:until=20210101;FREQ=DAILY"),
            Some(20210101)
        );
        assert_eq!(rule_until("RRULE:FREQ=WEEKLY;COUNT=3"), None);
        assert_eq!(rule_until("RRULE:FREQ=WEEKLY;UNTIL=bad"), None);
        for days in [-1, 0, 19_782, 20_740, 40_000] {
            assert_eq!(days_from_yyyymmdd(yyyymmdd_from_days(days)), days);
        }
    }

    #[test]
    fn a_pruned_calendar_still_over_the_worker_limit_is_not_reported_connected() {
        let status = |body: &str| {
            feed_to_samples(body, 1_791_979_200_000)
                .into_iter()
                .find(|sample| sample.sensor == "agenda.status")
                .and_then(|sample| match sample.value {
                    SensorValue::Text(status) => Some(status),
                    _ => None,
                })
        };
        let future = |n: usize| {
            let mut body = String::from("BEGIN:VCALENDAR\n");
            for i in 0..n {
                body.push_str(&format!(
                    "BEGIN:VEVENT\nUID:{i}\nSUMMARY:{}\nDTSTART:20301014T090000Z\nEND:VEVENT\n",
                    "x".repeat(200)
                ));
            }
            body + "END:VCALENDAR\n"
        };
        assert_eq!(status(&future(100)), Some("connected".into()));
        let large = future(5_000);
        assert!(calendar_for_bridge(&large, 20261012).len() > CALENDAR_BRIDGE_LIMIT);
        assert_eq!(status(&large), Some("error".into()));
    }

    #[test]
    fn bridge_cutoff_is_two_days_before_the_sample_date() {
        assert_eq!(yyyymmdd_from_days(0), 19700101);
        assert_eq!(yyyymmdd_from_days(-1), 19691231);
        assert_eq!(yyyymmdd_from_days(19_781), 20240228);
        assert_eq!(yyyymmdd_from_days(19_782), 20240229); // leap day
        assert_eq!(yyyymmdd_from_days(19_783), 20240301);
        // 2026-10-14T12:00Z → events must reach 2026-10-12.
        assert_eq!(bridge_cutoff(1_791_979_200_000), 20261012);
        assert_eq!(
            property_date("DTSTART;TZID=Europe/London:20261014T093000"),
            Some(20261014)
        );
        assert_eq!(property_date("DTSTART;VALUE=DATE:20261014"), Some(20261014));
        assert_eq!(property_date("DTSTART:bad"), None);
    }

    #[test]
    fn bridge_prunes_revisions_per_uid_and_recurrence_id_group() {
        let event =
            |uid: &str, props: &str| format!("BEGIN:VEVENT\nUID:{uid}\n{props}END:VEVENT\n");
        let body = [
            "BEGIN:VCALENDAR\n".to_string(),
            // The newest revision moved the meeting into the past; the older one is still upcoming.
            // Dropping only the newer one would resurrect the stale future revision in the agenda.
            event("moved", "SEQUENCE:0\nSUMMARY:moved-v0\nDTSTART:20301014T090000Z\n"),
            event("moved", "SEQUENCE:1\nSUMMARY:moved-v1\nDTSTART:20200101T090000Z\n"),
            // Same for an override's revisions (grouped by UID + RECURRENCE-ID).
            event(
                "series",
                "RECURRENCE-ID:20200108T090000Z\nSEQUENCE:0\nSUMMARY:ovr-v0\nDTSTART:20301014T090000Z\n",
            ),
            event(
                "series",
                "RECURRENCE-ID:20200108T090000Z\nSEQUENCE:1\nSUMMARY:ovr-v1\nDTSTART:20200108T120000Z\n",
            ),
            // Another occurrence's past override is its own group and still prunes.
            event(
                "series",
                "RECURRENCE-ID:20200115T090000Z\nSUMMARY:ovr-other\nDTSTART:20200115T120000Z\n",
            ),
            // Every revision ended → the whole group goes.
            event("past", "SEQUENCE:0\nSUMMARY:past-v0\nDTSTART:20200101T090000Z\n"),
            event("past", "SEQUENCE:1\nSUMMARY:past-v1\nDTSTART:20200102T090000Z\n"),
            "END:VCALENDAR\n".to_string(),
        ]
        .concat();
        let bridged = calendar_for_bridge(&body, 20261012);
        for kept in ["moved-v0", "moved-v1", "ovr-v0", "ovr-v1"] {
            assert!(bridged.contains(&format!("SUMMARY:{kept}\r\n")), "{kept}");
        }
        for dropped in ["ovr-other", "past-v0", "past-v1"] {
            assert!(
                !bridged.contains(&format!("SUMMARY:{dropped}\r\n")),
                "{dropped}"
            );
        }
    }

    #[test]
    fn bridge_drops_events_overrides_and_series_that_ended_before_the_cutoff() {
        let event = |uid: &str, props: &str| {
            format!("BEGIN:VEVENT\nUID:{uid}\nSUMMARY:{uid}\n{props}END:VEVENT\n")
        };
        let body = [
            "BEGIN:VCALENDAR\n".to_string(),
            event("old", "DTSTART:20200101T090000Z\nDTEND:20200101T100000Z\n"),
            event("old-allday", "DTSTART;VALUE=DATE:20200101\n"),
            event("weekly", "DTSTART:20200101T090000Z\nRRULE:FREQ=WEEKLY\n"),
            event(
                "moved",
                "RECURRENCE-ID:20200108T090000Z\nDTSTART:20200108T120000Z\n",
            ),
            event(
                "moved-forward",
                "RECURRENCE-ID:20200108T090000Z\nDTSTART:20261020T120000Z\n",
            ),
            event(
                "moved-back",
                "RECURRENCE-ID:20261020T090000Z\nDTSTART:20200108T120000Z\n",
            ),
            event(
                "cancelled-old",
                "RECURRENCE-ID:20200108T090000Z\nSTATUS:CANCELLED\n",
            ),
            event(
                "this-and-future",
                "RECURRENCE-ID;RANGE=THISANDFUTURE:20200108T090000Z\nDTSTART:20200108T120000Z\n",
            ),
            event(
                "this-and-future-quoted",
                "RECURRENCE-ID;TZID=\"(UTC+01:00) Amsterdam\";RANGE=THISANDFUTURE:20200108T090000\nDTSTART:20200108T120000Z\n",
            ),
            event(
                "ended-series",
                "DTSTART:20200101T090000Z\nDTEND:20200101T100000Z\nRRULE:FREQ=WEEKLY;UNTIL=20210101T000000Z\n",
            ),
            event(
                "until-today",
                "DTSTART:20200101T090000Z\nRRULE:FREQ=DAILY;UNTIL=20261014T000000Z\n",
            ),
            event(
                "long-occurrence",
                "DTSTART;VALUE=DATE:20261001\nDTEND;VALUE=DATE:20261020\nRRULE:FREQ=YEARLY;UNTIL=20261001\n",
            ),
            event(
                "counted",
                "DTSTART:20200101T090000Z\nRRULE:FREQ=WEEKLY;COUNT=3\n",
            ),
            event(
                "ended-with-rdate",
                "DTSTART:20200101T090000Z\nRRULE:FREQ=WEEKLY;UNTIL=20210101T000000Z\nRDATE:20300101T090000Z\n",
            ),
            event("long", "DTSTART:20200101T090000Z\nDTEND:20261101T090000Z\n"),
            event("duration", "DTSTART:20200101T090000Z\nDURATION:P1D\n"),
            event("today", "DTSTART:20261014T090000Z\n"),
            event("undated", ""),
            "END:VCALENDAR\n".to_string(),
        ]
        .concat();
        let bridged = calendar_for_bridge(&body, 20261012);
        for kept in [
            "weekly",
            "moved-forward",
            "moved-back",
            "this-and-future",
            "this-and-future-quoted",
            "until-today",
            "long-occurrence",
            "counted",
            "ended-with-rdate",
            "long",
            "duration",
            "today",
            "undated",
        ] {
            assert!(
                bridged.contains(&format!("UID:{kept}\r\n")),
                "{kept} was dropped"
            );
        }
        for dropped in [
            "old",
            "old-allday",
            "moved",
            "cancelled-old",
            "ended-series",
        ] {
            assert!(
                !bridged.contains(&format!("UID:{dropped}\r\n")),
                "{dropped} was kept"
            );
        }
        assert_eq!(bridged.matches("BEGIN:VEVENT").count(), 13);
        assert_eq!(bridged.matches("END:VEVENT").count(), 13);
        assert!(bridged.ends_with("END:VCALENDAR\r\n"));
    }

    #[test]
    fn calendar_projection_rejects_missing_or_mismatched_frames_and_excess_depth() {
        for body in [
            "<html>Private page</html>",
            "BEGIN:VCALENDAR\nBEGIN:VEVENT\nEND:VCALENDAR",
            "BEGIN:VCALENDAR",
            "BEGIN:VEVENT\nEND:VEVENT",
            "BEGIN:VCALENDAR\nEND:VCALENDAR\nBEGIN:VCALENDAR\nEND:VCALENDAR",
        ] {
            assert_eq!(calendar_for_bridge(body, 0), "invalid calendar");
        }
        let body = format!("BEGIN:VCALENDAR\n{}", "BEGIN:X\n".repeat(10000));
        assert_eq!(calendar_for_bridge(&body, 0), "invalid calendar");
        assert!(calendar_for_bridge("begin:vcalendar\nbegin:vevent\nsummary:Call\ndtstart:20261014T090000Z\nend:vevent\nend:vcalendar", 0).contains("summary:Call"));
    }

    #[test]
    fn bridge_calendar_preserves_rules_and_zones_without_unused_private_fields() {
        let body = "BEGIN:VCALENDAR\nURL:https://private.example/secret-feed\nBEGIN:VTIMEZONE\nTZID:Europe/London\nBEGIN:DAYLIGHT\nDTSTART:19700329T010000\nTZOFFSETFROM:+0000\nTZOFFSETTO:+0100\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU\nEND:DAYLIGHT\nEND:VTIMEZONE\nBEGIN:VEVENT\nUID:weekly\nSUMMARY:Call\nDTSTART;TZID=Europe/London:20261014T093000\nRRULE:FREQ=WEEKLY;COUNT=4\nEXDATE;TZID=Europe/London:20261021T093000\nDESCRIPTION:Private notes\nATTENDEE:mailto:private@example.com\nURL:https://private.example/secret-event\nBEGIN:VALARM\nDESCRIPTION:Private alarm\nEND:VALARM\nEND:VEVENT\nEND:VCALENDAR";
        let samples = feed_to_samples(body, 5);
        let payload = calendar_of(&samples);
        assert_eq!(payload["version"], 1);
        let calendar = payload["calendar"].as_str().expect("calendar text");
        assert!(calendar.contains("RRULE:FREQ=WEEKLY;COUNT=4"));
        assert!(calendar.contains("TZID:Europe/London"));
        assert!(calendar.contains("TZOFFSETTO:+0100"));
        assert!(calendar.contains("EXDATE;TZID=Europe/London:20261021T093000"));
        assert!(!calendar.contains("private"));
        assert!(!calendar.contains("VALARM"));
    }

    #[test]
    fn feed_samples_preserve_future_events_after_a_long_historical_prefix() {
        let mut body = String::from("BEGIN:VCALENDAR\n");
        for i in 0..70 {
            body.push_str(&format!(
                "BEGIN:VEVENT\nSUMMARY:Past {i}\nDTSTART:20200101T100000Z\nEND:VEVENT\n"
            ));
        }
        body.push_str("BEGIN:VEVENT\nSUMMARY:Future meeting\nDTSTART:20300101T100000Z\nEND:VEVENT\nEND:VCALENDAR");
        let samples = feed_to_samples(&body, 9);
        let events = calendar_of(&samples);
        let calendar = events["calendar"].as_str().unwrap();
        assert_eq!(parse_ics_events(calendar, usize::MAX).len(), 71);
        assert!(calendar.contains("SUMMARY:Future meeting"));
    }

    #[test]
    fn several_calendars_become_one_and_a_failed_one_keeps_its_events() {
        let body = |uid: &str, head: &str| {
            format!(
                "BEGIN:VCALENDAR\n{head}\nBEGIN:VEVENT\nUID:{uid}\nSUMMARY:{uid}\nDTSTART:20300101T100000Z\nEND:VEVENT\nEND:VCALENDAR"
            )
        };
        let read = |uid, head| read_calendar(&body(uid, head), 9).unwrap();
        let calendars = [
            read("work", "METHOD:PUBLISH"),
            read("home", ""),
            read("gone", "METHOD:CANCEL"),
        ];
        let samples = calendars_to_samples(&calendars, &[1], 9);
        let calendar = calendar_of(&samples)["calendar"].as_str().unwrap();
        assert_eq!(calendar.matches("BEGIN:VCALENDAR").count(), 1);
        assert!(calendar.contains("SUMMARY:work") && calendar.contains("SUMMARY:home"));
        assert!(!calendar.contains("SUMMARY:gone") && !calendar.contains("METHOD"));
        let json = |id: &str| {
            let sample = samples.iter().find(|s| s.sensor == id).unwrap();
            serde_json::to_value(&sample.value).unwrap()["value"].clone()
        };
        assert_eq!(json("agenda.failed"), serde_json::json!([1]));
        assert_eq!(json("agenda.status"), "connected");
        // Nothing could be read: the events shown so far stay, and the status says so.
        let samples = calendars_to_samples(&calendars, &[0, 1, 2], 9);
        assert!(samples.iter().all(|s| s.sensor != "agenda.calendar"));
    }

    #[test]
    fn calendars_are_added_and_removed_without_the_others_changing() {
        let saved = ["https://a.example/1", "webcal://b.example/2"];
        let change = |keep: Option<&[usize]>, new| changed_urls(&saved, keep, new);
        assert_eq!(change(None, "").unwrap(), saved.join("\n"));
        assert_eq!(
            change(None, " https://c.example/3 https://a.example/1 ").unwrap(),
            [saved[0], saved[1], "https://c.example/3"].join("\n")
        );
        assert_eq!(change(Some(&[1]), "").unwrap(), saved[1]);
        assert_eq!(change(Some(&[]), "").unwrap(), "");
        assert!(change(None, "ftp://x").is_err());
        let many: Vec<String> = (0..11).map(|n| format!("https://x.example/{n}")).collect();
        assert!(changed_urls(&[], None, &many.join(" ")).is_err());
    }

    #[test]
    fn subscription_schemes_are_case_insensitive_like_the_settings_form() {
        let cfg = AgendaConfig {
            url: "WEBCAL://calendar.example/private.ics".into(),
            title: String::new(),
            poll_interval_secs: 300,
        };
        assert!(is_feed(&cfg.url));
        assert_eq!(
            normalize_url(&cfg.url),
            "https://calendar.example/private.ics"
        );
        assert_eq!(feed_host(&cfg.url), "calendar.example");
    }

    #[test]
    fn normalize_url_rewrites_webcal() {
        assert_eq!(
            normalize_url("webcal://ex.com/cal.ics"),
            "https://ex.com/cal.ics"
        );
        assert_eq!(
            normalize_url("https://ex.com/cal.ics"),
            "https://ex.com/cal.ics"
        );
    }

    #[test]
    fn feed_host_exposes_only_the_hostname() {
        assert_eq!(
            feed_host("https://calendar.google.com/calendar/ical/SECRET-TOKEN/basic.ics"),
            "calendar.google.com"
        );
        assert_eq!(
            feed_host("webcal://cal.example/private/abc.ics"),
            "cal.example"
        );
        assert_eq!(feed_host(""), "");
        assert_eq!(feed_host("not a url"), "");
    }

    #[test]
    fn status_never_serializes_the_url() {
        let status = AgendaStatus {
            configured: true,
            hosts: vec!["cal.example".into()],
            title: "t".into(),
            poll_seconds: 1800,
        };
        let v = serde_json::to_value(&status).unwrap();
        assert_eq!(v["hosts"][0], "cal.example");
        assert!(v.get("url").is_none());
        assert_eq!(v["pollSeconds"], 1800);
    }

    #[test]
    fn feeds_are_http_or_webcal() {
        assert!(is_feed("https://ex.com/c.ics"));
        assert!(is_feed("webcal://ex.com/c.ics"));
        assert!(!is_feed("ftp://x"));
        assert!(!is_feed(""));
    }
}
