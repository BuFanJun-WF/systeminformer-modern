import { invoke } from '@tauri-apps/api/core'

import type {
  ActionResult,
  Connection,
  EngineErrorDocument,
  EngineInfo,
  ProcessDetails,
  ProcessModule,
  ProcessSnapshot,
  ProcessThread,
  Service,
  ServiceDetails,
  SystemSummary,
} from './types'
import { mockInvoke } from './mock'

/** True inside the Tauri webview; false in a plain browser (mock data is used). */
export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/**
 * Calls a query command. The shell returns the engine's JSON as raw bytes,
 * which are parsed here once; an engine error document becomes an ApiError.
 */
async function query<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  let document: unknown

  try {
    if (isTauri) {
      const bytes = await invoke<ArrayBuffer>(command, args)
      document = JSON.parse(new TextDecoder().decode(bytes))
    } else {
      document = await mockInvoke(command, args)
    }
  } catch (error) {
    // Errors thrown by the shell (e.g. "si_engine.dll was not found") are strings.
    throw new ApiError(String(error))
  }

  if (document && typeof document === 'object' && 'error' in document) {
    const { code, message } = (document as EngineErrorDocument).error
    throw new ApiError(message, code)
  }

  return document as T
}

async function action(command: string, args: Record<string, unknown>): Promise<ActionResult> {
  try {
    if (isTauri) {
      return await invoke<ActionResult>(command, args)
    }

    return (await mockInvoke(command, args)) as ActionResult
  } catch (error) {
    return { ok: false, code: -1, message: String(error) }
  }
}

export const api = {
  info: () => query<EngineInfo>('engine_info'),
  // platform_info is answered by the shell itself (a struct, not engine JSON).
  platformInfo: async (): Promise<{ backdrop: string }> =>
    isTauri
      ? invoke<{ backdrop: string }>('platform_info')
      : ((await mockInvoke('platform_info')) as { backdrop: string }),
  systemSummary: () => query<SystemSummary>('system_summary'),
  processSnapshot: () => query<ProcessSnapshot>('process_snapshot'),
  processDetails: (pid: number) => query<ProcessDetails>('process_details', { pid }),
  processThreads: (pid: number) => query<ProcessThread[]>('process_threads', { pid }),
  processModules: (pid: number) => query<ProcessModule[]>('process_modules', { pid }),
  serviceSnapshot: () => query<{ services: Service[]; timestamp: number }>('service_snapshot'),
  serviceDetails: (name: string) => query<ServiceDetails>('service_details', { name }),
  networkSnapshot: () => query<{ connections: Connection[]; timestamp: number }>('network_snapshot'),

  processTerminate: (pid: number, tree = false) =>
    action('process_terminate', { pid, tree }),
  processSuspend: (pid: number) => action('process_suspend', { pid }),
  processResume: (pid: number) => action('process_resume', { pid }),
  processSetPriority: (pid: number, priority: number) =>
    action('process_set_priority', { pid, priority }),
  serviceControl: (name: string, actionId: number) =>
    action('service_control', { name, action: actionId }),
  networkClose: (connection: Pick<Connection, 'protocol' | 'localAddress' | 'localPort' | 'remoteAddress' | 'remotePort'>) =>
    action('network_close', { ...connection }),

  setTheme: (theme: 'system' | 'dark' | 'light') => invoke('set_theme', { theme }),
  restartElevated: () => invoke('restart_elevated'),
}

export type Api = typeof api
