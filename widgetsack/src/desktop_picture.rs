//! The user's desktop picture, as a texture for GPU effects: the transparent overlay cannot see what is
//! behind it, so an effect that tints, blurs or refracts the desktop needs a copy.
//!
//! The copy is a whole screen, by default the calling window's, as the OS draws it (picture placed by the user's
//! fill/fit/centre choice over the fill colour), so the client never needs to know that choice. It is
//! made from the picture's FILE. Nothing here captures the screen, and files that macOS would ask the
//! user about are left alone (`needs_permission`).
//!
//! Serving follows art.rs: the webview gets an opaque URL and never a path, and can't ask for one. The
//! URL is keyed on everything that decides the pixels, so it changes when the picture does.
//!
//! Watching costs one lookup per subscribed window every `POLL`, and stops with the last subscriber.
//!
//! The OS calls are in desktop_picture_macos.rs and desktop_picture_windows.rs, each with `locate`,
//! `frame`, `render` and `observe`. Logs give the reason for a missing picture, never its path.

use std::borrow::Cow;
use std::collections::hash_map::DefaultHasher;
use std::collections::{HashMap, HashSet};
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, SystemTime};

use tauri::http::{Request, Response};
use tauri::{AppHandle, Emitter, Manager, Runtime, UriSchemeContext, WebviewWindow};
use tokio::sync::Notify;

use crate::art::{ArtRegistry, build_response, lookup};
use crate::listener::ImageWrapper;
use widgetsack_core::bridge::DESKTOP_PICTURE_CHANGED_EVENT;
use widgetsack_core::local_url::local_url;
use widgetsack_core::log;

#[cfg(target_os = "macos")]
use crate::desktop_picture_macos as os;
#[cfg(windows)]
use crate::desktop_picture_windows as os;

pub const SCHEME: &str = "desktoppicture";

/// Neither OS tells apps that the picture changed.
const POLL: Duration = Duration::from_secs(5);

/// Encoded pictures kept, a few hundred KB each: enough for a few screens at two sizes.
const MAX_KEPT: usize = 6;

const MIN_WIDTH: f64 = 64.0;
const MAX_WIDTH: f64 = 3840.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Size {
    pub w: u32,
    pub h: u32,
}

/// A rectangle in screen pixels, relative to the screen's top-left.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
}

/// A rectangle in pixels of the copy.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Placed {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// How the picture is laid over its area.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Fit {
    Fill,
    Contain,
    Stretch,
    /// One picture pixel per screen pixel.
    Centre,
    /// As `Centre`, repeated from the top-left.
    Tile,
}

/// What the OS says about one screen. No file has been touched yet.
#[derive(Clone, Debug, PartialEq)]
pub struct Located {
    /// `None`: just the fill colour.
    pub path: Option<PathBuf>,
    pub fit: Fit,
    pub fill: [u8; 3],
    pub screen: Size,
    /// What the picture covers: this screen, or all of them for a picture that spans them.
    pub area: Area,
}

/// Everything that decides the pixels, so two equal values look the same.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Picture {
    pub file: Option<PictureFile>,
    pub fit: Fit,
    pub fill: [u8; 3],
    pub screen: Size,
    pub area: Area,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct PictureFile {
    pub path: PathBuf,
    pub modified: Option<SystemTime>,
    pub len: u64,
    /// Which image of a dynamic picture.
    pub frame: usize,
}

/// Why there is nothing to show.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Missing {
    /// The OS didn't name a picture.
    Unknown,
    NeedsPermission,
    /// Rotating pictures, without saying which one is up.
    Folder,
    /// A video or another kind of moving wallpaper.
    NotStill,
    Unreadable,
}

// --- Pure seams ----------------------------------------------------------------------------------

/// PURE SEAM: the width to make, from whatever the client asked for.
pub fn clamp_width(wanted: f64) -> u32 {
    if wanted.is_nan() {
        return MIN_WIDTH as u32;
    }
    wanted.clamp(MIN_WIDTH, MAX_WIDTH).round() as u32
}

/// PURE SEAM: the copy's size. It has the screen's shape and is never larger than the screen.
pub fn output_size(screen: Size, max_width: f64) -> Size {
    let w = clamp_width(max_width).min(screen.w).max(1);
    let h = f64::from(screen.h) * f64::from(w) / f64::from(screen.w.max(1));
    Size {
        w,
        h: (h.round() as u32).max(1),
    }
}

