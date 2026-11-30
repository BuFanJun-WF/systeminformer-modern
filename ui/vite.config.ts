import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// The app version shown in the status bar comes from this package.json, which
// is kept in step with src-tauri/tauri.conf.json and Cargo.toml.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string
}

// Tauri expects a fixed port and a localhost dev server (it is served to the
// webview over http://localhost:9420, see src-tauri/tauri.conf.json).
// 1420 (the Tauri default) sits in a port range Windows reserves on some machines.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  clearScreen: false,
  server: {
    port: 9420,
    strictPort: true,
    host: 'localhost',
  },
  build: {
    target: ['es2022', 'chrome105', 'safari14'],
    minify: 'esbuild',
    sourcemap: false,
  },
})
