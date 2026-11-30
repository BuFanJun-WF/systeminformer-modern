import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { CircleCheck, CircleX, Info } from 'lucide-react'

import { errorMessage } from '../hooks'
import { useT } from '../i18n'

type ToastTone = 'success' | 'error' | 'info'

interface ToastItem {
  id: number
  tone: ToastTone
  message: ReactNode
}

export interface ToastApi {
  success: (message: ReactNode) => void
  error: (message: ReactNode) => void
  info: (message: ReactNode) => void
  /** Reports the failure of an action: its message, plus a hint when rights are missing. */
  failure: (cause: unknown, needsElevation?: boolean) => void
}

const ToastContext = createContext<ToastApi | null>(null)
const DURATION_MS = 4000

const TONES = {
  success: { icon: <CircleCheck className="size-4 text-ok" />, border: 'border-ok/40' },
  error: { icon: <CircleX className="size-4 text-danger" />, border: 'border-danger/40' },
  info: { icon: <Info className="size-4 text-info" />, border: 'border-info/40' },
} as const

function ToastEntry({ item, onDone }: { item: ToastItem; onDone: (id: number) => void }) {
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    const timers = [
      window.setTimeout(() => setLeaving(true), DURATION_MS - 200),
      window.setTimeout(() => onDone(item.id), DURATION_MS),
    ]
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [item.id, onDone])

  return (
    <div
      className={`pointer-events-auto flex w-80 items-start gap-2.5 rounded-xl border bg-surface px-3.5 py-3 text-sm text-text shadow-card transition-all duration-200 ${
        leaving ? 'translate-y-1 opacity-0' : 'opacity-100'
      } ${TONES[item.tone].border}`}
    >
      <span className="mt-0.5 shrink-0">{TONES[item.tone].icon}</span>
      <span className="min-w-0 break-words">{item.message}</span>
    </div>
  )
}

/** Brief notifications in the corner of the window, one per completed action. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const t = useT()
  const [items, setItems] = useState<ToastItem[]>([])
  const nextId = useRef(0)

  const push = useCallback((tone: ToastTone, message: ReactNode) => {
    const id = ++nextId.current
    setItems((current) => [...current.slice(-3), { id, tone, message }])
  }, [])

  const remove = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id))
  }, [])

  const failure = useCallback(
    (cause: unknown, needsElevation?: boolean) => {
      const message = errorMessage(cause)
      push('error', needsElevation ? `${message} ${t('common.needsElevation')}` : message)
    },
    [push, t],
  )

  const api: ToastApi = {
    success: (message) => push('success', message),
    error: (message) => push('error', message),
    info: (message) => push('info', message),
    failure,
  }

  return (
    <ToastContext.Provider value={api}>
      {children}
      {createPortal(
        <div className="pointer-events-none fixed right-4 bottom-4 z-[70] flex flex-col gap-2">
          {items.map((item) => (
            <ToastEntry key={item.id} item={item} onDone={remove} />
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  )
}

export function useToast(): ToastApi {
  const api = useContext(ToastContext)
  if (!api) throw new Error('useToast must be used inside <ToastProvider>')
  return api
}
