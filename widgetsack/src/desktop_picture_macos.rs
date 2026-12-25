//! macOS edge of desktop_picture.rs: NSWorkspace names the picture and ImageIO reads it. All `unsafe`
//! for it lives here. Nothing here needs, or asks for, the user's permission.
//!
//! What NSWorkspace can't say: which picture of a rotating folder is up, and whether a moving wallpaper
//! is playing (it may name a still that stands in for it).

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::ptr::{NonNull, null, null_mut};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::SystemTime;

use block2::RcBlock;
use objc2::AnyThread;
use objc2::rc::{Retained, autoreleasepool};
use objc2::runtime::{AnyObject, NSObjectProtocol, ProtocolObject};
use objc2_app_kit::{
    NSApplicationDidChangeScreenParametersNotification, NSBitmapImageFileType, NSBitmapImageRep,
    NSColor, NSColorSpace, NSImageCompressionFactor, NSScreen, NSWindow, NSWorkspace,
    NSWorkspaceActiveSpaceDidChangeNotification, NSWorkspaceDesktopImageAllowClippingKey,
    NSWorkspaceDesktopImageFillColorKey, NSWorkspaceDesktopImageScalingKey,
};
use objc2_core_foundation::{CFRetained, CFType, CGPoint, CGRect, CGSize};
use objc2_core_graphics::{
    CGBitmapContextCreate, CGBitmapContextCreateImage, CGColorSpace, CGContext, CGImage,
    CGImageAlphaInfo, CGInterpolationQuality, kCGColorSpaceSRGB,
};
use objc2_foundation::{
    MainThreadMarker, NSData, NSDataBase64DecodingOptions, NSDictionary, NSNotification,
    NSNotificationCenter, NSNotificationName, NSNumber, NSPropertyListReadOptions,
    NSPropertyListSerialization, NSString, NSURL, NSUserDefaults, ns_string,
};
use tauri::WebviewWindow;
use tokio::sync::Notify;

use crate::desktop_picture::{Area, At, Fit, Located, Picture, Size, place};

const JPEG_QUALITY: f64 = 0.85;

// ImageIO, with the Foundation types that are the same objects as its CoreFoundation ones.
#[link(name = "ImageIO", kind = "framework")]
unsafe extern "C" {
    static kCGImagePropertyPixelWidth: &'static NSString;
    static kCGImagePropertyPixelHeight: &'static NSString;
    static kCGImagePropertyOrientation: &'static NSString;
    static kCGImageSourceCreateThumbnailFromImageAlways: &'static NSString;
    static kCGImageSourceCreateThumbnailWithTransform: &'static NSString;
    static kCGImageSourceThumbnailMaxPixelSize: &'static NSString;

    fn CGImageSourceCreateWithURL(
        url: &NSURL,
        options: Option<&NSDictionary>,
    ) -> Option<NonNull<CFType>>;
    fn CGImageSourceGetCount(source: &CFType) -> usize;
    fn CGImageSourceGetPrimaryImageIndex(source: &CFType) -> usize;
    fn CGImageSourceCopyPropertiesAtIndex(
        source: &CFType,
        index: usize,
        options: Option<&NSDictionary>,
    ) -> *mut NSDictionary<NSString, AnyObject>;
    fn CGImageSourceCreateThumbnailAtIndex(
        source: &CFType,
        index: usize,
        options: Option<&NSDictionary<NSString, NSNumber>>,
    ) -> Option<NonNull<CGImage>>;
    fn CGImageSourceCopyMetadataAtIndex(
        source: &CFType,
        index: usize,
        options: Option<&NSDictionary>,
    ) -> Option<NonNull<CFType>>;
    fn CGImageMetadataCopyStringValueWithPath(
        metadata: &CFType,
        parent: *const CFType,
        path: &NSString,
    ) -> *mut NSString;
}

// --- What the desktop shows ----------------------------------------------------------------------