/// PURE SEAM: where an `image` of that size lands in a copy that is `out` pixels large.
pub fn place(picture: &Picture, image: Size, out: Size) -> Placed {
    let area = picture.area;
    let (iw, ih) = (f64::from(image.w.max(1)), f64::from(image.h.max(1)));
    let (aw, ah) = (f64::from(area.w), f64::from(area.h));
    let sized = |scale: f64| (iw * scale, ih * scale);
    let (w, h) = match picture.fit {
        Fit::Fill => sized((aw / iw).max(ah / ih)),
        Fit::Contain => sized((aw / iw).min(ah / ih)),
        Fit::Stretch => (aw, ah),
        Fit::Centre | Fit::Tile => (iw, ih),
    };
    let (dx, dy) = if picture.fit == Fit::Tile {
        (0.0, 0.0)
    } else {
        ((aw - w) / 2.0, (ah - h) / 2.0)
    };
    let scale = f64::from(out.w) / f64::from(picture.screen.w.max(1));
    Placed {
        x: (f64::from(area.x) + dx) * scale,
        y: (f64::from(area.y) + dy) * scale,
        w: w * scale,
        h: h * scale,
    }
}

/// PURE SEAM: the URL key. Not guessable by a page that doesn't know the picture's file and date.
pub fn key(picture: &Picture, out: Size) -> u64 {
    let mut hasher = DefaultHasher::new();
    (picture, out).hash(&mut hasher);
    hasher.finish()
}

/// PURE SEAM: names of things that aren't a still picture. Anything else is left to the decoder, since
/// a still can have any extension or none (Windows' `TranscodedWallpaper`).
fn is_moving(path: &Path) -> bool {
    const NOT_STILL: &[&str] = &[
        "mov",
        "mp4",
        "m4v",
        "webm",
        "mkv",
        "avi",
        "wmv",
        "madesktop",
        "saver",
        "app",
        "appex",
        "bundle",
        "qtz",
        "html",
    ];
    path.extension().is_some_and(|ext| {
        NOT_STILL
            .iter()
            .any(|known| ext.eq_ignore_ascii_case(known))
    })
}

/// PURE SEAM: whether opening `path` could make macOS ask the user for access. Apps can't check for
/// an existing grant without risking the question, so these places are never read.
fn needs_permission(path: &Path, home: Option<&Path>) -> bool {
    const IN_HOME: &[&str] = &[
        "Desktop",
        "Documents",
        "Downloads",
        "Library/Mobile Documents",
        "Library/CloudStorage",
        "Library/Containers",
        "Library/Group Containers",
    ];
    // The file system ignores case.
    let under = |base: &Path| {
        let mut parts = path.components();
        base.components().all(|want| {
            parts
                .next()
                .is_some_and(|part| part.as_os_str().eq_ignore_ascii_case(want.as_os_str()))
        })
    };
    under(Path::new("/Volumes"))
        || home.is_some_and(|home| IN_HOME.iter().any(|dir| under(&home.join(dir))))
        || path.ancestors().any(|part| {
            part.extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("photoslibrary"))
        })
}

/// Pixels of a copy put together by hand, for the OS that has no drawing context to do it.
pub struct Pixels {
    size: Size,
    /// Blue, green, red.
    pub bgr: Vec<u8>,
}

impl Pixels {
    pub fn new(size: Size, [r, g, b]: [u8; 3]) -> Self {
        let count = size.w as usize * size.h as usize;
        Self {
            size,
            bgr: [b, g, r].repeat(count),
        }
    }

    /// Lay `image` (premultiplied BGRA rows of `width` pixels) over the copy with its top-left at
    /// (`x`, `y`). What falls outside is dropped.
    pub fn draw(&mut self, image: &[u8], width: usize, x: i64, y: i64) {
        if width == 0 {
            return;
        }
        for (row, line) in image.chunks_exact(width * 4).enumerate() {
            let to_y = y + row as i64;
            if to_y < 0 || to_y >= i64::from(self.size.h) {
                continue;
            }
            for (column, pixel) in line.as_chunks::<4>().0.iter().enumerate() {
                let to_x = x + column as i64;
                if to_x < 0 || to_x >= i64::from(self.size.w) {
                    continue;
                }
                let at = (to_y as usize * self.size.w as usize + to_x as usize) * 3;
                let behind = 255 - u16::from(pixel[3]);
                for (under, over) in self.bgr[at..at + 3].iter_mut().zip(pixel) {
                    let kept = (u16::from(*under) * behind + 127) / 255;
                    *under = (u16::from(*over) + kept).min(255) as u8;
                }
            }
        }
    }
}

