import { describe, expect, it } from 'vitest'

import { uniqueRowKeys } from './rowKeys'

// The situation that painted network rows on top of each other: one UDP
// endpoint bound by several processes at once.
const mdnsBindings = [
  { pid: 1572, endpoint: 'udp|4|0.0.0.0:5353|:0' },
  { pid: 27380, endpoint: 'udp|4|0.0.0.0:5353|:0' },
  { pid: 2396, endpoint: 'udp|4|0.0.0.0:5353|:0' },
  { pid: 1772, endpoint: 'tcp|4|0.0.0.0:135|:0' },
  { pid: 1572, endpoint: 'udp|6|[::]:5353|:0' },
]

const byEndpoint = (row: { endpoint: string }) => row.endpoint

const keysOf = (rows: { endpoint: string }[]) => uniqueRowKeys(rows, byEndpoint).map((entry) => entry.key)

describe('uniqueRowKeys', () => {
  it('gives distinct rows distinct keys and keeps the row and its own key', () => {
    const rows = [{ id: 1 }, { id: 2 }, { id: 3 }]
    const keyed = uniqueRowKeys(rows, (row) => row.id)

    expect(new Set(keyed.map((entry) => entry.key)).size).toBe(3)
    expect(keyed.map((entry) => entry.base)).toEqual(['1', '2', '3'])
    expect(keyed.map((entry) => entry.row)).toEqual(rows)
  })

  it('gives rows that share a key keys of their own', () => {
    expect(new Set(keysOf(mdnsBindings)).size).toBe(mdnsBindings.length)
  })

  it('keeps the original key for lookups', () => {
    const keyed = uniqueRowKeys(mdnsBindings, byEndpoint)

    expect(keyed.slice(0, 3).map((entry) => entry.base)).toEqual([
      'udp|4|0.0.0.0:5353|:0',
      'udp|4|0.0.0.0:5353|:0',
      'udp|4|0.0.0.0:5353|:0',
    ])
    expect(keyed[3].base).toBe('tcp|4|0.0.0.0:135|:0')
  })

  it('cannot be fooled by a key that looks like another one\'s suffix', () => {
    const rows = [{ id: 'a' }, { id: 'a' }, { id: 'a\u00000' }, { id: 'a\u00000' }]

    expect(new Set(uniqueRowKeys(rows, (row) => row.id).map((entry) => entry.key)).size).toBe(4)
  })

  it('handles an empty table', () => {
    expect(uniqueRowKeys([], byEndpoint)).toEqual([])
  })
})
