fn main() {
    // Copies the window icon and embedded manifest into the executable.
    // si_engine.dll is not linked: it is loaded at runtime (see engine.rs).
    tauri_build::build()
}
