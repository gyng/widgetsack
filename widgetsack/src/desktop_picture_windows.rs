//! Windows edge of desktop_picture.rs: IDesktopWallpaper names the picture and WIC reads it. All
//! `unsafe` for it lives here.
//!
//! IDesktopWallpaper knows each monitor's picture, including the one a slideshow is on, and names none
//! for a plain colour. Programs that draw their own wallpaper (Wallpaper Engine) are invisible to it:
//! it goes on naming the picture underneath.

use std::ffi::{OsStr, OsString};
use std::os::windows::ffi::{OsStrExt, OsStringExt};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;

use tauri::WebviewWindow;
use tokio::sync::Notify;
use windows::Win32::Foundation::{COLORREF, GENERIC_READ, RECT};
use windows::Win32::Graphics::Gdi::{COLOR_DESKTOP, GetSysColor};
use windows::Win32::Graphics::Imaging::{
    CLSID_WICImagingFactory, GUID_ContainerFormatJpeg, GUID_WICPixelFormat24bppBGR,
    GUID_WICPixelFormat32bppPBGRA, IWICBitmapFrameDecode, IWICBitmapSource, IWICImagingFactory,
    WICBitmapCacheOnLoad, WICBitmapDitherTypeNone, WICBitmapEncoderNoCache,
    WICBitmapInterpolationModeFant, WICBitmapPaletteTypeCustom, WICBitmapTransformFlipHorizontal,
    WICBitmapTransformOptions, WICBitmapTransformRotate0, WICBitmapTransformRotate90,
    WICBitmapTransformRotate180, WICBitmapTransformRotate270, WICDecodeMetadataCacheOnDemand,
    WICRect,
};
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
use windows::Win32::System::Com::{
    CLSCTX_ALL, CoCreateInstance, CoTaskMemFree, IStream, STREAM_SEEK_END, STREAM_SEEK_SET,
};
use windows::Win32::UI::Shell::{
    DESKTOP_WALLPAPER_POSITION, DWPOS_CENTER, DWPOS_FIT, DWPOS_SPAN, DWPOS_STRETCH, DWPOS_TILE,
    DesktopWallpaper, IDesktopWallpaper, SHCreateMemStream,
};
use windows::Win32::UI::WindowsAndMessaging::{
    SPI_GETDESKWALLPAPER, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS, SystemParametersInfoW,
};
use windows::core::{Interface, PCWSTR, PWSTR, Result, w};

use crate::audio::ensure_com_mta;
use crate::desktop_picture::{Area, At, Fit, Located, Picture, Pixels, Size, place};

// --- What the desktop shows ----------------------------------------------------------------------

/// The picture on the monitor `at`, or on `window`'s. The shell is asked off the UI thread.
pub async fn locate(window: &WebviewWindow, at: At) -> Option<Located> {
    let monitor = match at {
        Some(at) => window
            .available_monitors()
            .ok()?
            .into_iter()
            .find(|monitor| (monitor.position().x, monitor.position().y) == at)?,
        None => window
            .current_monitor()
            .ok()
            .flatten()
            .or_else(|| window.primary_monitor().ok().flatten())?,
    };
    let (at, size) = (*monitor.position(), *monitor.size());
    let screen = Area {
        x: at.x,
        y: at.y,
        w: size.width,
        h: size.height,
    };
    tokio::task::spawn_blocking(move || {
        ensure_com_mta();
        // SAFETY: COM is up on this thread.
        unsafe { ask_shell(screen) }.unwrap_or_else(|_| ask_system(screen))
    })
    .await
    .ok()
}

