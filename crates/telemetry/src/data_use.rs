//! How much this computer sent and received today and this month (`net.*.today`, `net.*.month`).
//!
//! The system counts bytes per network interface from when it starts, and forgets them when it stops. So
//! the last counters are kept in a file with what was added up: what went by while nothing was looking,
//! or while the app was closed, is still found as long as the computer wasn't restarted since.
//! Windows has totals of its own, but takes ten seconds to give them, and gave nothing when tried.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use widgetsack_core::log;

use crate::samples::SensorSample;

/// Bytes received and sent.
type Bytes = [u64; 2];

/// The start of the computer is worked out from its uptime, so it is off by a little each time.
const SAME_START_S: u64 = 60;
const SAVE_EVERY: Duration = Duration::from_secs(60);
/// Virtual interfaces come and go under new names.
const MOST_INTERFACES: usize = 64;

/// A day of the local calendar.
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct Day {
    year: u16,
    month: u16,
    day: u16,
}

impl Day {
    fn same_month(self, other: Day) -> bool {
        (self.year, self.month) == (other.year, other.month)
    }
}

/// What is known, and kept in the file.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
struct Totals {
    day: Day,
    today: Bytes,
    month: Bytes,
    /// Seconds since 1970.
    started: u64,
    /// The counters at the last look.
    seen: BTreeMap<String, Bytes>,
}

impl Totals {
    /// PURE SEAM: look at the counters of each interface. `started_day` is when the computer started.
    fn look(&mut self, now: Day, started: u64, started_day: Day, counters: &[(String, Bytes)]) {
        let first = self.day == Day::default();
        let restarted = started.abs_diff(self.started) > SAME_START_S;
        if restarted {
            self.seen.clear();
            self.started = started;
        }
        // Traffic since the last look, or since the start of the computer if that was later.
        let mut more: Bytes = [0, 0];
        for (name, now) in counters {
            let before = self.seen.get(name).copied().unwrap_or_default();
            for way in 0..2 {
                // An interface that was reset counts from zero again.
                let from = if now[way] < before[way] {
                    0
                } else {
                    before[way]
                };
                more[way] += now[way] - from;
            }
        }
        let since = if restarted { started_day } else { self.day };
        if self.day != now {
            self.today = [0, 0];
        }
        if !self.day.same_month(now) {
            self.month = [0, 0];
        }
        self.day = now;
        // Nobody knows on which days older traffic was.
        for way in 0..2 {
            if !first && since == now {
                self.today[way] += more[way];
            }
            if !first && since.same_month(now) {
                self.month[way] += more[way];
            }
        }
        if self.seen.len() + counters.len() > MOST_INTERFACES {
            self.seen.clear();
        }
        self.seen.extend(counters.iter().cloned());
    }

    fn samples(&self, ts: u64) -> Vec<SensorSample> {
        let sample = |id: &str, bytes: u64| SensorSample::scalar(id, ts, bytes as f64);
        let [down, up] = self.today;
        let [month_down, month_up] = self.month;
        vec![
            sample("net.down.today", down),
            sample("net.up.today", up),
            sample("net.today", down + up),
            sample("net.down.month", month_down),
            sample("net.up.month", month_up),
            sample("net.month", month_down + month_up),
        ]
    }
}

pub struct DataUse {
    file: Option<PathBuf>,
    totals: Totals,
    saved: Option<Instant>,
}

impl DataUse {
    pub fn open(file: Option<PathBuf>) -> Self {
        let totals = file.as_deref().and_then(read).unwrap_or_default();
        Self {
            file,
            totals,
            saved: None,
        }
    }

    pub fn sample(&mut self, ts: u64, counters: &[(String, Bytes)]) -> Vec<SensorSample> {
        let (Some(now), Ok(started)) = (local_day(0), sysinfo::System::boot_time()) else {
            return Vec::new();
        };
        let up = (ts / 1000).saturating_sub(started);
        self.totals
            .look(now, started, local_day(up).unwrap_or(now), counters);
        if self.saved.is_none_or(|at| at.elapsed() >= SAVE_EVERY) {
            self.saved = Some(Instant::now());
            self.save();
        }
        self.totals.samples(ts)
    }

    fn save(&mut self) {
        let Some(file) = &self.file else { return };
        let saved = serde_json::to_string(&self.totals)
            .map_err(|e| e.to_string())
            .and_then(|text| {
                crate::ensure_parent(file)?;
                widgetsack_core::file_io::atomic_write(file, &text)
            });
        if let Err(error) = saved {
            log::warn("sensors", "data use not saved")
                .field("error", error)
                .emit();
            self.file = None; // said once
        }
    }
}

fn read(file: &Path) -> Option<Totals> {
    serde_json::from_str(&std::fs::read_to_string(file).ok()?).ok()
}

/// The local date some seconds ago.
#[cfg(windows)]
fn local_day(seconds_ago: u64) -> Option<Day> {
    use windows::Win32::Foundation::{FILETIME, SYSTEMTIME};
    use windows::Win32::System::SystemInformation::GetSystemTimeAsFileTime;
    use windows::Win32::System::Time::{FileTimeToSystemTime, SystemTimeToTzSpecificLocalTime};
    // SAFETY: all pointers are to locals that outlive their call.
    unsafe {
        let now = GetSystemTimeAsFileTime();
        let ticks = (u64::from(now.dwHighDateTime) << 32 | u64::from(now.dwLowDateTime))
            .checked_sub(seconds_ago.checked_mul(10_000_000)?)?;
        let then = FILETIME {
            dwLowDateTime: ticks as u32,
            dwHighDateTime: (ticks >> 32) as u32,
        };
        let (mut utc, mut local) = (SYSTEMTIME::default(), SYSTEMTIME::default());
        FileTimeToSystemTime(&then, &mut utc).ok()?;
        SystemTimeToTzSpecificLocalTime(None, &utc, &mut local).ok()?;
        Some(Day {
            year: local.wYear,
            month: local.wMonth,
            day: local.wDay,
        })
    }
}

