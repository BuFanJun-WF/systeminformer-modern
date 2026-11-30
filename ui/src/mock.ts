import type {
  ActionResult,
  Connection,
  EngineInfo,
  Process,
  ProcessDetails,
  ProcessModule,
  ProcessSnapshot,
  ProcessThread,
  Service,
  ServiceDetails,
  SystemSummary,
} from './types'

/*
 * A simulated engine for running the UI in a plain browser (npm run dev without
 * Tauri, UI tests, screenshots). It keeps state between calls so rates and
 * charts look alive, and answers the same commands as src-tauri/src/commands.rs.
 */

const NAMES = [
  'chrome.exe', 'msedge.exe', 'msedgewebview2.exe', 'Code.exe', 'explorer.exe', 'svchost.exe',
  'python.exe', 'node.exe', 'Discord.exe', 'steam.exe', 'SearchIndexer.exe', 'dwm.exe',
  'audiodg.exe', 'WeChat.exe', 'idea64.exe', 'rustc.exe', 'cargo.exe', 'Teams.exe',
  'Spotify.exe', 'si_engine_host.exe', 'firefox.exe', 'git.exe', 'cmd.exe', 'winlogon.exe',
  'csrss.exe', 'Registry', 'MemCompression', 'System', 'smartscreen.exe', 'RuntimeBroker.exe',
  'OneDrive.exe', 'photoshop.exe', 'ollama.exe', 'docker.exe', 'vmmem', 'spoolsv.exe',
]

const USERS = [null, 'DESKTOP\\FanWa', 'NT AUTHORITY\\SYSTEM', 'NT AUTHORITY\\LOCAL SERVICE', 'NT SERVICE\\W32Time']
const SERVICES = [
  ['W32Time', 'Windows Time'], ['Spooler', 'Print Spooler'], ['WSearch', 'Windows Search'],
  ['AudioSrv', 'Windows Audio'], ['BITS', 'Background Intelligent Transfer Service'],
  ['Dhcp', 'DHCP Client'], ['Dnscache', 'DNS Client'], ['EventLog', 'Windows Event Log'],
  ['FontCache', 'Windows Font Cache Service'], ['lanmanworkstation', 'Workstation'],
  ['LanmanServer', 'Server'], ['RpcSs', 'Remote Procedure Call (RPC)'], ['Schedule', 'Task Scheduler'],
  ['Themes', 'Themes'], ['TrkWks', 'Distributed Link Tracking Client'], ['UsoSvc', 'Update Orchestrator Service'],
  ['wuauserv', 'Windows Update'], ['Winmgmt', 'Windows Management Instrumentation'],
  ['ACPI', 'Microsoft ACPI Driver'], ['HTTP', 'HTTP Service'], ['Tcpip', 'TCP/IP Protocol Driver'],
]

const random = (min: number, max: number) => min + Math.random() * (max - min)
const round = (value: number) => Math.round(value)
const pick = <T,>(items: T[]) => items[Math.floor(Math.random() * items.length)]

interface SimProcess extends Process {
  load: number
  memory: number
}

function createProcesses(count: number): SimProcess[] {
  return Array.from({ length: count }, (_, index) => {
    const name = pick(NAMES)
    const system = name === 'System' || name === 'csrss.exe' || name === 'Registry' || name === 'winlogon.exe'
    const memory = system ? random(20e6, 200e6) : random(15e6, 1.6e9)

    return {
      pid: 1000 + index * 4,
      parentId: 1000 + (index > 0 ? (index - 1) * 4 : 0),
      name,
      path: system ? null : `C:\\Program Files\\Apps\\${name}`,
      user: system ? null : pick(USERS),
      integrity: system ? 5 : 2,
      elevated: system ? null : Math.random() < 0.15,
      appContainer: !system && Math.random() < 0.2,
      wow64: false,
      protected: false,
      priority: pick([0, 1, 2, 2, 2, 2, 3, 4] as const),
      basePriority: 8,
      sessionId: 1,
      threads: round(random(1, 48)),
      handles: round(random(20, 2400)),
      cpu: 0,
      ioReadBytesPerSecond: 0,
      ioWriteBytesPerSecond: 0,
      cpuSeconds: random(1, 9000),
      privateBytes: memory,
      workingSetBytes: memory * random(0.6, 1.1),
      privateWorkingSetBytes: memory * 0.5,
      peakWorkingSetBytes: memory * 1.3,
      virtualBytes: memory * random(3, 40),
      startTime: Date.now() - round(random(60, 400_000)) * 1000,
      load: Math.random() < 0.85 ? random(0, 0.02) : random(0.05, 1.6),
      memory,
    }
  })
}

let processes = createProcesses(240)
let connections: Connection[] = []
let firstSample = true

