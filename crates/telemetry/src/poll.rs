//! Values the app can only ask for: read on a rhythm, and only while something shows one.

use std::future::Future;
use std::time::Duration;

use crate::Telemetry;
use crate::samples::SensorSample;

/// Reads the sensors that start with `prefix` for as long as the app runs.
pub async fn run<F, R>(t: Telemetry, prefix: &'static str, every: Duration, read: F)
where
    F: Fn() -> R,
    R: Future<Output = Vec<SensorSample>>,
{
    loop {
        t.demand
            .until(|demand| demand.wanted(|id| id.starts_with(prefix)).then_some(()))
            .await;
        let batch = read().await;
        if !batch.is_empty() {
            t.polled.remember(&batch);
            t.emit(&batch);
        }
        tokio::time::sleep(every).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test(start_paused = true)]
    async fn it_reads_only_while_shown() {
        let (tell, mut told) = tokio::sync::mpsc::unbounded_channel();
        let emit = Box::new(move |batch: &[SensorSample], _: crate::Audience| {
            let _ = tell.send(batch[0].sensor.clone());
            Ok(())
        });
        let t = Telemetry::new(Err("none".into()), emit);
        let read = || async { vec![SensorSample::scalar("audio.volume", 0, 40.0)] };
        let worker = tokio::spawn(run(t.clone(), "audio.", Duration::from_secs(3), read));
        tokio::time::sleep(Duration::from_secs(10)).await;
        assert!(told.try_recv().is_err());
        t.set_demand("main", ["audio.volume".to_string()].into(), || true);
        assert_eq!(told.recv().await.as_deref(), Some("audio.volume"));
        t.demand.remove("main");
        tokio::time::sleep(Duration::from_secs(10)).await;
        assert!(told.try_recv().is_err());
        worker.abort();
    }
}