/// The picture on the screen `at`, or on `window`'s. AppKit is asked on the main thread (about 1 ms, 60 ms the first
/// time), after any window move already queued there.
pub async fn locate(window: &WebviewWindow, at: At) -> Option<Located> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let target = window.clone();
    window
        .run_on_main_thread(move || {
            let _ = tx.send(match at {
                Some(at) => locate_at(at),
                None => locate_window(&target),
            });
        })
        .ok()?;
    rx.await.ok().flatten()
}

fn locate_window(window: &WebviewWindow) -> Option<Located> {
    let mtm = MainThreadMarker::new()?;
    let ns = window.ns_window().ok().filter(|ptr| !ptr.is_null())?;
    // SAFETY: on the main thread, and Tauri keeps the NSWindow alive while `window` is.
    let ns = unsafe { &*ns.cast::<NSWindow>() };
    // A window that isn't on any screen yet gets the primary one.
    let screen = ns
        .screen()
        .or_else(|| NSScreen::screens(mtm).firstObject())?;
    describe(&screen)
}

fn locate_at(at: (i32, i32)) -> Option<Located> {
    let screens = NSScreen::screens(MainThreadMarker::new()?);
    // AppKit counts up from the foot of the primary screen, which is always the first.
    let foot = screens.firstObject()?.frame().size.height;
    let screen = screens.iter().find(|screen| {
        let frame = screen.frame();
        let top = foot - frame.origin.y - frame.size.height;
        corner(frame.origin.x, top, screen.backingScaleFactor()) == at
    })?;
    describe(&screen)
}

/// PURE SEAM: a point as Tauri gives the position of a monitor, in pixels.
fn corner(x: f64, y: f64, scale: f64) -> (i32, i32) {
    ((x * scale).round() as i32, (y * scale).round() as i32)
}

fn describe(screen: &NSScreen) -> Option<Located> {
    let workspace = NSWorkspace::sharedWorkspace();
    let url = workspace.desktopImageURLForScreen(screen)?;
    let path = url.isFileURL().then(|| url.path()).flatten()?;
    let options = workspace.desktopImageOptionsForScreen(screen);
    let option = |key: &NSString| options.as_ref()?.objectForKey(key);
    let number = |key| option(key)?.downcast::<NSNumber>().ok();
    // SAFETY: constants of AppKit.
    let (scaling, clipping, colour) = unsafe {
        (
            number(NSWorkspaceDesktopImageScalingKey).map(|n| n.unsignedIntegerValue()),
            number(NSWorkspaceDesktopImageAllowClippingKey).map(|n| n.boolValue()),
            option(NSWorkspaceDesktopImageFillColorKey),
        )
    };
    let scale = screen.backingScaleFactor();
    let points = screen.frame().size;
    let size = Size {
        w: (points.width * scale).round() as u32,
        h: (points.height * scale).round() as u32,
    };
    Some(Located {
        path: Some(PathBuf::from(path.to_string())),
        fit: fit(scaling, clipping),
        fill: colour
            .and_then(|c| c.downcast::<NSColor>().ok())
            .and_then(|c| rgb(&c))
            .unwrap_or_default(),
        screen: size,
        area: Area {
            x: 0,
            y: 0,
            w: size.w,
            h: size.h,
        },
    })
}

/// PURE SEAM: NSImageScaling + "allow clipping". The options are absent for a picture that was never
/// adjusted, which fills the screen.
fn fit(scaling: Option<usize>, clipping: Option<bool>) -> Fit {
    match (scaling, clipping) {
        (Some(1), _) => Fit::Stretch,
        (Some(0 | 2), _) => Fit::Centre,
        (Some(_), Some(false)) => Fit::Contain,
        _ => Fit::Fill,
    }
}

fn rgb(colour: &NSColor) -> Option<[u8; 3]> {
    let colour = colour.colorUsingColorSpace(&NSColorSpace::sRGBColorSpace())?;
    let byte = |part: f64| (part * 255.0).round() as u8; // `as` saturates
    Some([
        byte(colour.redComponent()),
        byte(colour.greenComponent()),
        byte(colour.blueComponent()),
    ])
}

// --- Dynamic pictures ----------------------------------------------------------------------------

