//! Values that widgets share as sensors. Each widget has its own set, so that one that goes, or a whole
//! window, takes only its own along: a copy of it on another monitor keeps the sensor.

use std::sync::Mutex;

use crate::Telemetry;
use crate::samples::SensorSample;

/// More than anyone has: a page that keeps making new owners must not fill the memory.
const MAX_OWNERS: usize = 200;

struct Owner {
    window: String,
    widget: String,
    samples: Vec<SensorSample>,
}

/// The one that shared last comes last, and wins where two have the same name.
#[derive(Default)]
pub struct Shared(Mutex<Vec<Owner>>);

impl Shared {
    fn owners(&self) -> std::sync::MutexGuard<'_, Vec<Owner>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub(crate) fn primed(&self, added: &[String]) -> Vec<SensorSample> {
        let owners = self.owners();
        if added.iter().any(|id| id == "*") {
            return ids(&owners)
                .iter()
                .filter_map(|id| latest(&owners, id))
                .collect();
        }
        added.iter().filter_map(|id| latest(&owners, id)).collect()
    }
}

fn ids(owners: &[Owner]) -> Vec<String> {
    let mut ids: Vec<_> = owners
        .iter()
        .flat_map(|owner| owner.samples.iter().map(|s| s.sensor.clone()))
        .collect();
    ids.sort();
    ids.dedup();
    ids
}

fn latest(owners: &[Owner], id: &str) -> Option<SensorSample> {
    owners
        .iter()
        .rev()
        .find_map(|owner| owner.samples.iter().find(|s| s.sensor == id).cloned())
}

/// What to say of the ids that left: another widget's value, or an empty one.
fn left(owners: &[Owner], gone: Vec<SensorSample>) -> Vec<SensorSample> {
    gone.into_iter()
        .map(|s| latest(owners, &s.sensor).unwrap_or(SensorSample::text(s.sensor, s.ts_ms, "")))
        .collect()
}

impl Telemetry {
    /// All that one widget shares now; nothing once it is gone.
    pub fn share(
        &self,
        window: &str,
        widget: &str,
        samples: Vec<SensorSample>,
    ) -> Result<(), String> {
        let batch = {
            let mut owners = self.shared.owners();
            let mine = owners
                .iter()
                .position(|o| o.window == window && o.widget == widget);
            let mut gone = mine.map_or_else(Vec::new, |at| owners.remove(at).samples);
            gone.retain(|old| samples.iter().all(|new| new.sensor != old.sensor));
            if owners.len() >= MAX_OWNERS {
                return Err("too many widgets share sensors".into());
            }
            let mut batch = samples.clone();
            if !samples.is_empty() {
                owners.push(Owner {
                    window: window.into(),
                    widget: widget.into(),
                    samples,
                });
            }
            batch.extend(left(&owners, gone));
            batch
        };
        if !batch.is_empty() {
            self.emit(&batch);
        }
        Ok(())
    }

    /// A closed window's widgets can't say that they are gone.
    pub fn forget_shared(&self, window: &str) {
        let batch = {
            let mut owners = self.shared.owners();
            let (gone, kept): (Vec<_>, Vec<_>) =
                owners.drain(..).partition(|owner| owner.window == window);
            *owners = kept;
            left(&owners, gone.into_iter().flat_map(|o| o.samples).collect())
        };
        if !batch.is_empty() {
            self.emit(&batch);
        }
    }

    pub fn shared_ids(&self) -> Vec<String> {
        ids(&self.shared.owners())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::samples::SensorValue;

    fn text(samples: &[SensorSample]) -> Vec<(String, String)> {
        let value = |s: &SensorSample| match &s.value {
            SensorValue::Text(text) => text.clone(),
            other => format!("{other:?}"),
        };
        samples
            .iter()
            .map(|s| (s.sensor.clone(), value(s)))
            .collect()
    }

    #[test]
    fn a_shared_value_lasts_until_its_last_widget_goes() {
        let (tell, told) = std::sync::mpsc::channel();
        let t = Telemetry::new(
            Err("none".into()),
            Box::new(move |batch, _| {
                let _ = tell.send(text(batch));
                Ok(())
            }),
        );
        let up = |value: &str| vec![SensorSample::text("widget.ci", 0, value)];
        let said = |value: &str| vec![("widget.ci".to_string(), value.to_string())];
        t.share("main", "a", up("one")).unwrap();
        t.share("overlay-1", "b", up("two")).unwrap();
        assert_eq!(
            told.try_iter().collect::<Vec<_>>(),
            [said("one"), said("two")]
        );
        // A window that shows it later starts with the last one.
        let known = t.set_demand("studio", ["widget.ci".to_string()].into(), || true);
        assert_eq!(text(&known), said("two"));
        t.forget_shared("overlay-1");
        assert_eq!(told.try_recv().unwrap(), said("one"));
        assert_eq!(t.shared_ids(), ["widget.ci"]);
        t.share("main", "a", Vec::new()).unwrap();
        assert_eq!(told.try_recv().unwrap(), said(""));
        assert!(t.shared_ids().is_empty());
        t.forget_shared("main");
        assert!(told.try_recv().is_err());
    }

    #[test]
    fn the_number_of_widgets_is_limited() {
        let t = Telemetry::new(Err("none".into()), Box::new(|_, _| Ok(())));
        let share = |n: usize| {
            let one = vec![SensorSample::scalar(format!("widget.n{n}"), 0, 1.0)];
            t.share("main", &n.to_string(), one)
        };
        assert!((0..MAX_OWNERS).all(|n| share(n).is_ok()));
        assert!(share(MAX_OWNERS).is_err());
        assert!(share(0).is_ok());
    }
}
