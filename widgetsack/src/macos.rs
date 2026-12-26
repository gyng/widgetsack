//! macOS window and display integration (AppKit / CoreGraphics). All `unsafe` for it lives here.
//!
//! LAYERS. AppKit orders windows by a numeric level, so unlike Windows (desktop_layer.rs) nothing has
//! to be watched or re-raised: a level between the desktop icons and normal windows IS the "On
//! desktop" layer, and the `Stationary` behaviour keeps it in place during Show Desktop and Mission
//! Control. 'top' and 'bottom' use tao's own levels, set by the frontend.
//!
//! DOCK. The app is an accessory (no Dock icon, no menu bar) while only overlays exist, and a regular
//! app while the studio is open.

use std::collections::HashMap;

use block2::Block;
use objc2::msg_send;
use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, Bool, Imp, NSObjectProtocol, Sel};
use objc2_app_kit::{
    NSAlert, NSAlertFirstButtonReturn, NSAppearance, NSAppearanceCustomization,
    NSAppearanceNameAqua, NSAppearanceNameDarkAqua, NSApplicationActivationOptions,
    NSApplicationActivationPolicy, NSAutoresizingMaskOptions, NSBitmapImageFileType,
    NSBitmapImageRep, NSFont, NSFontWeightBold, NSFontWeightMedium, NSFontWeightRegular,
    NSGlassEffectView, NSGlassEffectViewStyle, NSImage, NSImageRep, NSRunningApplication, NSScreen,
    NSStatusItem, NSView, NSWindow, NSWindowCollectionBehavior, NSWindowOrderingMode, NSWorkspace,
};
use objc2_core_foundation::{CFRetained, CFUUID, CGPoint, CGRect, CGSize};
use objc2_core_graphics::{
    CGDisplayBounds, CGDisplayModelNumber, CGEvent, CGWindowLevelForKey, CGWindowLevelKey,
};
use objc2_foundation::{
    MainThreadMarker, NSDataBase64EncodingOptions, NSDictionary, NSError, NSNumber, NSString,
    ns_string,
};
use objc2_web_kit::{WKSnapshotConfiguration, WKWebView};
use tauri::{ActivationPolicy, AppHandle, Manager, Webview, WebviewWindow};

use crate::command::windows::GlassPane;
use crate::display::DisplayName;
use widgetsack_core::log;

const STUDIO: &str = "studio";

/// The layers that need a level tao doesn't offer.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Layer {
    /// Above the desktop icons, below every application window.
    Desktop,
    /// Above the wallpaper, below the desktop icons (Finder's icon window takes the clicks).
    Wallpaper,
}

impl Layer {
    fn level(self) -> i32 {
        1 + CGWindowLevelForKey(match self {
            Layer::Desktop => CGWindowLevelKey::DesktopIconWindowLevelKey,
            Layer::Wallpaper => CGWindowLevelKey::DesktopWindowLevelKey,
        })
    }
}

/// Run `f` on the native window from the main thread, AFTER the window changes already queued there.
/// The frontend awaits its `setAlwaysOnBottom` call, but that only means "queued"; a command running
/// on the main thread would otherwise overtake it and have its level overwritten.
fn with_window(window: &WebviewWindow, f: impl FnOnce(&NSWindow) + Send + 'static) {
    let window = window.clone();
    tauri::async_runtime::spawn(async move {
        let app = window.app_handle().clone();
        let result = app.run_on_main_thread(move || match window.ns_window() {
            // SAFETY: on the main thread, and Tauri keeps the NSWindow alive while `window` is.
            Ok(ptr) if !ptr.is_null() => f(unsafe { &*ptr.cast::<NSWindow>() }),
            _ => {} // closed in the meantime
        });
        if let Err(err) = result {
            log::warn("overlay", "native window update not dispatched")
                .field("error", err)
                .emit();
        }
    });
}

/// Move an overlay to `layer`.
pub fn place(window: &WebviewWindow, layer: Layer) {
    with_window(window, move |ns| ns.setLevel(layer.level() as isize));
}