// --- Subscriptions -------------------------------------------------------------------------------

/// Who wants to hear about changes, and what each window last knew.
/// Which screen: the one with its top-left corner here, in Tauri's physical pixels. `None` is the one the
/// window is on.
pub type At = Option<(i32, i32)>;

#[derive(Default)]
struct Watch {
    windows: HashSet<String>,
    seen: HashMap<(String, At), Option<Picture>>,
    running: bool,
}

impl Watch {
    /// Returns whether the caller must start the watcher.
    fn subscribe(&mut self, label: &str) -> bool {
        self.windows.insert(label.to_string());
        !std::mem::replace(&mut self.running, true)
    }

    fn unsubscribe(&mut self, label: &str) {
        self.windows.remove(label);
    }

    fn forget(&mut self, label: &str) {
        self.windows.remove(label);
        self.seen.retain(|(window, _), _| window != label);
    }

    /// The windows to check and the screens each has asked for, or `None` when the watcher must stop (it is then marked as stopped).
    fn round(&mut self) -> Option<Vec<(String, At)>> {
        self.running = !self.windows.is_empty();
        self.running.then(|| {
            let own = self.windows.iter().map(|label| (label.clone(), None));
            let others = self.seen.keys().filter(|(_, at)| at.is_some());
            own.chain(
                others
                    .filter(|(label, _)| self.windows.contains(label))
                    .cloned(),
            )
            .collect()
        })
    }

    /// The watcher looked: did the window's picture change? The first look only sets the baseline.
    fn update(&mut self, label: &str, at: At, picture: Option<Picture>) -> bool {
        if !self.windows.contains(label) {
            return false; // it left while we looked
        }
        let key = (label.to_string(), at);
        let changed = self.seen.get(&key).is_some_and(|old| *old != picture);
        self.seen.insert(key, picture);
        changed
    }

    /// A window was given `picture`. Returns whether the watcher should look now: something else in the
    /// same window may still show the old one, so the change has to go through the event.
    fn served(&mut self, label: &str, at: At, picture: &Option<Picture>) -> bool {
        let key = (label.to_string(), at);
        let differs = self.seen.get(&key).is_some_and(|old| old != picture);
        if differs && self.windows.contains(label) {
            return true;
        }
        self.seen.insert(key, picture.clone());
        false
    }
}

// --- Tauri side ----------------------------------------------------------------------------------

pub struct DesktopPictures {
    kept: Mutex<ArtRegistry>,
    watch: Mutex<Watch>,
    wake: Arc<Notify>,
    /// One at a time: windows ask together at startup, and the later ones then find it kept.
    rendering: tokio::sync::Mutex<()>,
}

impl Default for DesktopPictures {
    fn default() -> Self {
        Self {
            kept: Mutex::new(ArtRegistry::with_capacity(MAX_KEPT)),
            watch: Mutex::default(),
            wake: Arc::default(),
            rendering: tokio::sync::Mutex::default(),
        }
    }
}

impl DesktopPictures {
    fn watch(&self) -> MutexGuard<'_, Watch> {
        self.watch.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn kept(&self) -> MutexGuard<'_, ArtRegistry> {
        self.kept.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The window is gone, or its page is loading anew.
    pub fn forget_window(&self, label: &str) {
        self.watch().forget(label);
        self.wake.notify_one();
    }
}

/// Decide whether the picture is usable and what identifies it. Blocking file I/O.
pub(crate) fn identify(located: Located) -> Result<Picture, Missing> {
    let file = located.path.map(identify_file).transpose()?;
    Ok(Picture {
        file,
        fit: located.fit,
        fill: located.fill,
        screen: located.screen,
        area: located.area,
    })
}

fn identify_file(path: PathBuf) -> Result<PictureFile, Missing> {
    if is_moving(&path) {
        return Err(Missing::NotStill);
    }
    if cfg!(target_os = "macos") {
        // The second look is for links, which are resolved without opening anything.
        let home = std::env::home_dir();
        let blocked = |path: &Path| needs_permission(path, home.as_deref());
        if blocked(&path) || blocked(&path.canonicalize().map_err(|_| Missing::Unreadable)?) {
            return Err(Missing::NeedsPermission);
        }
    }
    let meta = std::fs::metadata(&path).map_err(|_| Missing::Unreadable)?;
    if meta.is_dir() {
        return Err(Missing::Folder);
    }
    let modified = meta.modified().ok();
    Ok(PictureFile {
        frame: os::frame(&path, modified),
        path,
        modified,
        len: meta.len(),
    })
}