/// SAFETY: COM must be initialised on this thread.
unsafe fn ask_shell(screen: Area) -> Result<Located> {
    // SAFETY: plain COM calls; every returned string is freed by `take`.
    unsafe {
        let shell: IDesktopWallpaper = CoCreateInstance(&DesktopWallpaper, None, CLSCTX_ALL)?;
        let mut monitors = Vec::new();
        for index in 0..shell.GetMonitorDevicePathCount()? {
            let id = wide(&take(shell.GetMonitorDevicePathAt(index)?));
            // Monitors that were attached earlier are listed too, but have no rectangle.
            if let Ok(rect) = shell.GetMonitorRECT(PCWSTR(id.as_ptr())) {
                monitors.push((id, rect));
            }
        }
        let own = monitors
            .iter()
            .find(|(_, rect)| (rect.left, rect.top) == (screen.x, screen.y));
        let id = own.map_or(PCWSTR::null(), |(id, _)| PCWSTR(id.as_ptr()));
        let path = take(shell.GetWallpaper(id)?);
        let position = shell.GetPosition()?;
        let rects: Vec<RECT> = monitors.iter().map(|(_, rect)| *rect).collect();
        Ok(Located {
            path: (!path.is_empty()).then(|| PathBuf::from(path)),
            fit: fit(position),
            fill: rgb(shell.GetBackgroundColor()?),
            screen: Size {
                w: screen.w,
                h: screen.h,
            },
            area: area(screen, position == DWPOS_SPAN, &rects),
        })
    }
}

/// When the shell doesn't answer: one picture for all monitors, without its position.
fn ask_system(screen: Area) -> Located {
    let mut buffer = [0u16; 1024];
    // SAFETY: the buffer is valid for the length passed, in characters.
    let found = unsafe {
        SystemParametersInfoW(
            SPI_GETDESKWALLPAPER,
            buffer.len() as u32,
            Some(buffer.as_mut_ptr().cast()),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        )
    };
    let len = buffer.iter().position(|c| *c == 0).unwrap_or(0);
    Located {
        path: (found.is_ok() && len > 0).then(|| OsString::from_wide(&buffer[..len]).into()),
        fit: Fit::Fill,
        // SAFETY: takes and returns plain values.
        fill: rgb(COLORREF(unsafe { GetSysColor(COLOR_DESKTOP) })),
        screen: Size {
            w: screen.w,
            h: screen.h,
        },
        area: area(screen, false, &[]),
    }
}

/// Copy a string the shell allocated, and free it.
///
/// SAFETY: `text` must come from a COM call that hands over ownership.
unsafe fn take(text: PWSTR) -> OsString {
    if text.is_null() {
        return OsString::new();
    }
    // SAFETY: null-terminated and ours, per the contract above.
    unsafe {
        let copy = OsString::from_wide(text.as_wide());
        CoTaskMemFree(Some(text.0.cast()));
        copy
    }
}

fn wide(text: &OsStr) -> Vec<u16> {
    text.encode_wide().chain([0]).collect()
}

/// PURE SEAM: what the picture covers, relative to this monitor.
fn area(screen: Area, spans: bool, monitors: &[RECT]) -> Area {
    let bounds = monitors.iter().copied().reduce(|a, b| RECT {
        left: a.left.min(b.left),
        top: a.top.min(b.top),
        right: a.right.max(b.right),
        bottom: a.bottom.max(b.bottom),
    });
    match bounds {
        Some(all) if spans => Area {
            x: all.left - screen.x,
            y: all.top - screen.y,
            w: (all.right - all.left).max(0) as u32,
            h: (all.bottom - all.top).max(0) as u32,
        },
        _ => Area {
            x: 0,
            y: 0,
            ..screen
        },
    }
}

/// PURE SEAM. A spanning picture fills its (larger) area.
fn fit(position: DESKTOP_WALLPAPER_POSITION) -> Fit {
    match position {
        DWPOS_CENTER => Fit::Centre,
        DWPOS_TILE => Fit::Tile,
        DWPOS_STRETCH => Fit::Stretch,
        DWPOS_FIT => Fit::Contain,
        _ => Fit::Fill,
    }
}

