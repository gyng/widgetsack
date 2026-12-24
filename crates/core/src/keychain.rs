//! macOS credential protection for secure_config.rs. A random AES-256 key lives in the user's login
//! Keychain and the config documents are sealed with it, so they stay ordinary files (atomic replace,
//! per-`--multi` isolation) and the Keychain holds, and can prompt for, ONE item.
//!
//! The key is created only when the Keychain says there is none. Any other failure (locked, access
//! denied) is an error: replacing a key we merely couldn't read would orphan every saved credential.

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use security_framework::base::Error;
use security_framework::os::macos::keychain::SecKeychain;

const KEY_LEN: usize = 32;
const NONCE_LEN: usize = 12;
const SERVICE: &str = "io.github.gyng.widgetsack";
const ACCOUNT: &str = "config-encryption-key";
const ITEM_NOT_FOUND: i32 = -25300; // errSecItemNotFound
const DUPLICATE_ITEM: i32 = -25299; // errSecDuplicateItem

type Key = [u8; KEY_LEN];

/// Encrypt, creating the key on first use.
pub fn protect(clear: &[u8]) -> Result<Vec<u8>, String> {
    seal(&key(true)?, clear)
}

/// Decrypt with the existing key; never creates one.
pub fn unprotect(sealed: &[u8]) -> Result<Vec<u8>, String> {
    open(&key(false)?, sealed)
}

/// PURE SEAM: `nonce || ciphertext+tag`, with a fresh random nonce per call.
fn seal(key: &Key, clear: &[u8]) -> Result<Vec<u8>, String> {
    let mut nonce = [0u8; NONCE_LEN];
    getrandom::fill(&mut nonce).map_err(|e| format!("no randomness: {e}"))?;
    let sealed = Aes256Gcm::new(key.into())
        .encrypt(&Nonce::from(nonce), clear)
        .map_err(|_| "config encryption failed".to_string())?;
    Ok([nonce.as_slice(), &sealed].concat())
}

fn open(key: &Key, sealed: &[u8]) -> Result<Vec<u8>, String> {
    let (nonce, body) = sealed
        .split_first_chunk::<NONCE_LEN>()
        .ok_or("protected config is truncated")?;
    Aes256Gcm::new(key.into())
        .decrypt(&Nonce::from(*nonce), body)
        .map_err(|_| "protected config is damaged or was sealed with another key".into())
}

/// The key, cached for the process so the Keychain is asked (and prompts) at most once.
#[cfg(not(test))]
fn key(create: bool) -> Result<Key, String> {
    static CACHE: std::sync::Mutex<Option<Key>> = std::sync::Mutex::new(None);
    let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(key) = *cache {
        return Ok(key);
    }
    let key = load_or_create(SERVICE, create)?;
    *cache = Some(key);
    Ok(key)
}

/// Unit tests must not touch the developer's Keychain (or block on its prompt in CI).
#[cfg(test)]
fn key(_create: bool) -> Result<Key, String> {
    Ok([7; KEY_LEN])
}

fn load_or_create(service: &str, create: bool) -> Result<Key, String> {
    let keychain = SecKeychain::default().map_err(describe)?;
    match load(&keychain, service) {
        Err(LoadError::Missing) if create => {}
        Err(LoadError::Missing) => {
            return Err(
                "the Keychain key for saved credentials is missing; enter them again".into(),
            );
        }
        Err(LoadError::Other(err)) => return Err(err),
        Ok(key) => return Ok(key),
    }
    let mut key: Key = [0; KEY_LEN];
    getrandom::fill(&mut key).map_err(|e| format!("no randomness: {e}"))?;
    match keychain.add_generic_password(service, ACCOUNT, &key) {
        Ok(()) => Ok(key),
        // Another instance created it first: use theirs.
        Err(err) if err.code() == DUPLICATE_ITEM => {
            load(&keychain, service).map_err(|_| describe(err))
        }
        Err(err) => Err(describe(err)),
    }
}

enum LoadError {
    Missing,
    Other(String),
}

fn load(keychain: &SecKeychain, service: &str) -> Result<Key, LoadError> {
    match keychain.find_generic_password(service, ACCOUNT) {
        Ok((secret, _)) => Key::try_from(secret.as_ref())
            .map_err(|_| LoadError::Other("the Keychain key has an unexpected size".into())),
        Err(err) if err.code() == ITEM_NOT_FOUND => Err(LoadError::Missing),
        Err(err) => Err(LoadError::Other(describe(err))),
    }
}

fn describe(err: Error) -> String {
    format!("Keychain access failed: {err}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sealed_data_opens_only_intact_and_with_its_own_key() {
        let key = [1; KEY_LEN];
        let sealed = seal(&key, b"secret").unwrap();
        assert!(!sealed.windows(6).any(|w| w == b"secret"));
        assert_eq!(open(&key, &sealed).unwrap(), b"secret");
        // A repeated nonce would break the encryption.
        assert_ne!(sealed, seal(&key, b"secret").unwrap());

        assert!(open(&[2; KEY_LEN], &sealed).is_err());
        let mut tampered = sealed.clone();
        *tampered.last_mut().unwrap() ^= 1;
        assert!(open(&key, &tampered).is_err());
        assert!(open(&key, &sealed[..NONCE_LEN - 1]).is_err());
    }

    #[test]
    #[ignore = "Writes and removes an item in the real login Keychain"]
    fn keychain_key_is_created_once_and_never_on_read() {
        let service = format!("{SERVICE}.test-{}", std::process::id());
        assert!(load_or_create(&service, false).is_err());
        let created = load_or_create(&service, true).unwrap();
        let again = load_or_create(&service, true).unwrap();
        let read = load_or_create(&service, false).unwrap();
        let keychain = SecKeychain::default().unwrap();
        keychain
            .find_generic_password(&service, ACCOUNT)
            .unwrap()
            .1
            .delete();
        assert_eq!(created, again);
        assert_eq!(created, read);
        assert!(load_or_create(&service, false).is_err());
    }
}
