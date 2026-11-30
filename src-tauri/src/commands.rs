//! Tauri commands: the IPC surface between the web UI and the engine.
//!
//! Query commands return the engine's JSON document as raw bytes, which the UI
//! parses once (no re-encoding through Tauri's serializer). Every command runs
//! its engine call on the blocking thread pool so the main thread never waits
//! on a snapshot or a service restart.

use serde::Serialize;
use tauri::ipc::Response;
use tauri::State;

use crate::platform;

use crate::engine::{ActionResult, Engine, EngineError, EngineState};

/// Runs `work` on the blocking thread pool with the loaded engine.
async fn run<T, F>(state: &State<'_, EngineState>, work: F) -> Result<T, EngineError>
where
    F: FnOnce(&Engine) -> Result<T, EngineError> + Send + 'static,
    T: Send + 'static,
{
    let engine = state.get()?;

    tauri::async_runtime::spawn_blocking(move || work(&engine))
        .await
        .map_err(|_| EngineError::Panic)?
}

fn raw(json: String) -> Response {
    Response::new(json.into_bytes())
}

#[tauri::command]
pub async fn engine_info(state: State<'_, EngineState>) -> Result<Response, EngineError> {
    run(&state, |engine| engine.library_info().map(raw)).await
}

#[tauri::command]
pub async fn system_summary(state: State<'_, EngineState>) -> Result<Response, EngineError> {
    run(&state, |engine| engine.system_summary().map(raw)).await
}

#[tauri::command]
pub async fn process_snapshot(state: State<'_, EngineState>) -> Result<Response, EngineError> {
    run(&state, |engine| engine.process_snapshot().map(raw)).await
}

#[tauri::command]
pub async fn process_details(
    state: State<'_, EngineState>,
    pid: u32,
) -> Result<Response, EngineError> {
    run(&state, move |engine| engine.process_details(pid).map(raw)).await
}

#[tauri::command]
pub async fn process_threads(
    state: State<'_, EngineState>,
    pid: u32,
) -> Result<Response, EngineError> {
    run(&state, move |engine| engine.process_threads(pid).map(raw)).await
}

#[tauri::command]
pub async fn process_modules(
    state: State<'_, EngineState>,
    pid: u32,
) -> Result<Response, EngineError> {
    run(&state, move |engine| engine.process_modules(pid).map(raw)).await
}

#[tauri::command]
pub async fn process_terminate(
    state: State<'_, EngineState>,
    pid: u32,
    tree: Option<bool>,
) -> Result<ActionResult, EngineError> {
    let tree = tree.unwrap_or(false);
    run(&state, move |engine| Ok(engine.process_terminate(pid, tree))).await
}

#[tauri::command]
pub async fn process_suspend(state: State<'_, EngineState>, pid: u32) -> Result<ActionResult, EngineError> {
    run(&state, move |engine| Ok(engine.process_suspend(pid))).await
}

#[tauri::command]
pub async fn process_resume(state: State<'_, EngineState>, pid: u32) -> Result<ActionResult, EngineError> {
    run(&state, move |engine| Ok(engine.process_resume(pid))).await
}

#[tauri::command]
pub async fn process_set_priority(
    state: State<'_, EngineState>,
    pid: u32,
    priority: i32,
) -> Result<ActionResult, EngineError> {
    run(&state, move |engine| Ok(engine.process_set_priority(pid, priority))).await
}

#[tauri::command]
pub async fn service_snapshot(state: State<'_, EngineState>) -> Result<Response, EngineError> {
    run(&state, |engine| engine.service_snapshot().map(raw)).await
}

#[tauri::command]
pub async fn service_details(
    state: State<'_, EngineState>,
    name: String,
) -> Result<Response, EngineError> {
    run(&state, move |engine| engine.service_details(&name).map(raw)).await
}

#[tauri::command]
pub async fn service_control(
    state: State<'_, EngineState>,
    name: String,
    action: i32,
) -> Result<ActionResult, EngineError> {
    run(&state, move |engine| engine.service_control(&name, action)).await
}

#[tauri::command]
pub async fn network_snapshot(state: State<'_, EngineState>) -> Result<Response, EngineError> {
    run(&state, |engine| engine.network_snapshot().map(raw)).await
}

#[tauri::command]
pub async fn network_close(
    state: State<'_, EngineState>,
    protocol: String,
    local_address: String,
    local_port: u16,
    remote_address: String,
    remote_port: u16,
) -> Result<ActionResult, EngineError> {
    run(&state, move |engine| {
        engine.network_close(&protocol, &local_address, local_port, &remote_address, remote_port)
    })
    .await
}

/// Window backdrop facts for the UI: whether a system backdrop effect is active.
#[derive(Clone, Debug, Serialize)]
pub struct PlatformInfo {
    pub backdrop: &'static str,
}

#[tauri::command]
pub fn platform_info() -> PlatformInfo {
    PlatformInfo {
        backdrop: crate::platform::current_backdrop(),
    }
}

/// "dark" | "light" | "system": the window theme drives the system backdrop.
#[tauri::command]
pub fn set_theme(window: tauri::WebviewWindow, theme: String) -> Result<(), String> {
    use tauri::Theme;

    let theme = match theme.as_str() {
        "dark" => Some(Theme::Dark),
        "light" => Some(Theme::Light),
        "system" => None,
        other => return Err(format!("unknown theme: {other}")),
    };

    window.set_theme(theme).map_err(|error| error.to_string())?;
    // Mica takes the window's theme only when the backdrop is applied after
    // the theme changed; without this the backdrop keeps its previous shade.
    platform::apply_backdrop(&window);

    Ok(())
}

/// Relaunches the app through UAC. Returns before the elevated instance appears;
/// the current instance then exits.
#[tauri::command]
pub fn restart_elevated(app: tauri::AppHandle) -> Result<(), String> {
    crate::platform::restart_elevated()?;
    app.exit(0);
    Ok(())
}
