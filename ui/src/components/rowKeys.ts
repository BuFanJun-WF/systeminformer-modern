/**
 * Gives every row of a table a key that is unique within that table.
 *
 * React identifies list children by their key. When two rows share one, React
 * duplicates some rows and fails to remove others, which paints rows on top of
 * each other. This happens with real data: many processes bind the same UDP
 * port (mDNS 5353), so a key built from the endpoint alone repeats.
 *
 * Each key is therefore the row's own key plus its occurrence count among the
 * rows that share that key. Two rows can only get the same result when both the
 * key and the count match, which by construction never happens.
 *
 * `base` keeps the row's own key for selection and scroll-to-row lookups.
 */
export function uniqueRowKeys<T>(rows: T[], rowKey: (row: T) => string | number) {
  const seen = new Map<string, number>()

  return rows.map((row) => {
    const base = String(rowKey(row))
    const occurrence = seen.get(base) ?? 0
    seen.set(base, occurrence + 1)

    return { row, base, key: `${base}\u0000${occurrence}` }
  })
}
