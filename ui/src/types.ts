/*
 * Mirrors the JSON documents si_engine produces. Field names and nullability
 * follow engine/src; see engine/include/si_engine.h for the semantics.
 */

export interface EngineInfo {
  abiVersion: number
  version: string
  elevated: boolean
  os: { major: number; minor: number; build: number; product: string }
  computer: string | null
  user: string | null
  cpu: { name: string | null; architecture: string; logicalProcessors: number }
  pageSize: number
  physicalMemoryBytes: number
}

export interface SystemSummary {
  timestamp: number
  intervalMs: number
  cpu: {
    /** Fractions of all logical processors; null until a second sample exists. */
    usage: number | null
    kernel: number | null
    user: number | null
    cores: { usage: number | null; kernel: number | null; user: number | null }[]
  }
  memory: {
    total: number
    available: number
    committed: number
    commitLimit: number
    cached: number
    pagedPool: number
    nonPagedPool: number
  }
  io: {
    readBytesPerSecond: number | null
    writeBytesPerSecond: number | null
    otherBytesPerSecond: number | null
  }
  uptimeSeconds: number
  processes: number
  threads: number
  handles: number
}

export interface Process {
  pid: number
  parentId: number
  name: string
  path: string | null
  user: string | null
  integrity: number | null
  elevated: boolean | null
  appContainer: boolean | null
  wow64: boolean | null
  protected: boolean | null
  /** 0 idle .. 5 realtime, see PRIORITIES. */
  priority: number
  basePriority: number
  sessionId: number
  threads: number
  handles: number
  /** Cores in use (1.0 = one full core); can exceed 1. Null on first sight. */
  cpu: number | null
  ioReadBytesPerSecond: number | null
  ioWriteBytesPerSecond: number | null
  cpuSeconds: number
  privateBytes: number
  workingSetBytes: number
  privateWorkingSetBytes: number
  peakWorkingSetBytes: number
  virtualBytes: number
  /** Unix milliseconds, null for the idle and system processes. */
  startTime: number | null
}

export interface ProcessSnapshot {
  processes: Process[]
  timestamp: number
  intervalMs: number
}

export interface ProcessDetails {
  pid: number
  name: string
  path: string | null
  user: string | null
  integrity: number | null
  elevated: boolean | null
  appContainer: boolean | null
  wow64: boolean | null
  protected: boolean | null
  sid: string | null
  commandLine: string | null
  packageFullName: string | null
  parentId: number
  priority: number
  basePriority: number
  sessionId: number
  threads: number
  handles: number
  startTime: number | null
  kernelSeconds: number
  userSeconds: number
  readBytes: number
  writeBytes: number
  otherBytes: number
  privateBytes: number
  workingSetBytes: number
  privateWorkingSetBytes: number
  peakWorkingSetBytes: number
  virtualBytes: number
  file: {
    companyName: string | null
    fileDescription: string | null
    fileVersion: string | null
    productName: string | null
  } | null
}

export interface ProcessThread {
  tid: number
  kernelSeconds: number
  userSeconds: number
  createTime: number | null
  basePriority: number
  priority: number
  contextSwitches: number
  state: number
  waitReason: number
  startAddress: string
}

export interface ProcessModule {
  name: string
  fileName: string | null
  baseAddress: string
  size: number
  loadCount: number
  type: number
}

export interface Service {
  name: string
  displayName: string
  processId: number
  /** SERVICE_STATUS: 1 stopped .. 7 paused, see SERVICE_STATES. */
  state: number
  type: number
  acceptedControls: number
  exitCode: number
  startType: number | null
  binaryPath: string | null
  account: string | null
  group: string | null
}

export interface ServiceDetails {
  name: string
  displayName: string | null
  description: string | null
  delayedAutoStart: boolean | null
  dependencies: string[]
  binaryPath: string | null
  startType: number | null
  errorControl: number | null
  account: string | null
  group: string | null
}

export interface Connection {
  protocol: 'tcp' | 'udp'
  family: 4 | 6
  localAddress: string
  localPort: number
  remoteAddress: string | null
  remotePort: number
  /** MIB_TCP_STATE for TCP, 0 for UDP. */
  state: number
  processId: number
}

export interface ActionResult {
  ok: boolean
  /** Win32 error code, 0 on success. */
  code: number
  message: string | null
}

/** Every engine function reports failures as this document instead of data. */
export interface EngineErrorDocument {
  error: { code: number; message: string }
}

/** Engine enums, in the order the UI offers them. */
export const PRIORITIES = [0, 1, 2, 3, 4, 5] as const
export const SERVICE_ACTIONS = { start: 0, stop: 1, restart: 2, pause: 3, continue: 4, delete: 5 } as const

/** SERVICE_ACCEPT_STOP / PAUSE_CONTINUE bits of `acceptedControls`. */
export const SERVICE_ACCEPT_STOP = 0x1
export const SERVICE_ACCEPT_PAUSE_CONTINUE = 0x20
/** SERVICE_WIN32_OWN_PROCESS | SERVICE_WIN32_SHARE_PROCESS (user-mode services). */
export const SERVICE_TYPE_WIN32 = 0x10 | 0x20
export const SERVICE_STATE_RUNNING = 4
export const SERVICE_STATE_STOPPED = 1
export const SERVICE_STATE_PAUSED = 7
export const TCP_STATE_LISTEN = 2
