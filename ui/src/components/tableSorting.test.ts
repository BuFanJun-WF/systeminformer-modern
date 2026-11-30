import { describe, expect, it } from 'vitest'

import { sortRows, type SortableColumn } from './tableSorting'

interface Row {
  name: string
  port: number
  user: string | null
}

const columns: SortableColumn<Row>[] = [
  { id: 'name', sortValue: (row) => row.name },
  { id: 'port', sortValue: (row) => row.port },
  { id: 'user', sortValue: (row) => row.user },
  { id: 'actions' },
]

const names = (rows: Row[]) => rows.map((row) => row.name)

describe('sortRows', () => {
  it('sorts numbers numerically, not as text', () => {
    const rows: Row[] = [
      { name: 'a', port: 80, user: null },
      { name: 'b', port: 5353, user: null },
      { name: 'c', port: 135, user: null },
    ]

    expect(names(sortRows(rows, columns, { key: 'port', direction: 'asc' }, 'en'))).toEqual(['a', 'c', 'b'])
    expect(names(sortRows(rows, columns, { key: 'port', direction: 'desc' }, 'en'))).toEqual(['b', 'c', 'a'])
  })

  it('sorts text with natural number order', () => {
    const rows: Row[] = [
      { name: 'svchost10.exe', port: 0, user: null },
      { name: 'svchost2.exe', port: 0, user: null },
      { name: 'chrome.exe', port: 0, user: null },
    ]

    expect(names(sortRows(rows, columns, { key: 'name', direction: 'asc' }, 'en'))).toEqual([
      'chrome.exe',
      'svchost2.exe',
      'svchost10.exe',
    ])
  })

  it('puts nulls last in both directions and keeps the order of equal rows', () => {
    const rows: Row[] = [
      { name: 'first', port: 0, user: null },
      { name: 'b', port: 0, user: 'zeta' },
      { name: 'second', port: 0, user: null },
      { name: 'a', port: 0, user: 'alpha' },
    ]

    expect(names(sortRows(rows, columns, { key: 'user', direction: 'asc' }, 'en'))).toEqual([
      'a',
      'b',
      'first',
      'second',
    ])
    expect(names(sortRows(rows, columns, { key: 'user', direction: 'desc' }, 'en'))).toEqual([
      'b',
      'a',
      'first',
      'second',
    ])
  })

  it('leaves the rows alone when the sort column is unknown or not sortable', () => {
    const rows: Row[] = [
      { name: 'b', port: 0, user: null },
      { name: 'a', port: 0, user: null },
    ]

    expect(sortRows(rows, columns, { key: 'missing', direction: 'asc' }, 'en')).toBe(rows)
    expect(sortRows(rows, columns, { key: 'actions', direction: 'asc' }, 'en')).toBe(rows)
  })
})
