// Builds engine/si_engine.dll when the copy the Tauri shell loads is missing.
// The DLL is a build product, not source, so it is not committed; `npm run dev`
// and `npm run build` call this first to keep a fresh checkout usable.
//
// Usage: node scripts/ensure-engine.mjs [--force]
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dll = join(root, 'src-tauri', 'resources', 'si_engine.dll')
const force = process.argv.includes('--force')

if (!force && existsSync(dll)) {
  console.log('[engine] src-tauri/resources/si_engine.dll is present (pass --force to rebuild)')
} else {
  const result = spawnSync('cmd.exe', ['/c', join('scripts', 'build-engine.cmd')], {
    cwd: root,
    stdio: 'inherit',
  })

  process.exit(result.status ?? 1)
}