/// Whether clicking the window may bring the app forward (and take focus from the user's app). AppKit
/// has no public switch for this on an NSWindow, only on NSPanel, which tao's windows are not. If the
/// private one ever disappears, clicks still work and merely activate the app.
pub fn set_activates(window: &WebviewWindow, activates: bool) {
    with_window(window, move |ns| {
        if ns.respondsToSelector(objc2::sel!(_setPreventsActivation:)) {
            // SAFETY: the selector exists (checked) and takes one BOOL.
            unsafe { msg_send![ns, _setPreventsActivation: !activates] }
        }
    });
}

/// The font beside the menu bar icon. Its digits share one width, so a changing number does not move its
/// neighbours. `size` 0 is the menu bar's own.
pub fn menu_bar_font(item: &NSStatusItem, mono: bool, size: f64, weight: &str) {
    let Some(button) = MainThreadMarker::new().and_then(|mtm| item.button(mtm)) else {
        return;
    };
    let size = if size > 0.0 {
        size
    } else {
        NSFont::menuBarFontOfSize(0.0).pointSize()
    };
    // SAFETY: constants of AppKit's, never written.
    let weight = unsafe {
        match weight {
            "medium" => NSFontWeightMedium,
            "bold" => NSFontWeightBold,
            _ => NSFontWeightRegular,
        }
    };
    let font = if mono {
        NSFont::monospacedSystemFontOfSize_weight(size, weight)
    } else {
        NSFont::monospacedDigitSystemFontOfSize_weight(size, weight)
    };
    button.setFont(Some(&font));
}

thread_local! {
    /// The app the keyboard was taken from by `take_keyboard`. Only the main thread asks.
    static KEYBOARD_FROM: std::cell::RefCell<Option<Retained<NSRunningApplication>>> =
        const { std::cell::RefCell::new(None) };
}

/// The app in front, or None when that is this one.
fn other_app_in_front() -> Option<Retained<NSRunningApplication>> {
    NSWorkspace::sharedWorkspace()
        .frontmostApplication()
        .filter(|front| !front.isEqual(Some(&NSRunningApplication::currentApplication())))
}

/// An overlay is about to take the keyboard: remember whose it was.
pub fn take_keyboard() {
    if let Some(app) = other_app_in_front() {
        KEYBOARD_FROM.set(Some(app));
    }
}

/// The overlay is done typing: hand the keyboard back, unless the user has moved on by themselves.
pub fn return_keyboard() {
    if let Some(app) = KEYBOARD_FROM.take()
        && other_app_in_front().is_none()
    {
        app.activateWithOptions(NSApplicationActivationOptions::empty());
    }
}

thread_local! {
    /// The glass behind each window's page, by window label. Only the main thread touches it.
    static GLASS: std::cell::RefCell<HashMap<String, Vec<Retained<NSGlassEffectView>>>> =
        std::cell::RefCell::default();
}

/// Show exactly these panes of macOS's own glass under the page, reusing those already there. False
/// before macOS 26, which has none.
pub fn set_glass(window: &WebviewWindow, panes: Vec<GlassPane>) -> bool {
    if AnyClass::get(c"NSGlassEffectView").is_none() {
        return false;
    }
    let label = window.label().to_string();
    let _ = window.with_webview(move |view| {
        // SAFETY: on the main thread, with the WKWebView Tauri keeps alive for this call.
        let page: &WKWebView = unsafe { &*view.inner().cast() };
        let (Some(mtm), Some(parent)) = (MainThreadMarker::new(), unsafe { page.superview() })
        else {
            return;
        };
        GLASS.with_borrow_mut(|windows| {
            let shown = windows.entry(label).or_default();
            for extra in shown.drain(panes.len().min(shown.len())..) {
                extra.removeFromSuperview();
            }
            for (i, pane) in panes.iter().enumerate() {
                if i == shown.len() {
                    let glass = NSGlassEffectView::new(mtm);
                    glass.setContentView(Some(&NSView::new(mtm)));
                    // A pane keeps its distance to the top when the window is fitted to its monitor,
                    // as the page does. That is the far edge where y grows upwards.
                    glass.setAutoresizingMask(if parent.isFlipped() {
                        NSAutoresizingMaskOptions::ViewMaxYMargin
                    } else {
                        NSAutoresizingMaskOptions::ViewMinYMargin
                    });
                    parent.addSubview_positioned_relativeTo(
                        &glass,
                        NSWindowOrderingMode::Below,
                        Some(page),
                    );
                    shown.push(glass);
                }
                let glass = &shown[i];
                let rect = CGRect::new(CGPoint::new(pane.x, pane.y), CGSize::new(pane.w, pane.h));
                glass.setFrame(page.convertRect_toView(rect, Some(&parent)));
                glass.setCornerRadius(pane.radius);
                glass.setStyle(if pane.clear {
                    NSGlassEffectViewStyle::Clear
                } else {
                    NSGlassEffectViewStyle::Regular
                });
                // SAFETY: AppKit's own constant names.
                let look = unsafe {
                    if pane.dark {
                        NSAppearanceNameDarkAqua
                    } else {
                        NSAppearanceNameAqua
                    }
                };
                glass.setAppearance(NSAppearance::appearanceNamed(look).as_deref());
            }
        });
    });
    true
}

