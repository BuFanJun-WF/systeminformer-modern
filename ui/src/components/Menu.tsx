import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { Check } from 'lucide-react'

export interface MenuItem {
  label: ReactNode
  icon?: ReactNode
  shortcut?: string
  danger?: boolean
  disabled?: boolean
  checked?: boolean
  /** Draws a separator line above this item. */
  separator?: boolean
  onSelect?: () => void
}

/**
 * A popup menu at fixed coordinates, kept inside the viewport. With
 * align="end" the menu's right edge sits at position.x. Closes on outside
 * click, Escape, or after an item was chosen.
 */
export function Menu({
  position,
  items,
  onClose,
  align = 'start',
}: {
  position: { x: number; y: number }
  items: MenuItem[]
  onClose: () => void
  align?: 'start' | 'end'
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [coords, setCoords] = useState(position)

  useLayoutEffect(() => {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect) return

    const wanted = align === 'end' ? position.x - rect.width : position.x
    setCoords({
      x: Math.max(8, Math.min(wanted, window.innerWidth - rect.width - 8)),
      y: Math.max(8, Math.min(position.y, window.innerHeight - rect.height - 8)),
    })
  }, [position, align])

  useEffect(() => {
    const onPointerDown = (event: globalThis.MouseEvent) => {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) onClose()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    const onContextMenu = (event: globalThis.MouseEvent) => event.preventDefault()

    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('contextmenu', onContextMenu)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('contextmenu', onContextMenu)
    }
  }, [onClose])

  return createPortal(
    <div
      ref={ref}
      role="menu"
      style={{ left: coords.x, top: coords.y }}
      className="fixed z-50 min-w-44 rounded-xl border border-line bg-surface p-1 shadow-card"
    >
      {items.map((item, index) => (
        <div key={index}>
          {item.separator && <div className="my-1 h-px bg-line" />}
          <button
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              onClose()
              item.onSelect?.()
            }}
            className={`flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-40 ${
              item.danger ? 'text-danger hover:bg-danger-soft' : 'text-text hover:bg-hover'
            }`}
          >
            <span className={`flex w-4 shrink-0 items-center justify-center ${item.danger ? '' : 'text-muted'}`}>
              {item.checked ? <Check className="size-4" /> : item.icon}
            </span>
            <span className="flex-1 truncate">{item.label}</span>
            {item.shortcut && <span className="text-xs text-muted">{item.shortcut}</span>}
          </button>
        </div>
      ))}
    </div>,
    document.body,
  )
}

interface MenuApi {
  /** Opens at the mouse pointer and suppresses the browser's own menu. */
  open: (event: MouseEvent, items: MenuItem[]) => void
  close: () => void
}

const MenuContext = createContext<MenuApi | null>(null)

export function ContextMenuProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)
  const close = useCallback(() => setState(null), [])

  const open = useCallback((event: MouseEvent, items: MenuItem[]) => {
    event.preventDefault()
    event.stopPropagation()
    setState({ x: event.clientX, y: event.clientY, items })
  }, [])

  return (
    <MenuContext.Provider value={{ open, close }}>
      {children}
      {state && <Menu position={{ x: state.x, y: state.y }} items={state.items} onClose={close} />}
    </MenuContext.Provider>
  )
}

export function useContextMenu(): MenuApi {
  const api = useContext(MenuContext)
  if (!api) throw new Error('useContextMenu must be used inside <ContextMenuProvider>')
  return api
}

/** Wraps a trigger element; clicking it opens a menu right below. */
export function Dropdown({ trigger, items, align = 'start' }: { trigger: ReactNode; items: MenuItem[]; align?: 'start' | 'end' }) {
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null)

  return (
    <>
      <span
        onClick={(event) => {
          // The trigger is a button: measure it rather than this wrapper.
          const element = (event.currentTarget.firstElementChild as HTMLElement | null) ?? event.currentTarget
          const rect = element.getBoundingClientRect()
          event.stopPropagation()
          setAnchor({ x: align === 'end' ? rect.right : rect.left, y: rect.bottom + 4 })
        }}
      >
        {trigger}
      </span>
      {anchor && <Menu position={anchor} align={align} items={items} onClose={() => setAnchor(null)} />}
    </>
  )
}
