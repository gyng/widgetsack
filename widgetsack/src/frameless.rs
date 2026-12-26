//! Keeps Windows from painting a title bar into the overlays.
//!
//! They have no frame, but for window management they keep the style of a window that has one. So when one is
//! activated, for example, Windows may still paint the frame. It stays in the picture behind the page, and
//! the page is transparent.

use tauri::Manager;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::{
    GetClientRect, GetWindowRect, WM_NCACTIVATE, WM_NCDESTROY, WM_NCPAINT,
};

const ID: usize = 1;

/// Before the window is first shown: a hidden one is not painted.
pub fn watch(webview: &tauri::Webview) {
    let window = webview.window();
    let _ = webview.app_handle().run_on_main_thread(move || {
        let Ok(hwnd) = window.hwnd() else { return };
        // SAFETY: on the window's own thread; `procedure` takes itself off when the window goes.
        if !unsafe { SetWindowSubclass(hwnd, Some(procedure), ID, 0) }.as_bool() {
            widgetsack_core::log::warn("overlay", "Windows may paint a frame on this window")
                .field("window", window.label())
                .emit();
        }
    });
}

/// Whether the page covers the whole window. Not in the windowed debug mode, which has a real frame.
fn frameless(hwnd: HWND) -> bool {
    let (mut inner, mut outer) = (RECT::default(), RECT::default());
    // SAFETY: both only write to the rectangle they are given.
    let known = unsafe {
        GetClientRect(hwnd, &mut inner).is_ok() && GetWindowRect(hwnd, &mut outer).is_ok()
    };
    known && inner.right == outer.right - outer.left && inner.bottom == outer.bottom - outer.top
}

unsafe extern "system" fn procedure(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _id: usize,
    _data: usize,
) -> LRESULT {
    // SAFETY: called by Windows with a live window, and handed on as it came.
    unsafe {
        match message {
            WM_NCPAINT if frameless(hwnd) => LRESULT(0),
            // -1 = activate it, but don't paint the title bar.
            WM_NCACTIVATE if frameless(hwnd) => DefSubclassProc(hwnd, message, wparam, LPARAM(-1)),
            WM_NCDESTROY => {
                let _ = RemoveWindowSubclass(hwnd, Some(procedure), ID);
                DefSubclassProc(hwnd, message, wparam, lparam)
            }
            _ => DefSubclassProc(hwnd, message, wparam, lparam),
        }
    }
}