/// Every new webview: give overlays their Spaces behaviour, or bring up the Dock icon for the studio.
pub fn webview_ready(webview: &Webview) {
    note_iframe_navigations(webview);
    answer_dialogs(webview);
    let app = webview.app_handle();
    let window = app.get_webview_window(webview.label());
    if webview.label() == STUDIO {
        set_policy(app, ActivationPolicy::Regular);
        if let Some(window) = window {
            // Best effort: macOS may refuse while another app is in use.
            let _ = window.set_focus();
        }
        return;
    }
    let Some(window) = window else { return };
    if webview.label() == crate::menubar::PANEL {
        with_window(&window, |ns| {
            ns.setCollectionBehavior(
                NSWindowCollectionBehavior::CanJoinAllSpaces
                    | NSWindowCollectionBehavior::Transient
                    | NSWindowCollectionBehavior::IgnoresCycle
                    | NSWindowCollectionBehavior::FullScreenAuxiliary,
            );
            ns.setLevel(CGWindowLevelForKey(CGWindowLevelKey::PopUpMenuWindowLevelKey) as isize);
        });
        return;
    }
    with_window(&window, |ns| {
        ns.setCollectionBehavior(
            NSWindowCollectionBehavior::CanJoinAllSpaces
                | NSWindowCollectionBehavior::Stationary
                | NSWindowCollectionBehavior::IgnoresCycle
                | NSWindowCollectionBehavior::FullScreenNone,
        );
    });
    set_activates(&window, false);
}

