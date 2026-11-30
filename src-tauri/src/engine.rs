//! Runtime bindings to si_engine.dll.
//!
//! The engine is a C DLL built from `engine/` against System Informer's phlib;
//! its ABI is documented in `engine/include/si_engine.h`. It is loaded with
//! `libloading` instead of being linked, so the shell still starts when the DLL
//! is missing and can say so instead of failing to launch.
//!
//! Every engine function returns a UTF-8 JSON document in memory owned by the
//! engine. [`Engine`] copies it into a `String` and releases the original, so
//! nothing on the Rust side has to reason about engine-owned memory.

use std::ffi::{c_char, c_void, CStr};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use libloading::Library;
use libloading::os::windows::Library as OsLibrary;
use serde::{Serialize, Serializer};

/// ABI version these bindings were written against (SIE_ABI_VERSION in si_engine.h).
const EXPECTED_ABI: u32 = 1;

type NoArg = unsafe extern "C" fn() -> *mut c_char;
type PidArg = unsafe extern "C" fn(u32) -> *mut c_char;
type NameArg = unsafe extern "C" fn(*const u16) -> *mut c_char;
type CodeArg = unsafe extern "C" fn(i32) -> *mut c_char;

/// Result of an engine action: `code` is a Win32 error code, 0 on success.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct ActionResult {
    pub ok: bool,
    pub code: i32,
    pub message: Option<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum EngineError {
    #[error("si_engine.dll was not found. Build it with scripts\\build-engine.cmd. Looked in:\n  {0}")]
    NotFound(String),
    #[error("failed to load si_engine.dll: {0}")]
    Load(#[from] libloading::Error),
    #[error("si_engine.dll ABI mismatch: these bindings expect {expected}, the DLL reports {actual}")]
    AbiMismatch { expected: u32, actual: u32 },
    #[error("si_engine.dll returned no data")]
    NullResponse,
    #[error("invalid argument: {0}")]
    InvalidArgument(&'static str),
    #[error("an engine call panicked")]
    Panic,
}

// Errors cross the IPC boundary as their message; the UI shows it as is.
impl Serialize for EngineError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

/// Shared by all commands. Holds the loading error instead of panicking when the
/// DLL is missing, so every command can report it.
#[derive(Clone)]
pub struct EngineState {
    engine: Result<Arc<Engine>, String>,
}

impl std::fmt::Debug for EngineState {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("EngineState")
            .field("loaded", &self.engine.is_ok())
            .finish()
    }
}

impl EngineState {
    pub fn new(engine: Result<Engine, EngineError>) -> Self {
        Self {
            engine: engine.map(Arc::new).map_err(|error| error.to_string()),
        }
    }

    pub fn get(&self) -> Result<Arc<Engine>, EngineError> {
        self.engine.clone().map_err(|_| EngineError::NotFound(String::new()))
    }
}

/// A loaded engine: a set of typed pointers into si_engine.dll. Cheap to share
/// behind an `Arc`; calls may run from any thread (the engine serializes itself).
pub struct Engine {
    free: unsafe extern "C" fn(*mut c_void),
    abi_version: unsafe extern "C" fn() -> u32,
    library_info: NoArg,
    system_summary: NoArg,
    process_snapshot: NoArg,
    process_details: PidArg,
    process_threads: PidArg,
    process_modules: PidArg,
    process_terminate: unsafe extern "C" fn(u32, i32) -> i32,
    process_suspend: unsafe extern "C" fn(u32) -> i32,
    process_resume: unsafe extern "C" fn(u32) -> i32,
    process_set_priority: unsafe extern "C" fn(u32, i32) -> i32,
    service_snapshot: NoArg,
    service_details: NameArg,
    service_control: unsafe extern "C" fn(*const u16, i32) -> i32,
    network_snapshot: NoArg,
    network_close: unsafe extern "C" fn(*const u16, *const u16, u16, *const u16, u16) -> i32,
    status_message: CodeArg,
    // Held only for its Drop: the function pointers above point into it, so it
    // is declared last and dropped last.
    _library: Library,
}

impl std::fmt::Debug for Engine {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        // SAFETY: sie_abi_version takes no arguments and only returns a constant.
        let abi = unsafe { (self.abi_version)() };

        formatter
            .debug_struct("Engine")
            .field("abi", &abi)
            .finish_non_exhaustive()
    }
}