/// The images of a file for the light and the dark appearance.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Frames {
    light: usize,
    dark: usize,
}

type Version = (PathBuf, Option<SystemTime>);

/// Which image of `path` to show. A dynamic picture names a light and a dark one; ones that follow the
/// sun or the clock do too, and get the same treatment.
pub fn frame(path: &Path, modified: Option<SystemTime>) -> usize {
    /// Asked on every poll, and reading it opens the file.
    static KNOWN: LazyLock<Mutex<HashMap<Version, Frames>>> = LazyLock::new(Mutex::default);
    let version = (path.to_path_buf(), modified);
    let mut known = KNOWN.lock().unwrap_or_else(|e| e.into_inner());
    if known.len() >= 16 && !known.contains_key(&version) {
        known.clear();
    }
    let frames = *known.entry(version).or_insert_with(|| {
        autoreleasepool(|_| Source::open(path).map_or(Frames::default(), |s| s.frames()))
    });
    // Absent means light.
    let style =
        NSUserDefaults::standardUserDefaults().stringForKey(ns_string!("AppleInterfaceStyle"));
    if style.is_some_and(|style| style.to_string() == "Dark") {
        frames.dark
    } else {
        frames.light
    }
}

/// `{l, d}`, or an `ap` dictionary holding that, in a base64 property list.
fn light_and_dark(encoded: &NSString) -> Option<Frames> {
    let data = NSData::initWithBase64EncodedString_options(
        NSData::alloc(),
        encoded,
        NSDataBase64DecodingOptions::empty(),
    )?;
    // SAFETY: a null format is allowed.
    let list = unsafe {
        NSPropertyListSerialization::propertyListWithData_options_format_error(
            &data,
            NSPropertyListReadOptions::empty(),
            null_mut(),
        )
    }
    .ok()?;
    let list = list.downcast::<NSDictionary>().ok()?;
    let list = match list.objectForKey(ns_string!("ap")) {
        Some(inner) => inner.downcast::<NSDictionary>().ok()?,
        None => list,
    };
    let index = |key: &NSString| {
        let number = list.objectForKey(key)?.downcast::<NSNumber>().ok()?;
        Some(number.unsignedIntegerValue())
    };
    Some(Frames {
        light: index(ns_string!("l"))?,
        dark: index(ns_string!("d"))?,
    })
}

// --- Decoding ------------------------------------------------------------------------------------

struct Source(CFRetained<CFType>);

impl Source {
    fn open(path: &Path) -> Option<Self> {
        let url = NSURL::fileURLWithPath(&NSString::from_str(path.to_str()?));
        // SAFETY: a "Create" function: it returns a +1 reference (or null) that we take ownership of.
        unsafe { CGImageSourceCreateWithURL(&url, None).map(|p| Self(CFRetained::from_raw(p))) }
    }

    fn frames(&self) -> Frames {
        // SAFETY: `self.0` is an image source. "Copy" functions return a +1 reference (or null) that
        // we take ownership of; an index that doesn't exist gives null.
        let (count, primary, metadata) = unsafe {
            (
                CGImageSourceGetCount(&self.0),
                CGImageSourceGetPrimaryImageIndex(&self.0),
                CGImageSourceCopyMetadataAtIndex(&self.0, 0, None).map(|p| CFRetained::from_raw(p)),
            )
        };
        let still = Frames {
            light: primary,
            dark: primary,
        };
        let Some(metadata) = metadata.filter(|_| count > 1) else {
            return still;
        };
        [
            ns_string!("apple_desktop:apr"),
            ns_string!("apple_desktop:solar"),
            ns_string!("apple_desktop:h24"),
        ]
        .into_iter()
        .find_map(|key| {
            // SAFETY: as above; a null parent means the path starts at the root.
            let value = unsafe {
                Retained::from_raw(CGImageMetadataCopyStringValueWithPath(
                    &metadata,
                    null(),
                    key,
                ))
            }?;
            light_and_dark(&value)
        })
        .filter(|frames| frames.light < count && frames.dark < count)
        .unwrap_or(still)
    }

