import type { Translate } from '../i18n'
import type { Tone } from '../components/primitives'

// Mapping of the engine's integer enums to labels. Unknown values fall back to
// the raw number instead of failing, so a newer engine never breaks the UI.

export function priorityLabel(priority: number, t: Translate): string {
  return priority >= 0 && priority <= 5 ? t(`priority.${priority}` as 'priority.0') : String(priority)
}

export function integrityLabel(level: number | null, t: Translate): string {
  if (level === null || level < 0 || level > 6) return t('integrity.unknown')
  return t(`integrity.${level}` as 'integrity.0')
}

export function integrityTone(level: number | null): Tone {
  if (level === null) return 'muted'
  if (level >= 5) return 'danger'
  if (level >= 4) return 'warn'
  return 'accent'
}

export function serviceStateLabel(state: number, t: Translate): string {
  return state >= 1 && state <= 7 ? t(`service.state.${state}` as 'service.state.1') : String(state)
}

export function serviceStateTone(state: number): Tone {
  if (state === 4) return 'ok'
  if (state === 7) return 'warn'
  if (state === 1) return 'muted'
  return 'info'
}

export function startTypeLabel(type: number | null, t: Translate): string {
  if (type === null) return '—'
  return type >= 0 && type <= 4 ? t(`service.startType.${type}` as 'service.startType.0') : String(type)
}

export function tcpStateLabel(state: number, t: Translate): string {
  return state >= 1 && state <= 12 ? t(`tcp.state.${state}` as 'tcp.state.1') : String(state)
}

export function tcpStateTone(state: number, protocol: string): Tone {
  if (protocol === 'udp') return 'muted'
  if (state === 5) return 'ok'
  if (state === 2) return 'accent'
  if (state === 11 || state === 12) return 'muted'
  return 'info'
}

export function threadStateLabel(state: number, t: Translate): string {
  return state <= 8 ? t(`thread.state.${state}` as 'thread.state.0') : String(state)
}

export function threadStateTone(state: number): Tone {
  if (state === 2) return 'ok'
  if (state === 1) return 'accent'
  if (state === 5) return 'muted'
  return 'info'
}

export function waitReasonLabel(reason: number, t: Translate): string {
  return reason <= 28 ? t(`thread.wait.${reason}` as 'thread.wait.0') : t('thread.wait.unknown', { code: reason })
}