function stepProcesses(): ProcessSnapshot {
  const updated = processes.map((process) => {
    const cpu = firstSample ? null : Math.max(0, process.load * random(0.2, 1.8))

    return {
      ...process,
      cpu,
      threads: Math.max(1, process.threads + round(random(-1, 1))),
      handles: Math.max(10, process.handles + round(random(-3, 3))),
      ioReadBytesPerSecond: firstSample ? null : round(Math.random() < 0.7 ? random(0, 40_000) : random(50_000, 4e6)),
      ioWriteBytesPerSecond: firstSample ? null : round(random(0, 300_000)),
      privateBytes: Math.max(1e6, process.memory * (1 + Math.sin(Date.now() / 9000 + process.pid) * 0.04)),
      cpuSeconds: process.cpuSeconds + (cpu ?? 0),
    }
  })

  processes = updated
  firstSample = false

  return { processes: structuredClone(updated), timestamp: Date.now(), intervalMs: 1000 }
}

function stepSummary(cores: number): SystemSummary {
  const phase = Date.now() / 6000
  const sample = (offset: number) => {
    const usage = firstSample ? null : Math.min(1, Math.max(0, 0.12 + 0.18 * (0.5 + 0.5 * Math.sin(phase + offset)) + random(-0.03, 0.03)))

    return { usage, kernel: usage === null ? null : usage * 0.3, user: usage === null ? null : usage * 0.7 }
  }
  const total = 32 * 1024 ** 3
  const available = total * (0.42 + 0.05 * Math.sin(phase / 3))

  return {
    timestamp: Date.now(),
    intervalMs: 1000,
    cpu: { ...sample(0), cores: Array.from({ length: cores }, (_, index) => sample(index * 0.7)) },
    memory: {
      total,
      available,
      committed: total - available + 2 * 1024 ** 3,
      commitLimit: total * 1.5,
      cached: total * 0.12,
      pagedPool: 260 * 1024 ** 2,
      nonPagedPool: 180 * 1024 ** 2,
    },
    io: {
      readBytesPerSecond: firstSample ? null : round(random(0, 8e6)),
      writeBytesPerSecond: firstSample ? null : round(random(0, 4e6)),
      otherBytesPerSecond: firstSample ? null : round(random(0, 200_000)),
    },
    uptimeSeconds: 93_000 + round(Date.now() / 1000) % 3600,
    processes: processes.length,
    threads: processes.reduce((sum, process) => sum + process.threads, 0),
    handles: processes.reduce((sum, process) => sum + process.handles, 0),
  }
}

function createServices(): Service[] {
  return SERVICES.flatMap(([name, displayName], index) => {
    const driver = index >= 19

    return [1, 4, 7].slice(0, 1 + (index % 3)).map((state, copy) => ({
      name: copy === 0 ? name : `${name}-${copy}`,
      displayName,
      processId: state === 4 ? (driver ? 0 : 1200 + index * 8) : 0,
      state,
      type: driver ? 1 : 0x10,
      acceptedControls: state === 4 ? 1 : 0,
      exitCode: 0,
      startType: state === 4 ? 2 : pick([2, 3, 4]),
      binaryPath: driver ? `\\SystemRoot\\System32\\drivers\\${name}.sys` : `C:\\Windows\\System32\\svchost.exe -k netsvcs -p`,
      account: driver ? '' : 'LocalSystem',
      group: driver ? 'Core' : null,
    }))
  })
}

let services = createServices()
let initialized = false

function ensureConnections(): void {
  if (initialized || firstSample) return
  initialized = true
  connections = Array.from({ length: 84 }, (_, index) => {
    const udp = index % 4 === 3
    const listening = !udp && index % 5 === 0
    const owner = processes[index % processes.length]

    return {
      protocol: udp ? 'udp' : 'tcp',
      family: index % 6 === 0 ? 6 : 4,
      localAddress: listening ? '0.0.0.0' : '192.168.1.20',
      localPort: round(random(1024, 65_000)),
      remoteAddress: listening || udp ? null : `${round(random(1, 223))}.${round(random(0, 255))}.${round(random(0, 255))}.${round(random(1, 254))}`,
      remotePort: listening || udp ? 0 : pick([443, 443, 80, 8080, 53]),
      state: udp ? 0 : listening ? 2 : 5,
      processId: owner.pid,
    }
  })
}