/// PURE SEAM: 0x00BBGGRR.
fn rgb(colour: COLORREF) -> [u8; 3] {
    let [r, g, b, _] = colour.0.to_le_bytes();
    [r, g, b]
}

/// Windows has no dynamic pictures.
pub fn frame(_path: &Path, _modified: Option<SystemTime>) -> usize {
    0
}

/// Nothing to observe: the poll finds changes.
pub struct Observers;

pub fn observe(_wake: &Arc<Notify>) -> Observers {
    Observers
}

// --- Decoding ------------------------------------------------------------------------------------

/// Draw the desktop at `out` pixels and encode it as JPEG. `None` when the file can't be decoded.
pub fn render(picture: &Picture, out: Size) -> Option<Vec<u8>> {
    ensure_com_mta();
    // SAFETY: COM is up on this thread.
    unsafe { draw(picture, out) }.ok()
}

/// SAFETY: COM must be initialised on this thread.
unsafe fn draw(picture: &Picture, out: Size) -> Result<Vec<u8>> {
    let mut pixels = Pixels::new(out, picture.fill);
    // SAFETY: plain COM calls, with buffers of the size their stride and rectangle ask for.
    unsafe {
        let wic: IWICImagingFactory = CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_ALL)?;
        if let Some(file) = &picture.file {
            let path = wide(file.path.as_os_str());
            let frame = wic
                .CreateDecoderFromFilename(
                    PCWSTR(path.as_ptr()),
                    None,
                    GENERIC_READ,
                    WICDecodeMetadataCacheOnDemand,
                )?
                .GetFrame(0)?;
            draw_frame(&wic, &frame, picture, out, &mut pixels)?;
        }
        encode(&wic, &pixels.bgr, out)
    }
}

/// SAFETY: COM must be initialised on this thread.
unsafe fn draw_frame(
    wic: &IWICImagingFactory,
    frame: &IWICBitmapFrameDecode,
    picture: &Picture,
    out: Size,
    pixels: &mut Pixels,
) -> Result<()> {
    // SAFETY: as in `draw`.
    unsafe {
        let mut stored = Size { w: 0, h: 0 };
        frame.GetSize(&mut stored.w, &mut stored.h)?;
        let (turn, sideways) = upright(orientation(frame));
        let swap = |size: Size| {
            if sideways {
                Size {
                    w: size.h,
                    h: size.w,
                }
            } else {
                size
            }
        };
        let at = place(picture, swap(stored), out);
        let size = Size {
            w: (at.w.round() as u32).max(1),
            h: (at.h.round() as u32).max(1),
        };
        let (x, y) = (at.x.round() as i64, at.y.round() as i64);

        // Scale first, so that turning a photo upright only has to hold the small one.
        let scaler = wic.CreateBitmapScaler()?;
        let scaled = swap(size);
        scaler.Initialize(frame, scaled.w, scaled.h, WICBitmapInterpolationModeFant)?;
        let mut source: IWICBitmapSource = scaler.cast()?;
        if turn != WICBitmapTransformRotate0 {
            let turner = wic.CreateBitmapFlipRotator()?;
            let small = wic.CreateBitmapFromSource(&source, WICBitmapCacheOnLoad)?;
            turner.Initialize(&small, turn)?;
            source = turner.cast()?;
        }
        let converter = wic.CreateFormatConverter()?;
        converter.Initialize(
            &source,
            &GUID_WICPixelFormat32bppPBGRA,
            WICBitmapDitherTypeNone,
            None,
            0.0,
            WICBitmapPaletteTypeCustom,
        )?;

        // Copy only what shows: a small part of a large centred or spanning picture.
        let (left, width) = visible(x, size.w, out.w);
        let (top, height) = visible(y, size.h, out.h);
        if width == 0 || height == 0 {
            return Ok(());
        }
        let part = WICRect {
            X: left as i32,
            Y: top as i32,
            Width: width as i32,
            Height: height as i32,
        };
        let mut image = vec![0; width as usize * height as usize * 4];
        converter.CopyPixels(&part, width * 4, &mut image)?;
        let (x, y) = (x + i64::from(left), y + i64::from(top));
        let tiled = picture.fit == Fit::Tile;
        let repeat = |size: u32, out: u32| {
            let times = if tiled { out.div_ceil(size) } else { 1 };
            (0..times).map(move |n| i64::from(n) * i64::from(size))
        };
        for down in repeat(size.h, out.h) {
            for across in repeat(size.w, out.w) {
                pixels.draw(&image, width as usize, x + across, y + down);
            }
        }
        Ok(())
    }
}