thread_local! {
    static IFRAME: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
static DECIDE_NAVIGATION: std::sync::OnceLock<Imp> = std::sync::OnceLock::new();
type DecideNavigation = unsafe extern "C-unwind" fn(
    *mut AnyObject,
    Sel,
    *mut AnyObject,
    *mut AnyObject,
    *mut AnyObject,
);

/// Whether the navigation being decided right now is an iframe's (navguard.rs).
pub fn deciding_for_iframe() -> bool {
    IFRAME.get()
}

/// wry passes on every navigation without saying which frame it is for. Wrap its delegate method (once:
/// all webviews share the class) to note that while the original runs.
fn note_iframe_navigations(webview: &Webview) {
    unsafe extern "C-unwind" fn decide(
        this: *mut AnyObject,
        cmd: Sel,
        view: *mut AnyObject,
        action: *mut AnyObject,
        handler: *mut AnyObject,
    ) {
        // SAFETY: WebKit passes a valid WKNavigationAction; its targetFrame is null for a new window,
        // which counts as top level.
        let iframe = unsafe {
            let target: *mut AnyObject = msg_send![action, targetFrame];
            !target.is_null() && {
                let main: bool = msg_send![target, isMainFrame];
                !main
            }
        };
        if let Some(original) = DECIDE_NAVIGATION.get() {
            let before = IFRAME.replace(iframe);
            // SAFETY: the implementation this one replaced, so the same signature and arguments.
            unsafe {
                let original: DecideNavigation = std::mem::transmute(*original);
                original(this, cmd, view, action, handler);
            }
            IFRAME.set(before);
        }
    }
    let _ = webview.with_webview(|view| {
        // SAFETY: on the main thread, with the WKWebView alive for this call. The replacement has the
        // method's signature, and the original is stored before it can be called.
        unsafe {
            let view: *mut AnyObject = view.inner().cast();
            let delegate: *mut AnyObject = msg_send![view, navigationDelegate];
            let Some(delegate) = delegate.as_ref() else {
                return;
            };
            let method = delegate.class().instance_method(
                objc2::sel!(webView:decidePolicyForNavigationAction:decisionHandler:),
            );
            if let Some(method) = method
                && DECIDE_NAVIGATION.set(method.implementation()).is_ok()
            {
                method.set_implementation(std::mem::transmute::<DecideNavigation, Imp>(decide));
            }
        }
    });
}

/// `alert` and `confirm`. WebKit leaves them to the app and wry doesn't take them, so without this an alert is
/// never seen and every confirm is answered "no". Adds the two delegate methods (once: all webviews share the
/// class).
fn answer_dialogs(webview: &Webview) {
    type Alert = unsafe extern "C-unwind" fn(
        *mut AnyObject,
        Sel,
        *mut AnyObject,
        *mut NSString,
        *mut AnyObject,
        *mut Block<dyn Fn()>,
    );
    type Confirm = unsafe extern "C-unwind" fn(
        *mut AnyObject,
        Sel,
        *mut AnyObject,
        *mut NSString,
        *mut AnyObject,
        *mut Block<dyn Fn(Bool)>,
    );
    /// SAFETY: `message` and `frame` are WebKit's own arguments, valid for the call.
    unsafe fn ask(message: *mut NSString, frame: *mut AnyObject, choice: bool) -> bool {
        // A page inside a widget gets no say over the desktop.
        let ours: bool = unsafe { msg_send![frame, isMainFrame] };
        let (true, Some(mtm)) = (ours, MainThreadMarker::new()) else {
            return false;
        };
        let message = unsafe { message.as_ref() }.map(ToString::to_string);
        let message = message.unwrap_or_default();
        let (title, rest) = split_message(&message);
        let alert = NSAlert::new(mtm);
        alert.setMessageText(&NSString::from_str(title));
        alert.setInformativeText(&NSString::from_str(rest));
        alert.addButtonWithTitle(ns_string!("OK"));
        if choice {
            alert.addButtonWithTitle(ns_string!("Cancel"));
        }
        alert.runModal() == NSAlertFirstButtonReturn
    }
    unsafe extern "C-unwind" fn alert(
        _: *mut AnyObject,
        _: Sel,
        _: *mut AnyObject,
        message: *mut NSString,
        frame: *mut AnyObject,
        done: *mut Block<dyn Fn()>,
    ) {
        // SAFETY: as `ask`; WebKit's completion block is valid, and has to be called once.
        unsafe {
            ask(message, frame, false);
            (*done).call(());
        }
    }
    unsafe extern "C-unwind" fn confirm(
        _: *mut AnyObject,
        _: Sel,
        _: *mut AnyObject,
        message: *mut NSString,
        frame: *mut AnyObject,
        done: *mut Block<dyn Fn(Bool)>,
    ) {
        // SAFETY: as in `alert`.
        unsafe {
            let yes = ask(message, frame, true);
            (*done).call((Bool::new(yes),));
        }
    }
    let _ = webview.with_webview(|view| {
        // SAFETY: on the main thread, with the WKWebView alive for this call. Both functions have the
        // signature the encoding gives; adding a method the class already has does nothing.
        unsafe {
            let view: *mut AnyObject = view.inner().cast();
            let delegate: *mut AnyObject = msg_send![view, UIDelegate];
            let Some(object) = delegate.as_ref() else {
                return;
            };
            let class = std::ptr::from_ref(object.class()).cast_mut();
            let types = c"v@:@@@@?".as_ptr();
            objc2::ffi::class_addMethod(
                class,
                objc2::sel!(webView:runJavaScriptAlertPanelWithMessage:initiatedByFrame:completionHandler:),
                std::mem::transmute::<Alert, Imp>(alert),
                types,
            );
            objc2::ffi::class_addMethod(
                class,
                objc2::sel!(webView:runJavaScriptConfirmPanelWithMessage:initiatedByFrame:completionHandler:),
                std::mem::transmute::<Confirm, Imp>(confirm),
                types,
            );
            // WebKit looked at what the delegate can do when it was set.
            let _: () = msg_send![view, setUIDelegate: delegate];
        }
    });
}

/// The first sentence, which a Mac alert shows in bold, and the rest.
fn split_message(message: &str) -> (&str, &str) {
    let end = ["\n", ". ", "? "]
        .iter()
        .filter_map(|mark| message.find(mark).map(|at| at + mark.len()))
        .min()
        .unwrap_or(message.len());
    let (title, rest) = message.split_at(end);
    (title.trim(), rest.trim())
}

/// Keep a window drawing while other windows cover it. WebKit pauses covered pages, and an agent works
/// on Studio from a terminal that is usually on top of it. Private, so checked: without it, Studio has
/// to be visible to be measured.
pub fn render_when_covered(window: &WebviewWindow) {
    let _ = window.with_webview(|view| {
        // SAFETY: on the main thread, with the WKWebView Tauri keeps alive for this call.
        let view: &WKWebView = unsafe { &*view.inner().cast() };
        if view.respondsToSelector(objc2::sel!(_setWindowOcclusionDetectionEnabled:)) {
            // SAFETY: the selector exists (checked) and takes one BOOL.
            unsafe { msg_send![view, _setWindowOcclusionDetectionEnabled: false] }
        }
    });
}

/// A PNG (base64) of the page, or of `region` in it. The result goes to `done`.
pub fn snapshot(
    window: &WebviewWindow,
    region: Option<crate::mcp::Region>,
    done: tokio::sync::oneshot::Sender<Result<String, String>>,
) -> Result<(), String> {
    window
        .with_webview(move |view| {
            let Some(mtm) = MainThreadMarker::new() else {
                return;
            };
            let done = std::cell::Cell::new(Some(done));
            let finish = block2::RcBlock::new(move |image: *mut NSImage, error: *mut NSError| {
                // SAFETY: WebKit passes either a valid image or a valid error, for this call only.
                let result = match unsafe { (image.as_ref(), error.as_ref()) } {
                    (Some(image), _) => png(image).ok_or("Could not encode the screenshot".into()),
                    (None, Some(error)) => Err(error.localizedDescription().to_string()),
                    (None, None) => Err("The screenshot is empty".into()),
                };
                if let Some(done) = done.take() {
                    let _ = done.send(result);
                }
            });
            // SAFETY: on the main thread (checked), with the WKWebView alive for this call; the block
            // is copied by WebKit.
            unsafe {
                let view: &WKWebView = &*view.inner().cast();
                let options = WKSnapshotConfiguration::new(mtm);
                options.setAfterScreenUpdates(false);
                if let Some(r) = region {
                    options.setRect(CGRect::new(CGPoint::new(r.x, r.y), CGSize::new(r.w, r.h)));
                }
                view.takeSnapshotWithConfiguration_completionHandler(Some(&options), &finish);
            }
        })
        .map_err(|error| error.to_string())
}

fn png(image: &NSImage) -> Option<String> {
    encoded(&*NSBitmapImageRep::imageRepWithData(
        &*image.TIFFRepresentation()?,
    )?)
}

/// A bitmap as a PNG (base64).
fn encoded(bitmap: &NSBitmapImageRep) -> Option<String> {
    // SAFETY: the properties dictionary is empty, so there are no values of a wrong type in it.
    let data = unsafe {
        bitmap.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new())
    }?;
    let text = data.base64EncodedStringWithOptions(NSDataBase64EncodingOptions::empty());
    Some(text.to_string())
}