export async function mockInvoke(command: string, args?: Record<string, unknown>): Promise<unknown> {
  const copy = <T,>(value: T): T => structuredClone(value)

  switch (command) {
    case 'platform_info':
      return { backdrop: 'none' }
    case 'engine_info': {
      const info: EngineInfo = {
        abiVersion: 1, version: '0.1.0-demo', elevated: false,
        os: { major: 10, minor: 0, build: 26300, product: 'Windows 11' },
        computer: 'DEMO-PC', user: 'Demo', cpu: { name: 'Simulated 12-Core Processor', architecture: 'x64', logicalProcessors: 12 },
        pageSize: 4096, physicalMemoryBytes: 32 * 1024 ** 3,
      }
      return copy(info)
    }
    case 'system_summary':
      return copy(stepSummary(12))
    case 'process_snapshot':
      return copy(stepProcesses())
    case 'service_snapshot': {
      services = services.map((service) => (Math.random() < 0.01 ? { ...service, state: service.state === 4 ? 1 : 4 } : service))
      return { services: copy(services), timestamp: Date.now() }
    }
    case 'network_snapshot':
      ensureConnections()
      return { connections: copy(connections), timestamp: Date.now() }
    default:
      break
  }

  const pid = typeof args?.pid === 'number' ? args.pid : 0
  const process = processes.find((item) => item.pid === pid) ?? processes[0]

  switch (command) {
    case 'process_details': {
      const details: ProcessDetails = {
        pid: process.pid, name: process.name, path: process.path, user: process.user,
        integrity: process.integrity, elevated: process.elevated, appContainer: process.appContainer,
        wow64: false, protected: false, sid: 'S-1-5-21-1-2-3-1001',
        commandLine: process.path ? `"${process.path}" --type=renderer --enable-features ${process.pid}` : 'C:\Windows\System32\smss.exe',
        packageFullName: null, parentId: process.parentId, priority: process.priority, basePriority: 8,
        sessionId: 1, threads: process.threads, handles: process.handles, startTime: process.startTime,
        kernelSeconds: process.cpuSeconds * 0.3, userSeconds: process.cpuSeconds * 0.7,
        readBytes: round(random(1e6, 9e8)), writeBytes: round(random(1e6, 9e8)), otherBytes: round(random(1e6, 9e8)),
        privateBytes: process.privateBytes, workingSetBytes: process.workingSetBytes,
        privateWorkingSetBytes: process.privateWorkingSetBytes, peakWorkingSetBytes: process.peakWorkingSetBytes,
        virtualBytes: process.virtualBytes,
        file: process.path
          ? { companyName: 'OpenAI Software Foundation', fileDescription: process.name.replace('.exe', ''), fileVersion: '1.84.0.2103', productName: process.name }
          : null,
      }
      return copy(details)
    }
    case 'process_threads': {
      const threads: ProcessThread[] = Array.from({ length: Math.min(process.threads, 40) }, (_, index) => ({
        tid: process.pid + index + 1,
        kernelSeconds: random(0, 3), userSeconds: random(0, 3),
        createTime: process.startTime === null ? null : process.startTime + index,
        basePriority: 8, priority: pick([6, 8, 8, 9, 10]), contextSwitches: round(random(10, 90_000)),
        state: pick([2, 5, 5, 5, 1]), waitReason: pick([6, 15, 15, 9, 0]),
        startAddress: `0x${round(random(0x7ff6_0000_0000, 0x7ff7_ffff_0000)).toString(16)}`,
      }))
      return copy(threads)
    }
    case 'process_modules': {
      const modules: ProcessModule[] = Array.from({ length: 48 }, (_, index) => ({
        name: index === 0 ? process.name : pick(['ntdll.dll', 'kernel32.dll', 'user32.dll', 'gdi32full.dll', 'ucrtbase.dll', 'shell32.dll', 'ole32.dll', 'combase.dll', 'msvcp140.dll']),
        fileName: index === 0 ? process.path : `C:\\Windows\\System32\\${['ntdll.dll', 'kernel32.dll', 'user32.dll'][index % 3]}`,
        baseAddress: `0x${(0x7ff8_0000_0000 + index * 0x1_0000).toString(16)}`,
        size: round(random(40_000, 3_000_000)), loadCount: pick([1, 2, 65535]), type: 1,
      }))
      return copy(modules)
    }
    case 'service_details': {
      const service = services.find((item) => item.name === args?.name) ?? services[0]
      const details: ServiceDetails = {
        ...service, description: `${service.displayName} service`, delayedAutoStart: Math.random() < 0.3,
        dependencies: pick([[], ['RpcSs'], ['RpcSs', 'DcomLaunch']]), errorControl: 1,
      }
      return copy(details)
    }
    case 'set_theme':
    case 'restart_elevated':
    case 'process_terminate':
    case 'process_suspend':
    case 'process_resume':
    case 'process_set_priority':
    case 'service_control':
    case 'network_close': {
      if (command === 'process_terminate' && args?.pid === 4) {
        return { ok: false, code: 5, message: '拒绝访问。' } satisfies ActionResult
      }
      return { ok: true, code: 0, message: null } satisfies ActionResult
    }
    default:
      return Promise.reject(new Error(`mock: unknown command ${command}`))
  }
}