async fn current(window: &WebviewWindow, at: At) -> Result<Picture, Missing> {
    let located = os::locate(window, at).await.ok_or(Missing::Unknown)?;
    tokio::task::spawn_blocking(move || identify(located))
        .await
        .unwrap_or(Err(Missing::Unreadable))
}

/// The URL of the desktop picture on the screen `at`, at most `max_width` pixels wide, or `None` when there is no usable still picture.
#[tauri::command]
pub async fn desktop_picture(window: WebviewWindow, max_width: f64, at: At) -> Option<String> {
    let state = window.state::<DesktopPictures>();
    let picture = current(&window, at).await;
    if let Err(reason) = picture {
        report(reason);
    }
    let picture = picture.ok();
    if state.watch().served(window.label(), at, &picture) {
        state.wake.notify_one();
    }
    let picture = picture?;
    let out = output_size(picture.screen, max_width);
    let key = key(&picture, out);

    let _one = state.rendering.lock().await;
    let kept = state.kept().get(key).cloned();
    let image = match kept {
        Some(image) => image,
        None => {
            let jpeg = tokio::task::spawn_blocking(move || os::render(&picture, out))
                .await
                .ok()
                .flatten();
            if jpeg.is_none() {
                report(Missing::Unreadable);
            }
            Arc::new(ImageWrapper::new("image/jpeg".into(), jpeg?))
        }
    };
    state.kept().insert(key, image); // also marks a kept one as recently used
    Some(local_url(SCHEME, &key.to_string()))
}

fn report(reason: Missing) {
    log::info("desktop_picture", "no usable desktop picture")
        .field("reason", format!("{reason:?}"))
        .emit();
}

/// Start or stop sending `desktop_picture_changed` on behalf of the calling window.
#[tauri::command]
pub fn watch_desktop_picture(window: WebviewWindow, active: bool) {
    let app = window.app_handle();
    let state = window.state::<DesktopPictures>();
    if !active {
        state.watch().unsubscribe(window.label());
    } else if state.watch().subscribe(window.label()) {
        tauri::async_runtime::spawn(run_watcher(app.clone()));
    }
    // Look now: the picture may have changed since the window got its copy, or nobody is left.
    state.wake.notify_one();
}

async fn run_watcher(app: AppHandle) {
    let state = app.state::<DesktopPictures>();
    let _observers = os::observe(&state.wake);
    loop {
        // Either way it is time to look.
        let _ = tokio::time::timeout(POLL, state.wake.notified()).await;
        let Some(screens) = state.watch().round() else {
            return;
        };
        let mut changed = false;
        for (label, at) in screens {
            let Some(window) = app.get_webview_window(&label) else {
                state.watch().forget(&label);
                continue;
            };
            let picture = current(&window, at).await.ok();
            changed |= state.watch().update(&label, at, picture);
        }
        if changed {
            let _ = app.emit(DESKTOP_PICTURE_CHANGED_EVENT, ());
        }
    }
}

/// The handler of the `desktoppicture` scheme: only what `desktop_picture` made can be fetched.
pub fn serve<R: Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
) -> Response<Cow<'static, [u8]>> {
    let state = ctx.app_handle().state::<DesktopPictures>();
    let kept = state.kept();
    build_response(lookup(&kept, request.uri().path()).map(|image| image.as_ref()))
}

/// Other systems: no desktop picture.
#[cfg(not(any(target_os = "macos", windows)))]
mod os {
    use super::*;