/// The icon of an app, a file or a folder, as a PNG data URL. `side` = the fewest pixels to look sharp.
pub fn file_icon(path: &std::path::Path, side: u32) -> Option<String> {
    let path = NSString::from_str(path.to_str()?);
    let image = NSWorkspace::sharedWorkspace().iconForFile(&path);
    // It holds the same picture in several sizes.
    let sizes = NSBitmapImageRep::imageRepsWithData(&*image.TIFFRepresentation()?);
    let wide = |rep: &Retained<NSImageRep>| rep.pixelsWide();
    let sizes: Vec<_> = sizes.iter().collect();
    let best = sizes
        .iter()
        .filter(|rep| wide(rep) >= side as isize)
        .min_by_key(|rep| wide(rep))
        .or_else(|| sizes.iter().max_by_key(|rep| wide(rep)))?;
    let bitmap = best.clone().downcast::<NSBitmapImageRep>().ok()?;
    Some(format!("data:image/png;base64,{}", encoded(&bitmap)?))
}

/// The menu bar menu. Tauri's default one quits and closes behind the app's back; here Quit lets every
/// window save first and Close goes through the studio's own unsaved-changes check.
/// Returns the items with their English texts, which tray_words.rs translates.
pub fn install_menu(
    app: &tauri::App,
) -> tauri::Result<Vec<(tauri::menu::MenuItemKind<tauri::Wry>, &'static str)>> {
    use tauri::menu::{
        IsMenuItem, MenuBuilder, MenuItemBuilder, PredefinedMenuItem as System, SubmenuBuilder,
    };
    let quit = MenuItemBuilder::with_id("app-quit", "Quit widgetsack")
        .accelerator("Cmd+Q")
        .build(app)?;
    let close = MenuItemBuilder::with_id("app-close", "Close Window")
        .accelerator("Cmd+W")
        .build(app)?;
    let about = System::about(app, Some("About widgetsack"), None)?;
    let hide = System::hide(app, Some("Hide widgetsack"))?;
    let hide_others = System::hide_others(app, Some("Hide Others"))?;
    let show_all = System::show_all(app, Some("Show All"))?;
    let undo = System::undo(app, Some("Undo"))?;
    let redo = System::redo(app, Some("Redo"))?;
    let cut = System::cut(app, Some("Cut"))?;
    let copy = System::copy(app, Some("Copy"))?;
    let paste = System::paste(app, Some("Paste"))?;
    let select_all = System::select_all(app, Some("Select All"))?;
    let minimize = System::minimize(app, Some("Minimize"))?;
    let zoom = System::maximize(app, Some("Zoom"))?;
    let main = SubmenuBuilder::new(app, "widgetsack")
        .item(&about)
        .separator()
        .items(&[&hide, &hide_others, &show_all])
        .separator()
        .item(&quit)
        .build()?;
    let file = SubmenuBuilder::new(app, "File").item(&close).build()?;
    // Copy, paste and friends reach text fields through this menu.
    let edit = SubmenuBuilder::new(app, "Edit")
        .items(&[&undo, &redo])
        .separator()
        .items(&[&cut, &copy, &paste, &select_all])
        .build()?;
    let window = SubmenuBuilder::new(app, "Window")
        .items(&[&minimize, &zoom])
        .build()?;
    let menu = MenuBuilder::new(app)
        .items(&[&main, &file, &edit, &window])
        .build()?;
    app.set_menu(menu)?;
    app.on_menu_event(|app, event| match event.id().as_ref() {
        "app-quit" => crate::command::windows::quit_after_flush(app),
        "app-close" => {
            if let Some(studio) = app.get_webview_window(STUDIO) {
                let _ = studio.close();
            }
        }
        _ => {}
    });
    Ok(vec![
        (about.kind(), "About widgetsack"),
        (hide.kind(), "Hide widgetsack"),
        (hide_others.kind(), "Hide Others"),
        (show_all.kind(), "Show All"),
        (quit.kind(), "Quit widgetsack"),
        (file.kind(), "File"),
        (close.kind(), "Close Window"),
        (edit.kind(), "Edit"),
        (undo.kind(), "Undo"),
        (redo.kind(), "Redo"),
        (cut.kind(), "Cut"),
        (copy.kind(), "Copy"),
        (paste.kind(), "Paste"),
        (select_all.kind(), "Select All"),
        (window.kind(), "Window"),
        (minimize.kind(), "Minimize"),
        (zoom.kind(), "Zoom"),
    ])
}