    /// The upright size of image `index`.
    fn size(&self, index: usize) -> Option<Size> {
        // SAFETY: as in `frames`; the property dictionary's keys are strings.
        let (properties, width, height, orientation) = unsafe {
            (
                Retained::from_raw(CGImageSourceCopyPropertiesAtIndex(&self.0, index, None))?,
                kCGImagePropertyPixelWidth,
                kCGImagePropertyPixelHeight,
                kCGImagePropertyOrientation,
            )
        };
        let number = |key| {
            let value = properties.objectForKey(key)?.downcast::<NSNumber>().ok()?;
            Some(value.unsignedIntValue())
        };
        let (w, h) = (number(width)?, number(height)?);
        // EXIF orientations from 5 on lie on their side.
        let sideways = number(orientation).is_some_and(|o| o >= 5);
        Some(if sideways {
            Size { w: h, h: w }
        } else {
            Size { w, h }
        })
    }

    /// Image `index`, upright, its longer side at most `max` pixels. Far cheaper than decoding the
    /// original, which can be 6000 pixels wide.
    fn image(&self, index: usize, max: u32) -> Option<CFRetained<CGImage>> {
        // SAFETY: constants of ImageIO.
        let keys = unsafe {
            [
                kCGImageSourceCreateThumbnailFromImageAlways,
                kCGImageSourceCreateThumbnailWithTransform,
                kCGImageSourceThumbnailMaxPixelSize,
            ]
        };
        let options = NSDictionary::from_retained_objects(
            &keys,
            &[
                NSNumber::new_bool(true),
                NSNumber::new_bool(true),
                NSNumber::new_u32(max),
            ],
        );
        // SAFETY: as in `open`, with the value types the keys ask for.
        unsafe {
            CGImageSourceCreateThumbnailAtIndex(&self.0, index, Some(&options))
                .map(|p| CFRetained::from_raw(p))
        }
    }
}

/// Draw the desktop at `out` pixels and encode it as JPEG. `None` when the file can't be decoded.
pub fn render(picture: &Picture, out: Size) -> Option<Vec<u8>> {
    autoreleasepool(|_| {
        // SAFETY: a constant of CoreGraphics.
        let space = CGColorSpace::with_name(Some(unsafe { kCGColorSpaceSRGB }));
        // SAFETY: with a null buffer CoreGraphics allocates (and owns) the pixels.
        let canvas = unsafe {
            CGBitmapContextCreate(
                null_mut(),
                out.w as usize,
                out.h as usize,
                8,
                0,
                space.as_deref(),
                CGImageAlphaInfo::NoneSkipLast.0,
            )
        }?;
        let canvas = Some(&*canvas);
        let [r, g, b] = picture.fill.map(|part| f64::from(part) / 255.0);
        CGContext::set_rgb_fill_color(canvas, r, g, b, 1.0);
        let all = CGSize::new(f64::from(out.w), f64::from(out.h));
        CGContext::fill_rect(canvas, CGRect::new(CGPoint::new(0.0, 0.0), all));
        if let Some(file) = &picture.file {
            let source = Source::open(&file.path)?;
            let size = source.size(file.frame)?;
            let at = place(picture, size, out);
            let longest = (at.w.max(at.h).ceil() as u32).min(size.w.max(size.h));
            let image = source.image(file.frame, longest.max(1))?;
            CGContext::set_interpolation_quality(canvas, CGInterpolationQuality::High);
            // CoreGraphics counts from the bottom.
            let origin = CGPoint::new(at.x, all.height - at.y - at.h);
            let rect = CGRect::new(origin, CGSize::new(at.w, at.h));
            CGContext::draw_image(canvas, rect, Some(&image));
        }
        let drawn = CGBitmapContextCreateImage(canvas)?;
        let bitmap = NSBitmapImageRep::initWithCGImage(NSBitmapImageRep::alloc(), &drawn);
        let quality: Retained<AnyObject> = NSNumber::new_f64(JPEG_QUALITY).into();
        // SAFETY: a constant of AppKit, with the number it asks for.
        let data = unsafe {
            let options =
                NSDictionary::from_retained_objects(&[NSImageCompressionFactor], &[quality]);
            bitmap.representationUsingType_properties(NSBitmapImageFileType::JPEG, &options)
        }?;
        Some(data.to_vec())
    })
}

