//! A picture that the client drew for the menu bar or tray (client: menuBarImage.ts), as an icon.

use tauri::image::Image;

/// Of the data URL.
pub const MAX_IMAGE: usize = 200_000;
const MAX_IMAGE_SIDE: u32 = 256;
const PNG_URL: &str = "data:image/png;base64,";

pub fn decode(url: &str) -> Result<Image<'static>, String> {
    use base64::{Engine, engine::general_purpose::STANDARD};
    if url.len() > MAX_IMAGE {
        return Err("the icon is too large".into());
    }
    let data = url.strip_prefix(PNG_URL).ok_or("the icon is not a PNG")?;
    let bytes = STANDARD.decode(data).map_err(|e| e.to_string())?;
    let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
    decoder.set_transformations(png::Transformations::ALPHA | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().map_err(|e| e.to_string())?;
    if reader.info().width.max(reader.info().height) > MAX_IMAGE_SIDE {
        return Err("the icon is too large".into());
    }
    let mut pixels = vec![0; reader.output_buffer_size().ok_or("the icon is too large")?];
    let info = reader.next_frame(&mut pixels).map_err(|e| e.to_string())?;
    if info.color_type != png::ColorType::Rgba {
        return Err("the icon must be an RGBA PNG".into()); // what a browser canvas writes
    }
    pixels.truncate(info.buffer_size());
    Ok(Image::new_owned(pixels, info.width, info.height))
}

/// PURE SEAM: whether RGBA pixels are a one-colour shape, which the menu bar can draw in its own colour.
/// Mirrors `isGlyph` in client/src/lib/core/menuBar.ts.
#[cfg(any(target_os = "macos", test))]
pub fn is_glyph(pixels: &[u8]) -> bool {
    let (pixels, _) = pixels.as_chunks::<4>();
    let mut solid = pixels.iter().filter(|p| p[3] > 200);
    let Some(first) = solid.next() else {
        return false;
    };
    solid.all(|p| (0..3).all(|c| p[c].abs_diff(first[c]) <= 24)) && pixels.iter().any(|p| p[3] < 32)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_one_colour_shape_takes_the_menu_bars_colour() {
        let clear = [0, 0, 0, 0];
        let glyph = [clear, [10, 10, 10, 255], [20, 12, 9, 255], [200, 0, 0, 90]].concat();
        assert!(is_glyph(&glyph));
        assert!(!is_glyph(
            &[clear, [250, 0, 0, 255], [0, 0, 250, 255]].concat()
        ));
        assert!(!is_glyph(&[10, 10, 10, 255]));
        assert!(!is_glyph(&clear));
    }

    #[test]
    fn only_small_png_urls_are_read() {
        for bad in ["", "<svg/>", "data:image/png;base64,AAAA"] {
            assert!(decode(bad).is_err(), "{bad}");
        }
        assert!(decode(&format!("{PNG_URL}{}", "A".repeat(MAX_IMAGE))).is_err());
    }
}
