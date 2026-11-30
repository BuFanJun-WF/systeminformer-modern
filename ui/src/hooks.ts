import { useEffect, useRef, useState } from 'react'

export function useDocumentHidden(): boolean {
  const [hidden, setHidden] = useState(() => document.hidden)

  useEffect(() => {
    const onChange = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])

  return hidden
}

export interface Polling<T> {
  data: T | null
  error: string | null
  loading: boolean
  updatedAt: number | null
  refresh: () => void
}

/**
 * Polls `loader` every `intervalMs` while `enabled`. Requests never overlap, a
 * slow engine call simply delays the next one. While the window is hidden the
 * polling slows down to 5 s. `deps` re-runs the loader immediately when the
 * thing being loaded changes (e.g. the selected PID).
 */
export function usePolling<T>(
  loader: () => Promise<T>,
  intervalMs: number,
  enabled = true,
  deps: readonly unknown[] = [],
): Polling<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [updatedAt, setUpdatedAt] = useState<number | null>(null)
  const [tick, setTick] = useState(0)
  const hidden = useDocumentHidden()
  const loaderRef = useRef(loader)

  useEffect(() => {
    loaderRef.current = loader
  })

  useEffect(() => {
    if (!enabled) return

    let cancelled = false
    let inFlight = false
    let timer: number | undefined

    const run = async () => {
      if (inFlight) return
      inFlight = true

      try {
        const next = await loaderRef.current()
        if (cancelled) return
        setData(next)
        setError(null)
        setUpdatedAt(Date.now())
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        inFlight = false
        if (!cancelled) timer = window.setTimeout(run, hidden ? Math.max(intervalMs, 5000) : intervalMs)
      }
    }

    void run()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalMs, enabled, tick, hidden, ...deps])

  return {
    data,
    error,
    loading: data === null && error === null,
    updatedAt,
    refresh: () => setTick((current) => current + 1),
  }
}

/**
 * Keeps the last `max` values of `select(source)`, newest last. A value is
 * recorded whenever `source` is a new object (a fresh sample), not when the
 * number differs: two equal samples are still two points in time.
 */
export function useHistory<S, T>(source: S | null | undefined, select: (source: S) => T | null, max: number): T[] {
  const ref = useRef<{ source: unknown; values: T[] }>({ source: undefined, values: [] })

  if (source !== null && source !== undefined && ref.current.source !== source) {
    const value = select(source)

    ref.current.source = source

    if (value !== null) {
      const values = [...ref.current.values, value]

      ref.current.values = values.length > max ? values.slice(values.length - max) : values
    }
  }

  return ref.current.values
}

export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs)
    return () => window.clearTimeout(timer)
  }, [value, delayMs])

  return debounced
}

/** A clock that ticks every `intervalMs`; for relative times in the UI. */
export function useNow(intervalMs: number): number {
  const [now, setNow] = useState(Date.now)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs)
    return () => window.clearInterval(timer)
  }, [intervalMs])

  return now
}

/** Copies text to the clipboard; resolves to false when the browser refuses. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