    pub async fn locate(_window: &WebviewWindow, _at: At) -> Option<Located> {
        None
    }
    pub fn frame(_path: &Path, _modified: Option<SystemTime>) -> usize {
        0
    }
    pub fn render(_picture: &Picture, _out: Size) -> Option<Vec<u8>> {
        None
    }
    pub struct Observers;
    pub fn observe(_wake: &Arc<Notify>) -> Observers {
        Observers
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: Size = Size { w: 200, h: 100 };

    fn picture(fit: Fit) -> Picture {
        Picture {
            file: Some(PictureFile {
                path: "/pictures/a.jpg".into(),
                modified: Some(SystemTime::UNIX_EPOCH),
                len: 1,
                frame: 0,
            }),
            fit,
            fill: [0, 0, 0],
            screen: SCREEN,
            area: Area {
                x: 0,
                y: 0,
                w: SCREEN.w,
                h: SCREEN.h,
            },
        }
    }

    fn placed(x: f64, y: f64, w: f64, h: f64) -> Placed {
        Placed { x, y, w, h }
    }

    #[test]
    fn width_is_clamped() {
        assert_eq!(clamp_width(1920.4), 1920);
        assert_eq!(clamp_width(0.0), 64);
        assert_eq!(clamp_width(-5.0), 64);
        assert_eq!(clamp_width(1e12), 3840);
        assert_eq!(clamp_width(f64::INFINITY), 3840);
        assert_eq!(clamp_width(f64::NAN), 64);
    }

    #[test]
    fn copy_has_the_screens_shape_and_never_exceeds_it() {
        let screen = Size { w: 2940, h: 1912 };
        assert_eq!(output_size(screen, 960.0), Size { w: 960, h: 624 });
        assert_eq!(output_size(screen, 9999.0), screen);
        let odd = Size { w: 0, h: 0 };
        assert_eq!(output_size(odd, 960.0), Size { w: 1, h: 1 });
    }

    #[test]
    fn places_the_picture_as_the_desktop_does() {
        let square = Size { w: 50, h: 50 };
        let at = |fit| place(&picture(fit), square, SCREEN);
        assert_eq!(at(Fit::Fill), placed(0.0, -50.0, 200.0, 200.0));
        assert_eq!(at(Fit::Contain), placed(50.0, 0.0, 100.0, 100.0));
        assert_eq!(at(Fit::Stretch), placed(0.0, 0.0, 200.0, 100.0));
        assert_eq!(at(Fit::Centre), placed(75.0, 25.0, 50.0, 50.0));
        assert_eq!(at(Fit::Tile), placed(0.0, 0.0, 50.0, 50.0));
        // A copy at half size halves everything, "actual size" included.
        let half = place(&picture(Fit::Centre), square, Size { w: 100, h: 50 });
        assert_eq!(half, placed(37.5, 12.5, 25.0, 25.0));
    }

    #[test]
    fn a_spanning_picture_shows_this_screens_part() {
        let mut second = picture(Fit::Fill);
        second.area = Area {
            x: -200,
            y: 0,
            w: 400,
            h: 100,
        };
        let wide = Size { w: 800, h: 200 };
        assert_eq!(
            place(&second, wide, SCREEN),
            placed(-200.0, 0.0, 400.0, 100.0)
        );
    }

    #[test]
    fn key_follows_everything_that_changes_the_pixels() {
        let base = picture(Fit::Fill);
        let first = key(&base, SCREEN);
        assert_eq!(first, key(&base.clone(), SCREEN));
        assert_ne!(first, key(&base, Size { w: 100, h: 50 }));
        let file = base.file.clone().unwrap();
        let with = |change: fn(&mut PictureFile)| {
            let mut file = file.clone();
            change(&mut file);
            let picture = Picture {
                file: Some(file),
                ..base.clone()
            };
            key(&picture, SCREEN)
        };
        assert_ne!(first, with(|f| f.path = "/pictures/b.jpg".into()));
        assert_ne!(first, with(|f| f.modified = None));
        assert_ne!(first, with(|f| f.len = 2));
        assert_ne!(first, with(|f| f.frame = 1));
        assert_ne!(first, key(&picture(Fit::Contain), SCREEN));
    }

    #[test]
    fn moving_wallpapers_are_not_stills() {
        for path in ["/a/Sea.MOV", "/a/b.mp4", "/a/Big Sur Aerial.madesktop"] {
            assert!(is_moving(Path::new(path)), "{path}");
        }
        for path in ["/a/b.heic", "/a/b.JPG", "/a/TranscodedWallpaper"] {
            assert!(!is_moving(Path::new(path)), "{path}");
        }
    }

    #[test]
    fn places_macos_guards_are_never_read() {
        let home = Path::new("/Users/me");
        let blocked = |path: &str| needs_permission(Path::new(path), Some(home));
        for path in [
            "/Users/me/Desktop/a.jpg",
            "/Users/me/documents/x/a.jpg",
            "/Users/me/Downloads/a.jpg",
            "/Users/me/Library/Mobile Documents/com~apple~CloudDocs/a.jpg",
            "/Users/me/Library/Containers/other.app/Data/a.jpg",
            "/Users/me/Pictures/Photos Library.photoslibrary/originals/a.heic",
            "/Volumes/Stick/a.jpg",
        ] {
            assert!(blocked(path), "{path}");
        }
        for path in [
            "/Users/me/Pictures/a.jpg",
            "/Users/me/Downloads.jpg",
            "/System/Library/CoreServices/DefaultDesktop.heic",
            "/Library/Desktop Pictures/a.jpg",
        ] {
            assert!(!blocked(path), "{path}");
        }
        assert!(!needs_permission(
            Path::new("/Users/me/Desktop/a.jpg"),
            None
        ));
    }

    #[test]
    fn unusable_files_are_told_apart() {
        let why = |path: PathBuf| identify_file(path).unwrap_err();
        let folder = std::env::temp_dir();
        assert_eq!(why(folder.clone()), Missing::Folder);
        assert_eq!(why(folder.join("no-such-picture.jpg")), Missing::Unreadable);
        assert_eq!(why(folder.join("sea.mov")), Missing::NotStill);
    }

    #[test]
    fn a_plain_colour_needs_no_file() {
        let base = picture(Fit::Fill);
        let located = Located {
            path: None,
            fit: base.fit,
            fill: [1, 2, 3],
            screen: base.screen,
            area: base.area,
        };
        let found = identify(located).unwrap();
        assert_eq!((found.file, found.fill), (None, [1, 2, 3]));
    }

    #[test]
    fn pixels_are_clipped_and_blended_over_the_fill() {
        let mut pixels = Pixels::new(Size { w: 2, h: 1 }, [10, 20, 30]);
        assert_eq!(pixels.bgr, [30, 20, 10, 30, 20, 10]);
        // Two rows of two, half off the left and bottom: only the opaque top-right pixel lands.
        let image = [[9, 9, 9, 255], [1, 2, 3, 255], [9; 4], [9; 4]].concat();
        pixels.draw(&image, 2, -1, 0);
        assert_eq!(pixels.bgr, [1, 2, 3, 30, 20, 10]);
        // Half-transparent white, premultiplied.
        pixels.draw(&[128, 128, 128, 128], 1, 1, 0);
        assert_eq!(pixels.bgr[3..], [143, 138, 133]);
        pixels.draw(&image, 0, 0, 0);
        assert_eq!(pixels.bgr[..3], [1, 2, 3]);
    }

    #[test]
    fn a_change_is_reported_once() {
        let (a, b) = (Some(picture(Fit::Fill)), Some(picture(Fit::Contain)));
        let mut watch = Watch::default();
        assert!(watch.subscribe("main"), "first subscriber starts it");
        assert!(!watch.subscribe("overlay-1"));
        assert!(!watch.update("main", None, a.clone()), "baseline");
        assert!(!watch.update("main", None, a.clone()));
        assert!(watch.update("main", None, b.clone()));
        assert!(!watch.update("main", None, b));
        assert!(watch.update("main", None, None), "it became unusable");
        assert!(!watch.update("gone", None, a), "not subscribed");
    }

    #[test]
    fn a_window_that_already_has_a_copy_hears_of_a_later_change() {
        let (a, b) = (Some(picture(Fit::Fill)), Some(picture(Fit::Contain)));
        let mut watch = Watch::default();
        assert!(!watch.served("main", None, &a));
        watch.subscribe("main");
        assert!(
            watch.update("main", None, b.clone()),
            "changed before subscribing"
        );
        // Another effect in the window asks after a change: the first one must still be told.
        assert!(watch.served("main", None, &a));
        assert!(watch.update("main", None, a.clone()));
        assert!(!watch.served("main", None, &a));
    }

    #[test]
    fn each_screen_a_window_shows_is_watched_by_itself() {
        let (a, b) = (Some(picture(Fit::Fill)), Some(picture(Fit::Contain)));
        let side = Some((1920, 0));
        let mut watch = Watch::default();
        watch.subscribe("studio");
        assert!(!watch.served("studio", None, &a));
        assert!(!watch.served("studio", side, &b), "another screen");
        let mut looks = watch.round().unwrap();
        looks.sort();
        let studio = "studio".to_string();
        assert_eq!(looks, [(studio.clone(), None), (studio, side)]);
        assert!(!watch.update("studio", None, a.clone()));
        assert!(watch.update("studio", side, a));
        watch.forget("studio");
        assert!(watch.seen.is_empty());
    }

    #[test]
    fn watcher_stops_with_the_last_window() {
        let mut watch = Watch::default();
        watch.subscribe("main");
        watch.subscribe("overlay-1");
        watch.unsubscribe("main");
        assert_eq!(watch.round(), Some(vec![("overlay-1".to_string(), None)]));
        watch.forget("overlay-1");
        assert_eq!(watch.round(), None);
        assert!(
            watch.subscribe("main"),
            "a later subscriber starts it again"
        );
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
