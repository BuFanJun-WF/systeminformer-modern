const BYTE_UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'] as const

const isFiniteCount = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

/** 1234567 -> "1.2 MiB". A dash for null, like System Informer does for unknown values. */
export function formatBytes(value: number | null | undefined, digits = 1): string {
  if (!isFiniteCount(value)) return '—'

  let size = value
  let unit = 0

  while (size >= 1024 && unit < BYTE_UNITS.length - 1) {
    size /= 1024
    unit++
  }

  if (unit === 0) return `${Math.round(size)} B`

  return `${size.toFixed(size >= 100 ? 0 : digits)} ${BYTE_UNITS[unit]}`
}

export function formatRate(bytesPerSecond: number | null | undefined): string {
  if (!isFiniteCount(bytesPerSecond)) return '—'

  return `${formatBytes(bytesPerSecond)}/s`
}

/** A fraction (0.12) as a percentage ("12%"). CPU figures above 100% are kept. */
export function formatPercent(fraction: number | null | undefined, digits = 0): string {
  if (typeof fraction !== 'number' || !Number.isFinite(fraction)) return '—'

  return `${(fraction * 100).toFixed(digits)}%`
}

/** CPU usage in cores (1.0 = one core) as a share of `cores` logical processors. */
export function cpuShare(cpu: number | null | undefined, cores: number): number | null {
  if (typeof cpu !== 'number' || !Number.isFinite(cpu) || cores <= 0) return null

  return cpu / cores
}

/** 93784 -> "1d 02:03:04". */
export function formatDuration(totalSeconds: number | null | undefined): string {
  if (!isFiniteCount(totalSeconds)) return '—'

  const seconds = Math.floor(totalSeconds)
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  const clock = [hours, minutes, rest].map((part) => String(part).padStart(2, '0')).join(':')

  return days > 0 ? `${days}d ${clock}` : clock
}

export function formatTime(unixMs: number | null | undefined, locale: string): string {
  if (!isFiniteCount(unixMs)) return '—'

  return new Date(unixMs).toLocaleTimeString(locale, { hour12: false })
}

export function formatDateTime(unixMs: number | null | undefined, locale: string): string {
  if (!isFiniteCount(unixMs)) return '—'

  return new Date(unixMs).toLocaleString(locale, { hour12: false })
}

export function formatInteger(value: number | null | undefined, locale: string): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'

  return value.toLocaleString(locale)
}

/** Seconds, as a short amount like "12.4 s". */
export function formatSeconds(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return '—'

  return `${seconds.toFixed(1)} s`
}

export function formatAddress(address: string, port: number): string {
  return address.includes(':') ? `[${address}]:${port}` : `${address}:${port}`
}

/** Rounds a byte count up to a clean value in its binary unit, for axis labels. */
export function niceBytes(value: number): number {
  if (value <= 0) return 1

  const steps = [1, 1.5, 2, 3, 4, 6, 8, 10]
  let unit = 1
  let scaled = value

  while (scaled >= 1024 && unit < 1024 ** 4) {
    scaled /= 1024
    unit *= 1024
  }

  for (const step of steps) {
    if (scaled <= step) return step * unit
  }

  return 10 * unit
}
