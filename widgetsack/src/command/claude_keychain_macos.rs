//! Claude Code's login on a Mac: it lives in the login Keychain, not in a file. Read only when the user
//! turned that on in Settings, and never written: renewing the login here would sign Claude Code out.
//!
//! macOS asks the user before it hands over another app's item. That question may come up only while they
//! turn the setting on. Every later read is silent, and fails instead of asking.

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use security_framework::os::macos::keychain::SecKeychain;
use serde_json::Value;
use widgetsack_core::clock::now_ms;

const SERVICE: &str = "Claude Code-credentials";
const ITEM_NOT_FOUND: i32 = -25300; // errSecItemNotFound
const REFUSED: [i32; 3] = [-128, -25293, -25308]; // cancelled, denied, would have to ask

const OFF: &str = "Claude Code keeps its login in the macOS Keychain. To use it, turn on Settings, General, Claude usage.";
const NONE: &str = "No Claude Code login in the Keychain. Sign in to Claude Code.";
const ASK_AGAIN: &str = "macOS didn't allow it. Turn Claude usage in Settings, General off and on, and choose Always Allow.";
const EXPIRED: &str = "Claude Code's login has expired. Open Claude Code to renew it.";
const UNKNOWN: &str = "Claude Code's login is saved in a form widgetsack can't read.";

static ALLOWED: AtomicBool = AtomicBool::new(false);
/// The last token and when it expires, so the Keychain is read about once per login.
static LOGIN: Mutex<Option<(String, u64)>> = Mutex::new(None);

pub fn allow(on: bool) {
    ALLOWED.store(on, Ordering::Release);
    if !on {
        *LOGIN.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }
}

/// The setting is being turned on: macOS may ask the user now. Waits for their answer.
pub async fn ask() -> Result<(), String> {
    on_pool(|| read(true).and_then(|raw| login(&raw)).map(drop)).await
}

/// `again` when the last token was turned down.
pub(super) async fn access_token(again: bool) -> Result<String, String> {
    if !ALLOWED.load(Ordering::Acquire) {
        return Err(OFF.into());
    }
    let known = LOGIN.lock().unwrap_or_else(|e| e.into_inner()).clone();
    if let Some((token, until)) = known
        && !again
        && until > now_ms()
    {
        return Ok(token);
    }
    let (token, until) = on_pool(|| login(&read(false)?)).await?;
    if until <= now_ms() {
        return Err(EXPIRED.into());
    }
    // Turned off meanwhile: keep nothing.
    if ALLOWED.load(Ordering::Acquire) {
        *LOGIN.lock().unwrap_or_else(|e| e.into_inner()) = Some((token.clone(), until));
    }
    Ok(token)
}

async fn on_pool<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tokio::task::spawn_blocking(work)
        .await
        .map_err(|_| "Reading the Keychain stopped".to_string())?
}

fn read(may_ask: bool) -> Result<Vec<u8>, String> {
    let account = std::env::var("USER").map_err(|_| "User name unavailable")?;
    let _silent = if may_ask {
        None
    } else {
        Some(SecKeychain::disable_user_interaction().map_err(|e| describe(e.code()))?)
    };
    SecKeychain::default()
        .and_then(|keychain| keychain.find_generic_password(SERVICE, &account))
        .map(|(secret, _)| secret.as_ref().to_vec())
        .map_err(|e| describe(e.code()))
}

fn describe(code: i32) -> String {
    match code {
        ITEM_NOT_FOUND => NONE.into(),
        code if REFUSED.contains(&code) => ASK_AGAIN.into(),
        code => format!("Keychain access failed ({code})"),
    }
}

/// PURE SEAM: the access token in the saved login, and when it expires.
fn login(raw: &[u8]) -> Result<(String, u64), String> {
    let saved: Value = serde_json::from_slice(raw).map_err(|_| UNKNOWN)?;
    let oauth = &saved["claudeAiOauth"];
    match (oauth["accessToken"].as_str(), oauth["expiresAt"].as_u64()) {
        (Some(token), Some(until)) if !token.is_empty() => Ok((token.to_string(), until)),
        _ => Err(UNKNOWN.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_complete_login_is_used_and_errors_never_quote_it() {
        let saved = br#"{"claudeAiOauth":{"accessToken":"fake","expiresAt":5,"refreshToken":"r"}}"#;
        assert_eq!(login(saved).unwrap(), ("fake".to_string(), 5));
        for bad in [
            &b"not json fake"[..],
            br#"{"claudeAiOauth":{"accessToken":"fake"}}"#,
            br#"{"other":"fake"}"#,
        ] {
            assert_eq!(login(bad).unwrap_err(), UNKNOWN);
        }
    }

    #[test]
    fn a_refusal_says_how_to_be_asked_again() {
        assert_eq!(describe(-128), ASK_AGAIN);
        assert_eq!(describe(ITEM_NOT_FOUND), NONE);
        assert!(describe(-50).contains("-50"));
    }

    #[tokio::test]
    async fn the_keychain_is_left_alone_while_the_setting_is_off() {
        assert_eq!(access_token(false).await.unwrap_err(), OFF);
    }
}