/// Places si_engine.dll is looked for, in order.
pub fn candidate_paths() -> Vec<PathBuf> {
    let mut paths = Vec::new();

    if let Some(path) = std::env::var_os("SI_ENGINE_DLL") {
        paths.push(PathBuf::from(path));
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(directory) = exe.parent() {
            paths.push(directory.join("si_engine.dll"));
            paths.push(directory.join("resources").join("si_engine.dll"));
        }
    }

    // A source checkout: build-engine.cmd drops the DLL next to this crate.
    paths.push(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("si_engine.dll"),
    );

    paths
}

impl Engine {
    /// Loads the first si_engine.dll found by [`candidate_paths`].
    pub fn load() -> Result<Self, EngineError> {
        let mut missing = Vec::new();

        for path in candidate_paths() {
            match Self::load_from(&path) {
                Ok(engine) => return Ok(engine),
                // Keep looking; only a DLL that exists but fails to load is final.
                Err(EngineError::NotFound(_)) => missing.push(path.display().to_string()),
                Err(error) => return Err(error),
            }
        }

        Err(EngineError::NotFound(missing.join("\n  ")))
    }

    pub fn load_from(path: &Path) -> Result<Self, EngineError> {
        if !path.is_file() {
            return Err(EngineError::NotFound(path.display().to_string()));
        }

        // The engine only depends on Windows system DLLs; restricting the
        // search to System32 and the DLL's own directory keeps other copies of
        // e.g. winhttp.dll from being loaded from the PATH.
        const LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR: u32 = 0x0000_0100;
        const LOAD_LIBRARY_SEARCH_SYSTEM32: u32 = 0x0000_0800;

        let os_library = unsafe {
            OsLibrary::load_with_flags(
                path,
                LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32,
            )
        }?;
        let library = Library::from(os_library);

        // SAFETY: each symbol is exported by si_engine.dll with the type it is
        // read as here; see engine/include/si_engine.h.
        unsafe {
            let engine = Engine {
                free: *library.get(b"sie_free\0")?,
                abi_version: *library.get(b"sie_abi_version\0")?,
                library_info: *library.get(b"sie_library_info\0")?,
                system_summary: *library.get(b"sie_system_summary\0")?,
                process_snapshot: *library.get(b"sie_process_snapshot\0")?,
                process_details: *library.get(b"sie_process_details\0")?,
                process_threads: *library.get(b"sie_process_threads\0")?,
                process_modules: *library.get(b"sie_process_modules\0")?,
                process_terminate: *library.get(b"sie_process_terminate\0")?,
                process_suspend: *library.get(b"sie_process_suspend\0")?,
                process_resume: *library.get(b"sie_process_resume\0")?,
                process_set_priority: *library.get(b"sie_process_set_priority\0")?,
                service_snapshot: *library.get(b"sie_service_snapshot\0")?,
                service_details: *library.get(b"sie_service_details\0")?,
                service_control: *library.get(b"sie_service_control\0")?,
                network_snapshot: *library.get(b"sie_network_snapshot\0")?,
                network_close: *library.get(b"sie_network_close\0")?,
                status_message: *library.get(b"sie_status_message\0")?,
                _library: library,
            };

            let actual = (engine.abi_version)();

            if actual != EXPECTED_ABI {
                return Err(EngineError::AbiMismatch {
                    expected: EXPECTED_ABI,
                    actual,
                });
            }

            Ok(engine)
        }
    }

    /// Copies an engine-owned document into a String and releases the original.
    fn take(&self, pointer: *mut c_char) -> Result<String, EngineError> {
        if pointer.is_null() {
            return Err(EngineError::NullResponse);
        }

        // SAFETY: the engine returns a NUL-terminated string that stays valid
        // until sie_free is called, exactly once, below.
        let text = unsafe { CStr::from_ptr(pointer).to_string_lossy().into_owned() };
        unsafe { (self.free)(pointer.cast::<c_void>()) };

        Ok(text)
    }

    // SAFETY on the calls below: the engine serializes its own state, and every
    // pointer it hands out is passed to `take` exactly once.

    fn query(&self, function: NoArg) -> Result<String, EngineError> {
        self.take(unsafe { function() })
    }

    fn query_pid(&self, function: PidArg, pid: u32) -> Result<String, EngineError> {
        self.take(unsafe { function(pid) })
    }

    fn query_name(&self, function: NameArg, name: &str) -> Result<String, EngineError> {
        let wide = wide_string(name)?;
        self.take(unsafe { function(wide.as_ptr()) })
    }

