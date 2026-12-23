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

    /// A scheme missing from the CSP fails silently in the webview (blank cover / empty frame).
    #[test]
    fn csp_allows_both_forms_of_every_scheme() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let csp = config["app"]["security"]["csp"].as_str().unwrap();
        let directive = |name: &str| {
            csp.split(';')
                .map(str::trim)
                .find(|d| d.starts_with(name))
                .unwrap()
                .split(' ')
                .collect::<Vec<_>>()
        };
        for (name, scheme) in [
            ("img-src", "art"),
            ("img-src", crate::desktop_picture::SCHEME),
            ("frame-src", "customhtml"),
        ] {
            let sources = directive(name);
            assert!(sources.contains(&format!("http://{scheme}.localhost").as_str()));
            assert!(sources.contains(&format!("{scheme}:").as_str()));
        }
    }
}
