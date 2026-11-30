//! Windows integration that is not engine work: the window backdrop and UAC.

use std::os::windows::ffi::OsStrExt;
use std::sync::RwLock;

use tauri::utils::config::WindowEffectsConfig;
use tauri::utils::WindowEffect;
use tauri::WebviewWindow;
use windows_sys::Win32::Foundation::HWND;
use windows_sys::Win32::UI::Shell::ShellExecuteW;
use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

/// Names of the backdrop in use, reported to the UI so it can adapt its colors.
const NONE: &str = "none";
const MICA: &str = "mica";
const ACRYLIC: &str = "acrylic";

static BACKDROP: RwLock<&'static str> = RwLock::new(NONE);

/// Applies the best backdrop the OS offers: Mica on Windows 11, Acrylic on
/// Windows 10, nothing on older releases. The webview becomes transparent, so
/// the UI's base color blends into the backdrop.
pub fn apply_backdrop(window: &WebviewWindow) {
    for (effect, name) in [(WindowEffect::Mica, MICA), (WindowEffect::Acrylic, ACRYLIC)] {
        let effects = WindowEffectsConfig {
            effects: vec![effect],
            ..Default::default()
        };

        if window.set_effects(effects).is_ok() {
            *BACKDROP.write().unwrap_or_else(|poisoned| poisoned.into_inner()) = name;
            return;
        }
    }
}

pub fn current_backdrop() -> &'static str {
    *BACKDROP.read().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Starts a new instance of this executable through UAC ("Run as administrator").
pub fn restart_elevated() -> Result<(), String> {
    let executable = std::env::current_exe().map_err(|error| error.to_string())?;
    let verb: Vec<u16> = "runas".encode_utf16().chain(std::iter::once(0)).collect();
    let file: Vec<u16> = executable.as_os_str().encode_wide().chain(std::iter::once(0)).collect();

    // SAFETY: both strings are NUL-terminated; the call only starts a process.
    let instance = unsafe {
        ShellExecuteW(
            HWND::default(),
            verb.as_ptr(),
            file.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };

    // ShellExecuteW reports failures as a value of 32 or below (e.g. the user
    // cancelled the UAC prompt); a launched process gets a greater one.
    if instance as isize <= 32 {
        return Err(format!("runas failed with code {}", instance as isize));
    }

    Ok(())
}
