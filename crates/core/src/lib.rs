//! What every backend crate shares and none of it knows Tauri: the bridge's event names, logging,
//! atomic file writes, sealed credential configs, bounded HTTP reads and restartable worker tasks.

pub mod bridge;
pub mod clock;
pub mod file_io;
pub mod http_response;
pub mod integration_task;
#[cfg(target_os = "macos")]
mod keychain;
pub mod local_url;
pub mod log;
pub mod secure_config;
