//! Which sensors the open windows show. Expensive and remote sources read it to work only for a widget
//! that is there, and wait on it instead of asking again and again.

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use tokio::sync::watch;

/// The sensor ids in use, by window label.
pub type DemandMap = HashMap<String, HashSet<String>>;

/// Per-window record of which sensor ids are currently being consumed. A window reports its own set
/// whenever it changes; a set containing `"*"` means everything.
///
/// A plain `std::sync::Mutex` (locks are brief and synchronous — never held across an `.await`).
#[derive(Default)]
pub struct Demand {
    windows: Mutex<DemandMap>,
    reported: AtomicBool,
    changed: watch::Sender<()>,
}

impl Demand {
    fn lock(&self) -> std::sync::MutexGuard<'_, DemandMap> {
        self.windows.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Does any window want a sensor matching `pred` (or hold the `*` wildcard)? `false` before the
    /// first report: wait for a consumer. Locks briefly.
    pub(crate) fn wanted(&self, pred: impl Fn(&str) -> bool) -> bool {
        self.read(|map, reported| wanted_after_report(map, reported, pred))
    }

    /// Look at the whole map and at whether any window has reported yet, under one brief lock.
    pub(crate) fn read<T>(&self, look: impl FnOnce(&DemandMap, bool) -> T) -> T {
        look(&self.lock(), self.reported.load(Ordering::Acquire))
    }

    /// Wait until `ready` answers something, asking again only after demand changed.
    pub(crate) async fn until<T>(&self, ready: impl Fn(&Self) -> Option<T>) -> T {
        // Subscribed before the first look, so a change in between is not missed.
        let mut changed = self.changed.subscribe();
        loop {
            if let Some(answer) = ready(self) {
                return answer;
            }
            let _ = changed.changed().await; // the sender lives in `self`
        }
    }

    /// Drop and return a window's record: once it is destroyed or hidden, its ids must not
    /// keep expensive polling alive.
    pub fn remove(&self, label: &str) -> Option<HashSet<String>> {
        let ids = self.lock().remove(label);
        if ids.is_some() {
            self.changed.send_replace(());
        }
        ids
    }

    /// Has window `label` a record?
    pub fn reports(&self, label: &str) -> bool {
        self.lock().contains_key(label)
    }

    /// Store window `label`'s report and return the ids it newly wants — unless `alive()` says the
    /// window is gone. `alive` runs UNDER the lock: Tauri drops a window from its registry before the
    /// `Destroyed` handler's cleanup (`remove`) takes this lock, so a report still in flight from a
    /// dying webview either lands before that cleanup (and is cleared by it) or sees the window gone
    /// here and is dropped — it can never re-insert demand after the cleanup.
    pub fn report(
        &self,
        label: &str,
        ids: HashSet<String>,
        alive: impl FnOnce() -> bool,
    ) -> Option<Vec<String>> {
        let mut map = self.lock();
        if !alive() {
            return None;
        }
        let previous = map.get(label);
        let changed = previous != Some(&ids);
        let added = newly_added(previous, &ids);
        map.insert(label.to_string(), ids);
        self.reported.store(true, Ordering::Release);
        drop(map);
        if changed {
            self.changed.send_replace(());
        }
        Some(added)
    }
}

/// The ids in `current` that were not in the window's `previous` report (all of them for a first
/// report). Pure; sorted for a stable order.
fn newly_added(previous: Option<&HashSet<String>>, current: &HashSet<String>) -> Vec<String> {
    let mut added: Vec<String> = current
        .iter()
        .filter(|id| !previous.is_some_and(|p| p.contains(*id)))
        .cloned()
        .collect();
    added.sort();
    added
}

/// True if any window wants a sensor matching `pred`. An empty union means no demand, including the
/// zero-window state after every reporter was destroyed.
pub(crate) fn any_wanted(active: &DemandMap, pred: impl Fn(&str) -> bool) -> bool {
    active
        .values()
        .any(|ids| ids.contains("*") || ids.iter().any(|id| pred(id)))
}

pub(crate) fn wanted_after_report(
    active: &DemandMap,
    reported: bool,
    pred: impl Fn(&str) -> bool,
) -> bool {
    reported && any_wanted(active, pred)
}

/// A map built from `(label, &[ids])` pairs, for tests.
#[cfg(test)]
pub(crate) fn demand_map(entries: &[(&str, &[&str])]) -> DemandMap {
    entries
        .iter()
        .map(|(label, ids)| {
            (
                label.to_string(),
                ids.iter().map(|s| s.to_string()).collect(),
            )
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ids(ids: &[&str]) -> HashSet<String> {
        ids.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn a_report_returns_only_the_newly_wanted_ids() {
        let demand = Demand::default();
        let report = |set: &[&str]| demand.report("main", ids(set), || true).unwrap();
        assert_eq!(report(&["ha.a", "cpu.total"]), ["cpu.total", "ha.a"]);
        assert_eq!(report(&["ha.a", "ha.b"]), ["ha.b"]); // a removed id is not "added"
        assert!(report(&["ha.a", "ha.b"]).is_empty());
    }

    #[test]
    fn a_destroyed_window_drops_its_demand_and_cannot_reinsert_it() {
        let demand = Demand::default();
        demand.report("studio", ids(&["*"]), || true);
        demand.remove("studio");
        assert!(!demand.wanted(|_| true));
        // The window is already gone (its cleanup ran): the late report is dropped.
        assert_eq!(demand.report("studio", ids(&["gpu.util"]), || false), None);
        assert!(!demand.wanted(|_| true));
    }

    #[test]
    fn wanted_waits_for_a_report_then_follows_the_ids_and_the_wildcard() {
        let demand = Demand::default();
        let disk = |d: &Demand| d.wanted(|id| id.starts_with("disk."));
        assert!(!disk(&demand));
        demand.report("main", ids(&["cpu.total"]), || true);
        assert!(!disk(&demand));
        demand.report("overlay-1", ids(&["disk.c.free"]), || true);
        assert!(disk(&demand));
        demand.report("overlay-1", ids(&[]), || true);
        assert!(!disk(&demand));
        demand.report("studio", ids(&["*"]), || true);
        assert!(disk(&demand));
    }

    #[tokio::test]
    async fn until_wakes_for_a_change_and_not_for_a_repeated_report() {
        let demand = Demand::default();
        demand.report("main", ids(&["cpu.total"]), || true);
        let looks = std::cell::Cell::new(0);
        let wait = demand.until(|d| {
            looks.set(looks.get() + 1);
            d.wanted(|id| id == "rss.list").then_some(())
        });
        let report = async {
            for set in [&["cpu.total"][..], &["rss.list"]] {
                tokio::task::yield_now().await;
                demand.report("main", ids(set), || true);
            }
        };
        tokio::join!(wait, report);
        assert_eq!(looks.get(), 2);
    }
}
