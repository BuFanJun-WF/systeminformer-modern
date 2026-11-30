import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { TriangleAlert } from 'lucide-react'

import { useT } from '../i18n'
import { Button } from './primitives'

interface ConfirmOptions {
  title: string
  body: ReactNode
  confirmLabel?: string
  danger?: boolean
}

interface DialogApi {
  /** Resolves true when the user confirmed, false when the dialog was dismissed. */
  confirm: (options: ConfirmOptions) => Promise<boolean>
}

const DialogContext = createContext<DialogApi | null>(null)

/**
 * Modal confirmation dialog. Used for every destructive action so a stray
 * click cannot end a process or stop a service.
 */
export function ConfirmDialogProvider({ children }: { children: ReactNode }) {
  const t = useT()
  const [state, setState] = useState<(ConfirmOptions & { resolve: (confirmed: boolean) => void }) | null>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)

  const settle = useCallback((confirmed: boolean) => {
    setState((current) => {
      current?.resolve(confirmed)
      return null
    })
  }, [])

  const confirm = useCallback(
    (options: ConfirmOptions) => new Promise<boolean>((resolve) => setState({ ...options, resolve })),
    [],
  )

  useEffect(() => {
    if (!state) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') settle(false)
    }
    document.addEventListener('keydown', onKeyDown)
    confirmRef.current?.focus()
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [state, settle])

  return (
    <DialogContext.Provider value={{ confirm }}>
      {children}
      {state &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-6 backdrop-blur-[2px]"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) settle(false)
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="confirm-dialog-title"
              className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-card"
            >
              <div className="flex items-start gap-3">
                {state.danger && (
                  <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-danger-soft text-danger">
                    <TriangleAlert className="size-4" />
                  </span>
                )}
                <div className="min-w-0">
                  <h2 id="confirm-dialog-title" className="text-base font-semibold text-text">
                    {state.title}
                  </h2>
                  <div className="mt-2 text-sm leading-6 text-text-2">{state.body}</div>
                </div>
              </div>
              <div className="mt-5 flex justify-end gap-2">
                <Button size="md" variant="ghost" onClick={() => settle(false)}>
                  {t('common.cancel')}
                </Button>
                <Button
                  ref={confirmRef}
                  size="md"
                  variant={state.danger ? 'danger' : 'primary'}
                  onClick={() => settle(true)}
                >
                  {state.confirmLabel ?? t('common.confirm')}
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </DialogContext.Provider>
  )
}

export function useConfirm(): DialogApi['confirm'] {
  const api = useContext(DialogContext)
  if (!api) throw new Error('useConfirm must be used inside <ConfirmDialogProvider>')
  return api.confirm
}