/// PURE SEAM: the part of `size` pixels starting at `at` that falls inside `0..out`: where it starts
/// within them, and its length.
fn visible(at: i64, size: u32, out: u32) -> (u32, u32) {
    let start = (-at).clamp(0, i64::from(size));
    let end = (i64::from(out) - at).clamp(start, i64::from(size));
    (start as u32, (end - start) as u32)
}

/// The EXIF orientation of a photo, 1 when it has none.
///
/// SAFETY: COM must be initialised on this thread.
unsafe fn orientation(frame: &IWICBitmapFrameDecode) -> u16 {
    let mut value = PROPVARIANT::default();
    // SAFETY: `value` is a valid place for the result.
    let found = unsafe {
        frame
            .GetMetadataQueryReader()
            .and_then(|reader| reader.GetMetadataByName(w!("System.Photo.Orientation"), &mut value))
    };
    found.and_then(|()| u16::try_from(&value)).unwrap_or(1)
}

/// PURE SEAM: how to turn an EXIF orientation upright, and whether that swaps width and height. WIC
/// turns clockwise first and then flips.
fn upright(orientation: u16) -> (WICBitmapTransformOptions, bool) {
    let flip = WICBitmapTransformFlipHorizontal;
    let flipped = |turn: WICBitmapTransformOptions| WICBitmapTransformOptions(turn.0 | flip.0);
    match orientation {
        2 => (flip, false),
        3 => (WICBitmapTransformRotate180, false),
        4 => (flipped(WICBitmapTransformRotate180), false),
        5 => (flipped(WICBitmapTransformRotate90), true),
        6 => (WICBitmapTransformRotate90, true),
        7 => (flipped(WICBitmapTransformRotate270), true),
        8 => (WICBitmapTransformRotate270, true),
        _ => (WICBitmapTransformRotate0, false),
    }
}

