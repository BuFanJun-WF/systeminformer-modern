import type { ComponentProps, InputHTMLAttributes, ReactNode } from 'react'
import { Copy, Search, X } from 'lucide-react'

import { useT } from '../i18n'
import { copyText } from '../hooks'

/*
 * Small building blocks shared by every view. Tailwind only sees class names
 * written out in full, so variants live in lookup tables instead of being
 * assembled from pieces.
 */

const TONES = {
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  danger: 'bg-danger-soft text-danger',
  info: 'bg-info-soft text-info',
  accent: 'bg-accent-soft text-accent-text',
  muted: 'bg-hover text-muted',
} as const

export type Tone = keyof typeof TONES

export function Pill({ tone = 'muted', children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className={`inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-medium ${TONES[tone]}`}
    >
      {children}
    </span>
  )
}

/** A bar under a number, anchored right: the "data bar" of spreadsheet apps. */
export function DataBar({ fraction, tone, children, title }: { fraction: number; tone?: string; children: ReactNode; title?: string }) {
  const width = `${(Math.max(0, Math.min(1, fraction)) * 100).toFixed(1)}%`

  return (
    <div className="relative flex h-full w-full items-center justify-end overflow-hidden rounded-md" title={title}>
      <div
        className={`absolute inset-y-0 right-0 rounded-md transition-[width] duration-500 ease-out ${tone ?? 'bg-accent/18'}`}
        style={{ width }}
      />
      <span className="relative tnum">{children}</span>
    </div>
  )
}

/** Background tone for a usage bar: calm when low, warm as it climbs. */
export function usageTone(fraction: number): string {
  if (fraction >= 0.6) return 'bg-danger/25'
  if (fraction >= 0.25) return 'bg-warn/25'
  return 'bg-accent/18'
}

export function Card({ children, className, title, actions }: { children: ReactNode; className?: string; title?: ReactNode; actions?: ReactNode }) {
  return (
    <section className={`flex min-w-0 flex-col rounded-2xl border border-line bg-surface shadow-card ${className ?? ''}`}>
      {title !== undefined && (
        <header className="flex items-center justify-between gap-3 px-4 pt-3 pb-1 text-sm font-semibold text-text">
          <h2 className="truncate">{title}</h2>
          {actions}
        </header>
      )}
      {children}
    </section>
  )
}

const BUTTONS = {
  primary: 'bg-accent text-white hover:brightness-110 dark:text-slate-950',
  default: 'border border-line bg-surface-2 text-text hover:bg-hover',
  ghost: 'text-text-2 hover:bg-hover hover:text-text',
  danger: 'bg-danger text-white hover:brightness-110',
} as const

const SIZES = {
  sm: 'h-7 px-2.5 text-xs gap-1.5',
  md: 'h-9 px-3.5 text-sm gap-2',
} as const

export type ButtonVariant = keyof typeof BUTTONS

interface ButtonProps extends ComponentProps<'button'> {
  variant?: ButtonVariant
  size?: keyof typeof SIZES
  icon?: ReactNode
}

export function Button({ variant = 'default', size = 'sm', icon, className, children, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg font-medium transition-colors duration-150 outline-none select-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-45 ${BUTTONS[variant]} ${SIZES[size]} ${className ?? ''}`}
      {...rest}
    >
      {icon}
      {children}
    </button>
  )
}

export function IconButton({ title, className, children, ...rest }: ComponentProps<'button'> & { title: string }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      className={`inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted transition-colors hover:bg-hover hover:text-text outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-45 ${className ?? ''}`}
      {...rest}
    >
      {children}
    </button>
  )
}

export function Chip({ active, onClick, children, title }: { active: boolean; onClick: () => void; children: ReactNode; title?: string }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`h-7 cursor-pointer rounded-full border px-3 text-xs font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
        active ? 'border-transparent bg-accent-soft text-accent-text' : 'border-line text-text-2 hover:bg-hover'
      }`}
    >
      {children}
    </button>
  )
}

interface SearchBoxProps extends InputHTMLAttributes<HTMLInputElement> {
  value: string
  onClear: () => void
}

export function SearchBox({ value, onClear, className, ...input }: SearchBoxProps) {
  const t = useT()

  return (
    <div className={`relative ${className ?? ''}`}>
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted" />
      <input
        type="text"
        spellCheck={false}
        autoComplete="off"
        {...input}
        data-search-input
        className="h-8 w-full rounded-lg border border-line bg-surface-2 pr-7 pl-8 text-sm text-text outline-none transition-colors placeholder:text-muted focus:border-accent/60 focus:bg-surface"
      />
      {value && (
        <button
          type="button"
          title={t('common.close')}
          onClick={onClear}
          className="absolute top-1/2 right-1 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted hover:bg-hover hover:text-text"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  )
}

export function Field({ label, value, mono, copyable }: { label: ReactNode; value: ReactNode; mono?: boolean; copyable?: boolean }) {
  const t = useT()
  const text = typeof value === 'string' ? value : undefined

  return (
    <div className="grid grid-cols-[38%_minmax(0,1fr)] items-start gap-3 border-b border-line py-1.5 last:border-0">
      <dt className="truncate text-muted">{label}</dt>
      <dd className={`flex min-w-0 items-start gap-1 ${mono ? 'font-mono text-xs leading-5' : 'text-text'}`}>
        <span className={`min-w-0 ${mono ? 'break-all' : 'break-words'}`} title={text}>
          {value ?? '—'}
        </span>
        {copyable && text && (
          <button
            type="button"
            title={t('common.copy')}
            onClick={() => void copyText(text)}
            className="shrink-0 cursor-pointer rounded p-0.5 text-muted opacity-0 transition-opacity hover:bg-hover hover:text-text group-hover:opacity-100"
          >
            <Copy className="size-3.5" />
          </button>
        )}
      </dd>
    </div>
  )
}

const AVATAR_HUES = [255, 200, 150, 30, 330, 280, 120, 20]

function hashText(text: string): number {
  let hash = 0
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0
  return hash
}

/** A colored tile with the first letter of a name, standing in for an icon. */
export function Avatar({ name, size = 20 }: { name: string; size?: number }) {
  const hue = AVATAR_HUES[hashText(name) % AVATAR_HUES.length]

  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-md font-semibold text-white"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.55),
        background: `linear-gradient(135deg, oklch(0.7 0.15 ${hue}), oklch(0.56 0.19 ${hue + 30}))`,
      }}
    >
      {(name.charAt(0) || '?').toUpperCase()}
    </span>
  )
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="px-1 text-xs font-semibold tracking-wide text-muted uppercase">{children}</h3>
}

/** Empty state shown where a table or panel has nothing to display. */
export function EmptyState({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-full min-h-24 flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted">
      {icon}
      <span>{children}</span>
    </div>
  )
}
