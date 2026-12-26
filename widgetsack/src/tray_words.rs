//! The tray's own words in the user's language. The code has them in English; the client, which has the
//! translations (`client/src/lib/trayWords.ts`), sends the others whenever a window opens.
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::menu::MenuItemKind;
use tauri::{AppHandle, Manager, Wry};

/// The menu items that always say the same, with their English.
pub struct Items(pub Vec<(MenuItemKind<Wry>, &'static str)>);

static WORDS: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

/// `english` in the user's language.
pub fn say(english: &str) -> String {
    let words = WORDS.lock().unwrap_or_else(|e| e.into_inner());
    let known = words.as_ref().and_then(|words| words.get(english));
    known.map_or(english, String::as_str).to_string()
}

#[tauri::command]
pub fn set_tray_words(app: AppHandle, words: HashMap<String, String>) {
    *WORDS.lock().unwrap_or_else(|e| e.into_inner()) = Some(words);
    if let Some(items) = app.try_state::<Items>() {
        for (item, english) in &items.0 {
            let _ = match item {
                MenuItemKind::Check(item) => item.set_text(say(english)),
                MenuItemKind::MenuItem(item) => item.set_text(say(english)),
                MenuItemKind::Submenu(item) => item.set_text(say(english)),
                MenuItemKind::Predefined(item) => item.set_text(say(english)),
                _ => Ok(()),
            };
        }
    }
    crate::update::say_again(&app);
    crate::show_awake_in_tray(&app, crate::awake::is_on(&app));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn says_english_until_it_knows_better() {
        assert_eq!(say("A word of this test"), "A word of this test");
        let words = HashMap::from([("A word of this test".to_string(), "Ein Wort".to_string())]);
        *WORDS.lock().unwrap() = Some(words);
        assert_eq!(say("A word of this test"), "Ein Wort");
        assert_eq!(say("Another one"), "Another one");
        *WORDS.lock().unwrap() = None;
    }
}
