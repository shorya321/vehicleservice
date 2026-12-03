/**
 * A tiny in-memory Supabase stand-in for delete-guard tests. One shared table
 * store, read through two clients: the admin (service role) client sees every
 * row, the signed-in user client does not see the tables RLS hides from admins
 * (customer booking add-ons and every business quotation table), exactly as
 * the live policies do.
 */
export type Row = Record<string, string | null>

export const RLS_HIDDEN_FROM_ADMIN_USER = [
  'booking_amenities',
  'business_quotation_items',
  'business_quotation_item_vehicle_options',
  'business_quotation_item_addons',
]

export interface FakeDb {
  tables: Record<string, Row[]>
  deleted: Array<{ table: string; ids: string[] }>
  failTable: string | null
  deleteError: { code?: string; message: string } | null
}

export function createFakeDb(): FakeDb {
  return { tables: {}, deleted: [], failTable: null, deleteError: null }
}

function matchesOr(row: Row, filter: string): boolean {
  return filter.split(',').some((part) => {
    const [col, , value] = part.split('.')
    return row[col] === value
  })
}

export function fakeClient(db: FakeDb, opts: { hidden?: string[] } = {}) {
  const hidden = opts.hidden ?? []
  return {
    from(table: string) {
      let rows = hidden.includes(table) ? [] : [...(db.tables[table] ?? [])]
      let isDelete = false
      let returnDeleted = false
      let head = false
      const result = () => {
        if (db.failTable === table) return { data: null, count: null, error: { message: 'boom' } }
        if (isDelete) {
          if (db.deleteError) return { data: null, error: db.deleteError }
          db.deleted.push({ table, ids: rows.map((r) => r.id as string) })
          db.tables[table] = (db.tables[table] ?? []).filter((r) => !rows.includes(r))
          return { data: returnDeleted ? rows : null, error: null }
        }
        return head ? { data: null, count: rows.length, error: null } : { data: rows, count: rows.length, error: null }
      }
      const builder = {
        select: (_cols?: string, o?: { head?: boolean }) => {
          if (isDelete) returnDeleted = true
          head = Boolean(o?.head)
          return builder
        },
        delete: () => {
          isDelete = true
          return builder
        },
        eq: (col: string, value: string) => {
          rows = rows.filter((r) => r[col] === value)
          return builder
        },
        in: (col: string, values: string[]) => {
          rows = rows.filter((r) => values.includes(r[col] as string))
          return builder
        },
        or: (filter: string) => {
          rows = rows.filter((r) => matchesOr(r, filter))
          return builder
        },
        limit: (n: number) => {
          rows = rows.slice(0, n)
          return builder
        },
        then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
          Promise.resolve(result()).then(resolve, reject),
      }
      return builder
    },
  }
}