/// SAFETY: COM must be initialised on this thread.
unsafe fn encode(wic: &IWICImagingFactory, bgr: &[u8], size: Size) -> Result<Vec<u8>> {
    // SAFETY: as in `draw`; `bgr` holds `size` pixels of three bytes.
    unsafe {
        let stream: IStream = SHCreateMemStream(None).ok_or_else(windows::core::Error::empty)?;
        let encoder = wic.CreateEncoder(&GUID_ContainerFormatJpeg, std::ptr::null())?;
        encoder.Initialize(&stream, WICBitmapEncoderNoCache)?;
        let mut frame = None;
        encoder.CreateNewFrame(&mut frame, std::ptr::null_mut())?;
        let frame = frame.ok_or_else(windows::core::Error::empty)?;
        frame.Initialize(None)?;
        frame.SetSize(size.w, size.h)?;
        let mut format = GUID_WICPixelFormat24bppBGR;
        frame.SetPixelFormat(&mut format)?;
        frame.WritePixels(size.h, size.w * 3, bgr)?;
        frame.Commit()?;
        encoder.Commit()?;

        let mut len = 0;
        stream.Seek(0, STREAM_SEEK_END, Some(&mut len))?;
        stream.Seek(0, STREAM_SEEK_SET, None)?;
        let mut jpeg = vec![0; len as usize];
        let mut read = 0;
        stream
            .Read(jpeg.as_mut_ptr().cast(), len as u32, Some(&mut read))
            .ok()?;
        jpeg.truncate(read as usize);
        Ok(jpeg)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SECOND: Area = Area {
        x: 1920,
        y: 0,
        w: 1280,
        h: 1024,
    };

    #[test]
    fn a_spanning_picture_covers_every_monitor() {
        let monitors = [
            RECT {
                left: 0,
                top: 0,
                right: 1920,
                bottom: 1080,
            },
            RECT {
                left: 1920,
                top: 0,
                right: 3200,
                bottom: 1024,
            },
        ];
        let all = area(SECOND, true, &monitors);
        assert_eq!((all.x, all.y, all.w, all.h), (-1920, 0, 3200, 1080));
        for own in [area(SECOND, false, &monitors), area(SECOND, true, &[])] {
            assert_eq!((own.x, own.y, own.w, own.h), (0, 0, 1280, 1024));
        }
    }

    #[test]
    fn reads_shell_values() {
        assert_eq!(rgb(COLORREF(0x0030_2010)), [0x10, 0x20, 0x30]);
        assert_eq!(fit(DWPOS_SPAN), Fit::Fill);
        assert_eq!(fit(DWPOS_FIT), Fit::Contain);
    }

    #[test]
    fn only_the_visible_part_is_copied() {
        assert_eq!(visible(-50, 200, 100), (50, 100));
        assert_eq!(visible(20, 50, 100), (0, 50));
        assert_eq!(visible(20, 500, 100), (0, 80));
        assert_eq!(visible(-300, 200, 100), (200, 0));
        assert_eq!(visible(300, 200, 100), (0, 0));
    }

    #[test]
    fn photos_are_turned_upright() {
        assert_eq!(upright(1), (WICBitmapTransformRotate0, false));
        assert_eq!(upright(6), (WICBitmapTransformRotate90, true));
        assert_eq!(upright(8), (WICBitmapTransformRotate270, true));
    }

    /// Needs no real picture: it draws one, saves it, and reads that back through WIC.
    #[test]
    fn draws_a_picture_over_the_fill_colour() {
        let screen = Area {
            x: 0,
            y: 0,
            w: 200,
            h: 100,
        };
        let picture = |path, fit, fill| {
            crate::desktop_picture::identify(Located {
                path,
                fit,
                fill,
                screen: Size { w: 200, h: 100 },
                area: screen,
            })
            .unwrap()
        };
        let green = picture(None, Fit::Fill, [0, 255, 0]);
        let jpeg = render(&green, Size { w: 50, h: 25 }).unwrap();
        assert_eq!(&jpeg[..3], &[0xFF, 0xD8, 0xFF]);

        let path = std::env::temp_dir().join(format!("desktop-{}.jpg", std::process::id()));
        std::fs::write(&path, jpeg).unwrap();
        let out = Size { w: 200, h: 100 };
        let centred = picture(Some(path.clone()), Fit::Centre, [255, 0, 0]);
        let mut pixels = Pixels::new(out, centred.fill);
        // SAFETY: `render` above initialised COM on this thread.
        unsafe {
            let wic: IWICImagingFactory =
                CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_ALL).unwrap();
            let name = wide(path.as_os_str());
            let frame = wic
                .CreateDecoderFromFilename(
                    PCWSTR(name.as_ptr()),
                    None,
                    GENERIC_READ,
                    WICDecodeMetadataCacheOnDemand,
                )
                .and_then(|decoder| decoder.GetFrame(0))
                .unwrap();
            draw_frame(&wic, &frame, &centred, out, &mut pixels).unwrap();
        }
        std::fs::remove_file(&path).unwrap();
        let at = |x: usize, y: usize| &pixels.bgr[(y * 200 + x) * 3..][..3];
        assert_eq!(at(5, 5), [0, 0, 255], "the fill");
        let middle = at(100, 50);
        assert!(middle[1] > 240 && middle[2] < 15, "{middle:?}");
    }
}
