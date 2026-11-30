/**
 * Row sorting for tables. Kept apart from the DataTable component so that the
 * component file exports only components: React Fast Refresh cannot hot-reload
 * a module that mixes the two, and editing it would blank the page in dev.
 */

export interface SortState {
  key: string
  direction: 'asc' | 'desc'
}

/** What sorting needs to know about a column. */
export interface SortableColumn<T> {
  id: string
  sortValue?: (row: T) => number | string | null
}

const collators = new Map<string, Intl.Collator>()

function collator(locale: string): Intl.Collator {
  let instance = collators.get(locale)

  if (!instance) {
    instance = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })
    collators.set(locale, instance)
  }

  return instance
}

/**
 * Sorts rows by a column. Nulls always sort last and equal keys keep their
 * order. Pass every column, visible or not: hiding a column in a narrow window
 * must not silently change the order of the rows.
 */
export function sortRows<T>(rows: T[], columns: SortableColumn<T>[], sort: SortState, locale: string): T[] {
  const column = columns.find((item) => item.id === sort.key)

  if (!column?.sortValue) return rows

  const value = column.sortValue
  const text = collator(locale)
  const sign = sort.direction === 'asc' ? 1 : -1

  return rows
    .map((row, index) => ({ row, index }))
    .sort((left, right) => {
      const a = value(left.row)
      const b = value(right.row)

      if (a === b) return left.index - right.index
      if (a === null) return 1
      if (b === null) return -1

      const order =
        typeof a === 'number' && typeof b === 'number' ? a - b : text.compare(String(a), String(b))

      return order * sign || left.index - right.index
    })
    .map((entry) => entry.row)
}
