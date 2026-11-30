import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react'

import { LOCALE } from '../i18n'
import { useSettings } from '../settings'
import { uniqueRowKeys } from './rowKeys'
import { sortRows, type SortState } from './tableSorting'

export interface Column<T> {
  id: string
  title: ReactNode
  /** Fixed width in pixels; columns without one share the remaining space. */
  width?: number
  align?: 'right'
  render: (row: T) => ReactNode
  /** Enables sorting when present. Numbers sort numerically, text with the UI locale. */
  sortValue?: (row: T) => number | string | null
  /** Only shown while the table is at least this wide (in pixels). */
  minWidth?: number
}

interface Props<T> {
  columns: Column<T>[]
  rows: T[]
  rowKey: (row: T) => string | number
  initialSort: SortState
  /** Brings the row with this key into view whenever this value changes. */
  scrollToKey?: string | number | null
  selectedKey?: string | number | null
  rowHeight?: number
  onRowClick?: (row: T) => void
  onRowContextMenu?: (row: T, event: MouseEvent) => void
  emptyState?: ReactNode
  ariaLabel: string
}

function SortIcon({ state }: { state: 'none' | 'asc' | 'desc' }) {
  if (state === 'asc') return <ArrowUp className="size-3 shrink-0" />
  if (state === 'desc') return <ArrowDown className="size-3 shrink-0" />
  return <ChevronsUpDown className="size-3 shrink-0 opacity-40" />
}

/**
 * A table that renders only the rows in view, so thousands of processes cost
 * the same as a screenful. Rows have a fixed height.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  initialSort,
  scrollToKey,
  selectedKey,
  rowHeight = 30,
  onRowClick,
  onRowContextMenu,
  emptyState,
  ariaLabel,
}: Props<T>) {
  const language = useSettings().language
  const [sort, setSort] = useState<SortState>(initialSort)
  const [width, setWidth] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  // Columns with a minWidth disappear when the table gets narrow, so the
  // remaining ones keep room (e.g. when a details panel opens next to it).
  useEffect(() => {
    const element = rootRef.current
    if (!element) return

    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.floor(entry.contentRect.width))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const visible = useMemo(
    () => columns.filter((column) => (column.minWidth ?? 0) <= width),
    [columns, width],
  )

  const sorted = useMemo(
    // Sorted over every column, visible or not: hiding a column in a narrow
    // window must not silently change the order of the rows.
    () => sortRows(rows, columns, sort, LOCALE[language]),
    [rows, columns, sort, language],
  )

  // Keys must be unique per row, whatever the view returns (see rowKeys.ts).
  const keyed = useMemo(
    () => uniqueRowKeys(sorted, rowKey),
    // rowKey is usually an inline function, so this is recomputed per render;
    // it is a linear pass over rows already being rendered.
    [sorted, rowKey],
  )

  const virtualizer = useVirtualizer({
    count: sorted.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 12,
  })

  // Clicking a new column starts with the direction that makes sense for it:
  // text ascending, numbers descending.
  const toggleSort = (column: Column<T>) => {
    const value = column.sortValue
    if (!value) return

    setSort((current) => {
      if (current.key !== column.id) {
        const first = rows.map((row) => value(row)).find((item) => item !== null)

        return { key: column.id, direction: typeof first === 'string' ? 'asc' : 'desc' }
      }

      return { key: column.id, direction: current.direction === 'asc' ? 'desc' : 'asc' }
    })
  }

  // Deliberately keyed on scrollToKey only: data refreshes must never scroll.
  useEffect(() => {
    if (scrollToKey === null || scrollToKey === undefined) return

    const index = keyed.findIndex((entry) => entry.base === String(scrollToKey))
    if (index >= 0) virtualizer.scrollToIndex(index, { align: 'auto' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollToKey])

  const cellStyle = (column: Column<T>) =>
    column.width ? { width: column.width, flex: '0 0 auto' } : { flex: '1 1 0' }

  return (
    <div ref={rootRef} role="grid" aria-label={ariaLabel} className="flex h-full min-h-0 flex-col">
      <div role="row" className="flex shrink-0 border-b border-line bg-surface-2/50 select-none">
        {visible.map((column) => (
          <div
            key={column.id}
            role="columnheader"
            aria-sort={sort.key === column.id ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}
            style={cellStyle(column)}
            className="min-w-0"
          >
            <button
              type="button"
              disabled={!column.sortValue}
              onClick={() => toggleSort(column)}
              className={`flex h-8 w-full items-center gap-1 px-3 text-xs font-medium whitespace-nowrap text-muted outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                column.align === 'right' ? 'justify-end' : ''
              } ${column.sortValue ? 'cursor-pointer hover:text-text' : 'cursor-default'}`}
            >
              {column.title}
              {column.sortValue && <SortIcon state={sort.key === column.id ? sort.direction : 'none'} />}
            </button>
          </div>
        ))}
      </div>

      <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-auto">
        {sorted.length === 0 ? (
          <div className="absolute inset-0">{emptyState}</div>
        ) : (
          <div style={{ position: 'relative', height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((item) => {
              const { row, base, key } = keyed[item.index]
              const selected = base === String(selectedKey)

              return (
                <div
                  key={key}
                  role="row"
                  aria-selected={selected}
                  onClick={() => onRowClick?.(row)}
                  onContextMenu={(event) => onRowContextMenu?.(row, event)}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: rowHeight,
                    transform: `translateY(${item.start}px)`,
                  }}
                  className={`flex items-stretch text-text-2 transition-colors duration-100 ${
                    selected ? 'bg-accent-soft text-text' : 'hover:bg-hover'
                  } ${onRowClick ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  {visible.map((column) => (
                    <div
                      key={column.id}
                      role="cell"
                      style={cellStyle(column)}
                      className={`flex min-w-0 items-center self-stretch px-3 ${
                        column.align === 'right' ? 'justify-end' : ''
                      }`}
                    >
                      <div className={`w-full min-w-0 truncate ${column.align === 'right' ? 'text-right' : ''}`}>
                        {column.render(row)}
                      </div>
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
