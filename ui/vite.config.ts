import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// Tauri expects a fixed port and a localhost dev server (it is served to the
// webview over http://localhost:9420, see src-tauri/tauri.conf.json).
// 1420 (the Tauri default) sits in a port range Windows reserves on some machines.
export default defineConfig({
  plugins: [react(), tailwindcss()],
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