    fn action(&self, code: i32) -> ActionResult {
        if code == 0 {
            return ActionResult {
                ok: true,
                code,
                message: None,
            };
        }

        // The engine formats the message in the user's Windows display language.
        let message = self
            .take(unsafe { (self.status_message)(code) })
            .ok()
            .and_then(|json| serde_json::from_str::<serde_json::Value>(&json).ok())
            .and_then(|value| value["message"].as_str().map(str::to_owned));

        ActionResult {
            ok: false,
            code,
            message,
        }
    }

    pub fn library_info(&self) -> Result<String, EngineError> {
        self.query(self.library_info)
    }

    pub fn system_summary(&self) -> Result<String, EngineError> {
        self.query(self.system_summary)
    }

    pub fn process_snapshot(&self) -> Result<String, EngineError> {
        self.query(self.process_snapshot)
    }

    pub fn process_details(&self, pid: u32) -> Result<String, EngineError> {
        self.query_pid(self.process_details, pid)
    }

    pub fn process_threads(&self, pid: u32) -> Result<String, EngineError> {
        self.query_pid(self.process_threads, pid)
    }

    pub fn process_modules(&self, pid: u32) -> Result<String, EngineError> {
        self.query_pid(self.process_modules, pid)
    }

    pub fn process_terminate(&self, pid: u32, tree: bool) -> ActionResult {
        self.action(unsafe { (self.process_terminate)(pid, tree as i32) })
    }

    pub fn process_suspend(&self, pid: u32) -> ActionResult {
        self.action(unsafe { (self.process_suspend)(pid) })
    }

    pub fn process_resume(&self, pid: u32) -> ActionResult {
        self.action(unsafe { (self.process_resume)(pid) })
    }

    pub fn process_set_priority(&self, pid: u32, priority: i32) -> ActionResult {
        self.action(unsafe { (self.process_set_priority)(pid, priority) })
    }

    pub fn service_snapshot(&self) -> Result<String, EngineError> {
        self.query(self.service_snapshot)
    }

    pub fn service_details(&self, name: &str) -> Result<String, EngineError> {
        self.query_name(self.service_details, name)
    }

    pub fn service_control(&self, name: &str, action: i32) -> Result<ActionResult, EngineError> {
        let wide = wide_string(name)?;
        // SAFETY: `wide` is NUL-terminated and outlives the call.
        Ok(self.action(unsafe { (self.service_control)(wide.as_ptr(), action) }))
    }

    pub fn network_snapshot(&self) -> Result<String, EngineError> {
        self.query(self.network_snapshot)
    }

    pub fn network_close(
        &self,
        protocol: &str,
        local_address: &str,
        local_port: u16,
        remote_address: &str,
        remote_port: u16,
    ) -> Result<ActionResult, EngineError> {
        let protocol = wide_string(protocol)?;
        let local = wide_string(local_address)?;
        let remote = wide_string(remote_address)?;
        // SAFETY: all three strings are NUL-terminated and outlive the call.
        let code = unsafe {
            (self.network_close)(
                protocol.as_ptr(),
                local.as_ptr(),
                local_port,
                remote.as_ptr(),
                remote_port,
            )
        };

        Ok(self.action(code))
    }
}