#[cfg(unix)]
fn local_day(seconds_ago: u64) -> Option<Day> {
    // SAFETY: both pointers are to locals; `localtime_r` fills the second or gives null.
    unsafe {
        let then = libc::time(std::ptr::null_mut()) - libc::time_t::try_from(seconds_ago).ok()?;
        let mut local: libc::tm = std::mem::zeroed();
        if libc::localtime_r(&then, &mut local).is_null() {
            return None;
        }
        Some(Day {
            year: u16::try_from(local.tm_year + 1900).ok()?,
            month: u16::try_from(local.tm_mon + 1).ok()?,
            day: u16::try_from(local.tm_mday).ok()?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const START: u64 = 1_000_000;
    fn day(month: u16, day: u16) -> Day {
        Day {
            year: 2026,
            month,
            day,
        }
    }
    fn at(down: u64, up: u64) -> Vec<(String, Bytes)> {
        vec![("eth".into(), [down, up])]
    }
    /// Started on 1 December, first looked at with 1000 bytes on the counter.
    fn begun() -> Totals {
        let mut totals = Totals::default();
        totals.look(day(12, 5), START, day(12, 1), &at(1000, 100));
        assert_eq!(
            (totals.today, totals.month),
            ([0, 0], [0, 0]),
            "from now on"
        );
        totals
    }

    #[test]
    fn adds_what_went_by_since_the_last_look() {
        let mut totals = begun();
        totals.look(day(12, 5), START + 1, day(12, 1), &at(1500, 110));
        totals.look(day(12, 5), START, day(12, 1), &at(1700, 110));
        assert_eq!((totals.today, totals.month), ([700, 10], [700, 10]));
    }

    #[test]
    fn a_new_day_and_a_new_month_start_at_zero() {
        let mut totals = begun();
        totals.look(day(12, 5), START, day(12, 1), &at(1500, 100));
        totals.look(day(12, 6), START, day(12, 1), &at(1600, 100));
        assert_eq!((totals.today, totals.month), ([0, 0], [600, 0]));
        totals.look(day(12, 6), START, day(12, 1), &at(1610, 100));
        assert_eq!((totals.today, totals.month), ([10, 0], [610, 0]));
        totals.look(
            Day {
                year: 2027,
                month: 12,
                day: 6,
            },
            START,
            day(12, 1),
            &at(1700, 100),
        );
        assert_eq!((totals.today, totals.month), ([0, 0], [0, 0]));
    }

    #[test]
    fn a_restart_counts_from_zero_on_the_day_it_was() {
        let mut totals = begun();
        totals.look(day(12, 5), START + 900, day(12, 5), &at(40, 4));
        assert_eq!((totals.today, totals.month), ([40, 4], [40, 4]));
        // Started yesterday, with the app closed until now.
        totals.look(day(12, 7), START + 90_000, day(12, 6), &at(300, 0));
        assert_eq!((totals.today, totals.month), ([0, 0], [340, 4]));
        totals.look(day(1, 2), START + 900_000, day(12, 30), &at(300, 0));
        assert_eq!((totals.today, totals.month), ([0, 0], [0, 0]));
    }

    #[test]
    fn interfaces_come_go_and_reset() {
        let mut totals = begun();
        let vpn = |bytes| [at(1000, 100), vec![("vpn".into(), [bytes, 0])]].concat();
        totals.look(day(12, 5), START, day(12, 1), &vpn(50));
        totals.look(day(12, 5), START, day(12, 1), &at(1000, 100));
        totals.look(day(12, 5), START, day(12, 1), &vpn(60));
        assert_eq!(totals.today, [60, 0], "it was not new the second time");
        totals.look(day(12, 5), START, day(12, 1), &vpn(5));
        assert_eq!(totals.today, [65, 0], "it was reset");
        let many: Vec<_> = (0..200).map(|n| (format!("v{n}"), [0, 0])).collect();
        totals.look(day(12, 5), START, day(12, 1), &many[..60]);
        totals.look(day(12, 5), START, day(12, 1), &many[60..120]);
        assert!(totals.seen.len() <= MOST_INTERFACES);
    }

    #[test]
    fn survives_the_app_closing_and_a_broken_file() {
        let folder =
            std::env::temp_dir().join(format!("widgetsack-data-use-{}", std::process::id()));
        let file = folder.join("plugins/data_use.json");
        let ts = 1000 * std::time::UNIX_EPOCH.elapsed().unwrap().as_secs();
        let mut first = DataUse::open(Some(file.clone()));
        assert_eq!(first.sample(ts, &at(10, 1)).len(), 6);
        let mut second = DataUse::open(Some(file.clone()));
        second.sample(ts, &at(15, 1));
        assert_eq!(second.totals.today, [5, 0]);
        std::fs::write(&file, "{ broken").unwrap();
        assert_eq!(DataUse::open(Some(file)).totals, Totals::default());
        std::fs::remove_dir_all(folder).unwrap();
        assert!(local_day(0).is_some_and(|today| today.year >= 2026));
    }
}
