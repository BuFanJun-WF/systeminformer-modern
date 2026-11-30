// Prevents an additional console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod engine;
mod platform;

use tauri::Manager;

fn main() {
    // Loading happens before the window exists so a missing engine can be
    // reported by every command instead of crashing on first use.
    let engine = engine::Engine::load();

    tauri::Builder::default()
        .manage(engine::EngineState::new(engine))
        .invoke_handler(tauri::generate_handler![
            commands::engine_info,
            commands::system_summary,
            commands::process_snapshot,
            commands::process_details,
            commands::process_threads,
            commands::process_modules,
            commands::process_terminate,
            commands::process_suspend,
            commands::process_resume,
            commands::process_set_priority,
            commands::service_snapshot,
            commands::service_details,
            commands::service_control,
            commands::network_snapshot,
            commands::network_close,
            commands::platform_info,
            commands::set_theme,
            commands::restart_elevated,
        ])
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                platform::apply_backdrop(&window);
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running the tauri application");
}
