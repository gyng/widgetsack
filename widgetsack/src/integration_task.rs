//! App-owned integration worker: ensure and restart share one transition lock.
use std::future::Future;
use std::time::Duration;
use tauri::async_runtime::JoinHandle;
use tokio::sync::Mutex;

/// How long a polling integration waits before its next request: `interval` after a success, then
/// 2× … 16× that on a run of `fails` failures, capped at `max`.
pub(crate) fn poll_wait(interval: Duration, fails: u32, max: Duration) -> Duration {
    if fails == 0 {
        return interval;
    }
    interval.saturating_mul(1u32 << fails.min(4)).min(max)
}

#[derive(Default)]
pub struct IntegrationTask {
    handle: Mutex<Option<JoinHandle<()>>>,
}

impl IntegrationTask {
    pub async fn start<F: Future<Output = ()> + Send + 'static>(
        &self,
        restart: bool,
        make: impl FnOnce() -> Result<Option<F>, String>,
    ) -> Result<(), String> {
        let mut handle = self.handle.lock().await;
        if !restart
            && handle
                .as_ref()
                .is_some_and(|task| !task.inner().is_finished())
        {
            return Ok(());
        }
        // Validate/load the replacement before interrupting the current worker.
        let future = make()?;
        if let Some(old) = handle.take() {
            old.abort();
            let _ = old.await;
        }
        *handle = future.map(tauri::async_runtime::spawn);
        Ok(())
    }

    pub async fn stop(&self) -> bool {
        let mut handle = self.handle.lock().await;
        if let Some(old) = handle.take() {
            old.abort();
            let _ = old.await;
            true
        } else {
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    };
    #[test]
    fn poll_wait_backs_off_to_a_cap_and_recovers() {
        let secs = Duration::from_secs;
        let wait = |fails| poll_wait(secs(300), fails, secs(4000));
        assert_eq!(wait(0), secs(300));
        assert_eq!(wait(1), secs(600));
        assert_eq!(wait(3), secs(2400));
        assert_eq!(wait(4), secs(4000));
        // Growth stops at 16x even below the cap.
        assert_eq!(poll_wait(secs(15), 9, secs(4000)), secs(240));
        // The cap only limits backoff: a success keeps the configured interval.
        assert_eq!(poll_wait(secs(3600), 0, secs(1800)), secs(3600));
    }

    #[tokio::test]
    async fn ensure_replaces_a_finished_worker() {
        let task = IntegrationTask::default();
        task.start(false, || Ok(Some(async {}))).await.unwrap();
        tokio::time::timeout(std::time::Duration::from_secs(2), async {
            loop {
                if task
                    .handle
                    .lock()
                    .await
                    .as_ref()
                    .unwrap()
                    .inner()
                    .is_finished()
                {
                    break;
                }
                tokio::task::yield_now().await;
            }
        })
        .await
        .expect("initial worker should finish");
        let starts = AtomicUsize::new(0);
        task.start(false, || {
            starts.fetch_add(1, Ordering::SeqCst);
            Ok(Some(std::future::pending()))
        })
        .await
        .unwrap();
        assert_eq!(
            starts.load(Ordering::SeqCst),
            1,
            "a finished handle must not suppress a new connection"
        );
        assert!(task.stop().await);
    }
    #[tokio::test]
    async fn ensure_shares_the_worker_and_failed_replacement_preserves_it() {
        let task = IntegrationTask::default();
        let starts = Arc::new(AtomicUsize::new(0));
        for _ in 0..2 {
            let starts = starts.clone();
            task.start(false, move || {
                starts.fetch_add(1, Ordering::SeqCst);
                Ok(Some(std::future::pending()))
            })
            .await
            .unwrap();
        }
        assert_eq!(starts.load(Ordering::SeqCst), 1);
        assert!(
            task.start(true, || Err::<Option<std::future::Pending<()>>, _>(
                "bad config".into()
            ))
            .await
            .is_err()
        );
        assert!(task.stop().await);
        assert!(!task.stop().await);
    }
    #[tokio::test]
    async fn restart_disposes_the_old_worker_before_running_the_replacement() {
        struct Running(Arc<AtomicUsize>);
        impl Drop for Running {
            fn drop(&mut self) {
                self.0.fetch_sub(1, Ordering::SeqCst);
            }
        }
        let task = IntegrationTask::default();
        let live = Arc::new(AtomicUsize::new(0));
        for restart in [false, true] {
            let live = live.clone();
            let (ready, started) = tokio::sync::oneshot::channel();
            task.start(restart, move || {
                Ok(Some(async move {
                    assert_eq!(live.fetch_add(1, Ordering::SeqCst), 0);
                    let _running = Running(live);
                    let _ = ready.send(());
                    std::future::pending::<()>().await;
                }))
            })
            .await
            .unwrap();
            started.await.unwrap();
        }
        task.stop().await;
        assert_eq!(live.load(Ordering::SeqCst), 0);
    }
}
