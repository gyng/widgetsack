//! URLs for the app's own URI schemes (`art`, `desktoppicture`, `customhtml`). WebView2 only serves a registered
//! scheme at `http://<scheme>.localhost/…`; WebKit (macOS, Linux) serves it as `<scheme>://localhost/…`.
//! The CSP in tauri.conf.json must allow both forms, and so must the frontend's local-URL checks
//! (`core/cssThreats.ts`, `plugins/customhtml-commands.ts`).

/// The webview URL of `path` on the app-registered `scheme`, for the platform we are built for.
pub fn local_url(scheme: &str, path: &str) -> String {
    url_for(cfg!(windows), scheme, path)
}

/// PURE SEAM: both forms, testable on any OS.
fn url_for(webview2: bool, scheme: &str, path: &str) -> String {
    if webview2 {
        format!("http://{scheme}.localhost/{path}")
    } else {
        format!("{scheme}://localhost/{path}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uses_the_form_each_webview_serves() {
        assert_eq!(url_for(true, "art", "12"), "http://art.localhost/12");
        assert_eq!(url_for(false, "art", "12"), "art://localhost/12");
    }
}