pub fn window_destroyed(app: &AppHandle, label: &str) {
    GLASS.with_borrow_mut(|windows| windows.remove(label));
    if label == STUDIO {
        set_policy(app, ActivationPolicy::Accessory);
    }
}

pub fn set_policy(app: &AppHandle, policy: ActivationPolicy) {
    if let Err(err) = app.set_activation_policy(policy) {
        log::warn("startup", "failed to change the Dock policy")
            .field("error", err)
            .emit();
    }
}

/// The cursor in global points, origin at the primary display's top-left. Safe on any thread.
pub fn cursor_position() -> Option<(f64, f64)> {
    let event = CGEvent::new(None)?;
    let point = CGEvent::location(Some(&event));
    Some((point.x, point.y))
}

#[link(name = "ColorSync", kind = "framework")]
unsafe extern "C" {
    fn CGDisplayCreateUUIDFromDisplayID(display: u32) -> Option<std::ptr::NonNull<CFUUID>>;
}

/// The active displays. tao names them "Monitor #<model>", the same for two of one model, so `gdi` adds
/// where the display is; the frontend does the same to tao's names (monitorKey.ts `placedName`). `stable` is the UUID macOS itself keys per-display settings on. It is also what
/// makes a secondary overlay possible at all: tao's name has characters a window label can't.
pub fn displays() -> Vec<DisplayName> {
    let Some(mtm) = MainThreadMarker::new() else {
        return Vec::new();
    };
    NSScreen::screens(mtm)
        .iter()
        .filter_map(|screen| {
            let number = screen
                .deviceDescription()
                .objectForKey(ns_string!("NSScreenNumber"))?
                .downcast::<NSNumber>()
                .ok()?;
            let id = number.unsignedIntValue();
            Some(DisplayName {
                gdi: {
                    let at = CGDisplayBounds(id).origin;
                    format!(
                        "Monitor #{}@{},{}",
                        CGDisplayModelNumber(id),
                        at.x.round() as i64,
                        at.y.round() as i64
                    )
                },
                friendly: screen.localizedName().to_string(),
                stable: display_uuid(id).unwrap_or_default(),
            })
        })
        .collect()
}