/// NUL-terminated UTF-16 for an engine `const wchar_t *` parameter.
fn wide_string(value: &str) -> Result<Vec<u16>, EngineError> {
    if value.contains('\0') {
        return Err(EngineError::InvalidArgument("string contains NUL"));
    }

    Ok(value.encode_utf16().chain(std::iter::once(0)).collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    /// The integration tests below need a built engine; without it they pass
    /// with a note so `cargo test` still works on a fresh checkout.
    fn engine() -> Option<Engine> {
        match Engine::load() {
            Ok(engine) => Some(engine),
            Err(error) => {
                eprintln!("skipping engine tests: {error}");
                None
            }
        }
    }

    #[test]
    fn candidate_paths_include_the_checkout_copy() {
        assert!(candidate_paths()
            .iter()
            .any(|path| path.ends_with("resources/si_engine.dll")));
    }

    #[test]
    fn missing_dll_is_reported_not_a_panic() {
        let error = Engine::load_from(Path::new(r"Z:\does\not\exist\si_engine.dll")).unwrap_err();
        assert!(matches!(error, EngineError::NotFound(_)));
    }

    #[test]
    fn wide_strings_are_terminated_and_reject_nul() {
        assert_eq!(wide_string("a\u{4e2d}").unwrap(), vec![0x61, 0x4e2d, 0]);
        assert!(wide_string("a\0b").is_err());
    }

    #[test]
    fn library_info_describes_the_host() {
        let Some(engine) = engine() else { return };
        let info: Value = serde_json::from_str(&engine.library_info().unwrap()).unwrap();

        assert_eq!(info["abiVersion"], EXPECTED_ABI);
        assert!(info["elevated"].is_boolean());
        assert!(info["os"]["build"].as_u64().unwrap() >= 10_000);
        assert!(info["cpu"]["logicalProcessors"].as_u64().unwrap() >= 1);
        assert!(info["physicalMemoryBytes"].as_u64().unwrap() > 0);
    }

    #[test]
    fn system_summary_has_cpu_and_memory() {
        let Some(engine) = engine() else { return };
        engine.system_summary().unwrap(); // first call only stores a baseline
        std::thread::sleep(std::time::Duration::from_millis(1100));
        let summary: Value = serde_json::from_str(&engine.system_summary().unwrap()).unwrap();

        assert!(summary["cpu"]["usage"].as_f64().unwrap() >= 0.0);
        assert!(summary["memory"]["total"].as_u64().unwrap() > 0);
        assert!(summary["memory"]["available"].as_u64().unwrap() > 0);
        assert!(summary["uptimeSeconds"].as_u64().unwrap() > 0);
    }

    #[test]
    fn process_snapshot_lists_the_system_process() {
        let Some(engine) = engine() else { return };
        let snapshot: Value = serde_json::from_str(&engine.process_snapshot().unwrap()).unwrap();
        let processes = snapshot["processes"].as_array().unwrap();

        assert!(processes.len() > 4);
        let system = processes
            .iter()
            .find(|process| process["pid"] == 4)
            .expect("pid 4 is always present");
        assert_eq!(system["name"], "System");
        assert!(system["threads"].as_u64().unwrap() > 0);
    }

    #[test]
    fn process_queries_return_json() {
        let Some(engine) = engine() else { return };

        for json in [
            engine.process_details(4).unwrap(),
            engine.process_threads(4).unwrap(),
            engine.process_modules(std::process::id()).unwrap(),
        ] {
            assert!(serde_json::from_str::<Value>(&json).is_ok(), "{json}");
        }
    }

    /// The snapshot reuses its record arrays from one call to the next. A bug
    /// there once freed an array that was still about to be reused, which only
    /// showed as a crash after several calls: so keep calling.
    #[test]
    fn repeated_snapshots_stay_consistent() {
        let Some(engine) = engine() else { return };
        let mut counts = Vec::new();

        for _ in 0..40 {
            let json = engine.process_snapshot().unwrap();
            let snapshot: Value = serde_json::from_str(&json).unwrap();
            let processes = snapshot["processes"]
                .as_array()
                .unwrap_or_else(|| panic!("not a process snapshot: {json}"));
            counts.push(processes.len());
            std::thread::sleep(std::time::Duration::from_millis(25));
        }

        let min = counts.iter().min().unwrap();
        let max = counts.iter().max().unwrap();

        assert!(max - min < 200, "process counts jumped: {counts:?}");
    }

    /// The engine serializes its state; concurrent callers must each get a
    /// complete snapshot. (A stale read before the engine lock once made
    /// concurrent callers fail with "not enough memory".)
    #[test]
    fn concurrent_snapshots_are_all_complete() {
        let Some(engine) = engine() else { return };
        let engine = Arc::new(engine);
        let workers: Vec<_> = (0..4)
            .map(|_| {
                let engine = engine.clone();
                std::thread::spawn(move || {
                    let mut failures = 0;

                    for _ in 0..25 {
                        let json = engine.process_snapshot().unwrap();
                        let document: Value = serde_json::from_str(&json).unwrap();

                        if !document["processes"].is_array() || document["error"].is_object() {
                            failures += 1;
                        }
                    }

                    failures
                })
            })
            .collect();

        let failures: usize = workers.into_iter().map(|worker| worker.join().unwrap()).sum();

        assert_eq!(failures, 0);
    }

    #[test]
    fn invalid_actions_fail_without_side_effects() {
        let Some(engine) = engine() else { return };

        // ERROR_INVALID_PARAMETER: the priority class does not exist, nothing is changed.
        assert_eq!(engine.process_set_priority(4, 99).code, 87);
        // ERROR_FILE_NOT_FOUND: no service carries this name.
        assert_eq!(engine.service_control("si-no-such-service", 0).unwrap().code, 2);
        // ERROR_NOT_SUPPORTED: UDP endpoints cannot be closed.
        assert_eq!(engine.network_close("udp", "0.0.0.0", 53, "", 0).unwrap().code, 50);
        assert!(engine.service_control("bad\0name", 0).is_err());
    }
}