// --- Hints that the picture may have changed -----------------------------------------------------

type Observer = Retained<ProtocolObject<dyn NSObjectProtocol>>;

/// Wakes the watcher when the user switches Space (each can have its own picture) or the screens
/// change, until dropped.
pub struct Observers(Vec<(Retained<NSNotificationCenter>, Observer)>);

// SAFETY: notification centers may be used from any thread, and the observer tokens are only handed
// back to them.
unsafe impl Send for Observers {}

impl Drop for Observers {
    fn drop(&mut self) {
        for (center, observer) in &self.0 {
            // SAFETY: a token this center gave us.
            unsafe { center.removeObserver((**observer).as_ref()) };
        }
    }
}

pub fn observe(wake: &Arc<Notify>) -> Observers {
    let add = |center: Retained<NSNotificationCenter>, name: &NSNotificationName| {
        let wake = wake.clone();
        let block = RcBlock::new(move |_: NonNull<NSNotification>| wake.notify_one());
        // SAFETY: the block owns an Arc of a thread-safe type, so it may run on any thread.
        let observer = unsafe {
            center.addObserverForName_object_queue_usingBlock(Some(name), None, None, &block)
        };
        (center, observer)
    };
    // SAFETY: constants of AppKit.
    let (space, screens) = unsafe {
        (
            NSWorkspaceActiveSpaceDidChangeNotification,
            NSApplicationDidChangeScreenParametersNotification,
        )
    };
    Observers(vec![
        add(NSWorkspace::sharedWorkspace().notificationCenter(), space),
        add(NSNotificationCenter::defaultCenter(), screens),
    ])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::desktop_picture::{PictureFile, key, output_size};
    use std::time::Instant;

    #[test]
    fn placement_options_map_to_what_the_settings_offer() {
        assert_eq!(fit(None, None), Fit::Fill);
        assert_eq!(fit(Some(3), Some(true)), Fit::Fill);
        assert_eq!(fit(Some(3), Some(false)), Fit::Contain);
        assert_eq!(fit(Some(1), Some(true)), Fit::Stretch);
        assert_eq!(fit(Some(2), Some(false)), Fit::Centre);
    }

    #[test]
    fn corners_are_in_pixels_as_tauri_gives_them() {
        assert_eq!(corner(0.0, 0.0, 2.0), (0, 0));
        assert_eq!(corner(-1512.0, 40.5, 2.0), (-3024, 81));
    }

    /// The two shapes a dynamic picture stores: `{l:0,d:1}` and `{ap:{l:2,d:3}}`.
    #[test]
    fn reads_the_light_and_dark_image_of_a_dynamic_picture() {
        let encode = |xml: &str| {
            let data = NSData::with_bytes(xml.as_bytes());
            data.base64EncodedStringWithOptions(
                objc2_foundation::NSDataBase64EncodingOptions::empty(),
            )
        };
        let pair = |l, d| {
            format!(
                "<dict><key>l</key><integer>{l}</integer><key>d</key><integer>{d}</integer></dict>"
            )
        };
        let plist = |body: String| encode(&format!("<plist version=\"1.0\">{body}</plist>"));
        assert_eq!(
            light_and_dark(&plist(pair(0, 1))),
            Some(Frames { light: 0, dark: 1 })
        );
        let nested = format!("<dict><key>ap</key>{}</dict>", pair(2, 3));
        assert_eq!(
            light_and_dark(&plist(nested)),
            Some(Frames { light: 2, dark: 3 })
        );
        assert_eq!(light_and_dark(&plist("<dict></dict>".into())), None);
        assert_eq!(light_and_dark(ns_string!("not base64!")), None);
    }

    fn picture(path: Option<PathBuf>, fit: Fit, screen: Size) -> Picture {
        Picture {
            file: path.map(|path| PictureFile {
                path,
                modified: None,
                len: 0,
                frame: 0,
            }),
            fit,
            fill: [255, 0, 0],
            screen,
            area: Area {
                x: 0,
                y: 0,
                w: screen.w,
                h: screen.h,
            },
        }
    }

    /// The pixel at (`x`, `y`), as red, green, blue.
    fn pixel(jpeg: &[u8], x: isize, y: isize) -> [f64; 3] {
        let bitmap = NSBitmapImageRep::imageRepWithData(&NSData::with_bytes(jpeg)).unwrap();
        let colour = bitmap.colorAtX_y(x, y).unwrap();
        [
            colour.redComponent(),
            colour.greenComponent(),
            colour.blueComponent(),
        ]
    }

    #[test]
    fn draws_a_picture_over_the_fill_colour() {
        let screen = Size { w: 200, h: 100 };
        let red = render(&picture(None, Fit::Fill, screen), screen).unwrap();
        assert_eq!(&red[..3], &[0xFF, 0xD8, 0xFF]);
        let at = pixel(&red, 5, 5);
        assert!(at[0] > 0.95 && at[1] < 0.05, "{at:?}");

        // Half the width, so `Contain` leaves red bars left and right.
        let path = std::env::temp_dir().join(format!("desktop-{}.jpg", std::process::id()));
        let green = Picture {
            fill: [0, 255, 0],
            ..picture(None, Fit::Fill, Size { w: 50, h: 50 })
        };
        std::fs::write(&path, render(&green, green.screen).unwrap()).unwrap();
        let shown = render(&picture(Some(path.clone()), Fit::Contain, screen), screen);
        std::fs::write(&path, b"not a picture").unwrap();
        let broken = render(&picture(Some(path.clone()), Fit::Contain, screen), screen);
        std::fs::remove_file(&path).unwrap();

        let shown = shown.unwrap();
        let (bar, middle) = (pixel(&shown, 10, 50), pixel(&shown, 100, 50));
        assert!(bar[0] > 0.9 && bar[1] < 0.1, "{bar:?}");
        assert!(middle[1] > 0.9 && middle[0] < 0.1, "{middle:?}");
        assert!(broken.is_none());
    }

    /// `DESKTOP_PICTURE_OUT=<folder> cargo test real_desktop -- --ignored --nocapture`
    #[test]
    #[ignore = "reads this Mac's real desktop picture and saves copies"]
    fn real_desktop() {
        // SAFETY: not true, but the main thread only waits for this test, so nothing else uses AppKit.
        let mtm = unsafe { MainThreadMarker::new_unchecked() };
        let folder = std::env::var("DESKTOP_PICTURE_OUT").expect("set DESKTOP_PICTURE_OUT");
        // Apple's own dynamic picture, where this macOS has it.
        if let Some(source) =
            Source::open(Path::new("/System/Library/Desktop Pictures/Sonoma.heic"))
        {
            assert_eq!(source.frames(), Frames { light: 0, dark: 1 });
        }
        for (number, screen) in NSScreen::screens(mtm).iter().enumerate() {
            let at = Instant::now();
            let located = describe(&screen).unwrap();
            let first = at.elapsed();
            let at = Instant::now();
            describe(&screen).unwrap();
            println!(
                "screen {number}: lookup {first:?}, again {:?}",
                at.elapsed()
            );
            let at = Instant::now();
            let picture = crate::desktop_picture::identify(located).unwrap();
            println!("identify {:?}: {picture:?}", at.elapsed());
            for width in [1920.0, 1920.0, 960.0] {
                let out = output_size(picture.screen, width);
                let at = Instant::now();
                let jpeg = render(&picture, out).unwrap();
                println!("{out:?}: {} bytes in {:?}", jpeg.len(), at.elapsed());
                let name = format!("{folder}/screen{number}-{}.jpg", out.w);
                std::fs::write(name, jpeg).unwrap();
                assert_ne!(key(&picture, out), 0);
            }
        }
    }
}