fn display_uuid(id: u32) -> Option<String> {
    // SAFETY: a "Create" function: it returns a +1 reference (or null) that we take ownership of.
    let uuid = unsafe { CGDisplayCreateUUIDFromDisplayID(id).map(|p| CFRetained::from_raw(p)) }?;
    CFUUID::new_string(None, Some(&uuid)).map(|s| s.to_string())
}

/// The apps that run and are in the Dock, by the name they show there, in lowercase.
pub fn open_apps() -> std::collections::BTreeSet<String> {
    NSWorkspace::sharedWorkspace()
        .runningApplications()
        .iter()
        .filter(|app| app.activationPolicy() == NSApplicationActivationPolicy::Regular)
        .filter_map(|app| app.localizedName())
        .map(|name| name.to_string().to_lowercase())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_dialog_leads_with_its_first_sentence() {
        assert_eq!(split_message("Discard all?"), ("Discard all?", ""));
        assert_eq!(
            split_message("Remove “a”? Its folder is deleted. For good."),
            ("Remove “a”?", "Its folder is deleted. For good.")
        );
        assert_eq!(split_message("One\ntwo"), ("One", "two"));
    }

    #[test]
    fn layers_sit_between_wallpaper_icons_and_windows() {
        let icons = CGWindowLevelForKey(CGWindowLevelKey::DesktopIconWindowLevelKey);
        let normal = CGWindowLevelForKey(CGWindowLevelKey::NormalWindowLevelKey);
        assert!(Layer::Wallpaper.level() < icons);
        assert!(icons < Layer::Desktop.level());
        // tao's 'bottom' layer is normal - 1; 'desktop' must stay under it too.
        assert!(Layer::Desktop.level() < normal - 1);
    }
}
