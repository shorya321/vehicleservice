/**
 * A minimal Supabase stand-in for the vehicle server actions. Each `from()` call builds a
 * query; when it is awaited, `respond` answers it from the recorded operation, filters
 * and payload. Every finished query is pushed to `calls` so tests can assert what was
 * (and was not) written.
 */

export interface FakeQuery {
  table: string
  op: 'select' | 'insert' | 'update' | 'delete'
  columns?: string
  payload?: unknown
  filters: Array<[string, string, unknown]>
}

export type Respond = (query: FakeQuery) => { data: unknown; error: unknown }

export function makeFakeClient(respond: Respond, calls: FakeQuery[], userId = 'user-1') {
  return {
    auth: { getUser: async () => ({ data: { user: { id: userId } } }) },
    from(table: string) {
      const query: FakeQuery = { table, op: 'select', filters: [] }
      const finish = () => {
        calls.push(query)
        return Promise.resolve(respond(query))
      }
      const builder: Record<string, unknown> = {
        select(columns?: string) {
          // A select after insert/update/delete is the RETURNING list, not a read.
          if (query.op === 'select') query.columns = columns
          return builder
        },
        insert(payload: unknown) {
          query.op = 'insert'
          query.payload = payload
          return builder
        },
        update(payload: unknown) {
          query.op = 'update'
          query.payload = payload
          return builder
        },
        delete() {
          query.op = 'delete'
          return builder
        },
        eq(col: string, val: unknown) {
          query.filters.push(['eq', col, val])
          return builder
        },
        neq(col: string, val: unknown) {
          query.filters.push(['neq', col, val])
          return builder
        },
        in(col: string, val: unknown) {
          query.filters.push(['in', col, val])
          return builder
        },
        not(col: string, operator: string, val: unknown) {
          query.filters.push([`not.${operator}`, col, val])
          return builder
        },
        or(expression: string) {
          query.filters.push(['or', '', expression])
          return builder
        },
        limit(count: number) {
          query.filters.push(['limit', '', count])
          return builder
        },
        single: finish,
        maybeSingle: finish,
        then: (ok: (r: unknown) => unknown, fail?: (e: unknown) => unknown) => finish().then(ok, fail),
      }
      return builder
    },
  }
}

export const VALID_VEHICLE = {
  make: 'Mercedes',
  model: 'V-Class',
  year: 2024,
  registration_number: 'AUDIT123',
  category_id: 'cat-1',
  vehicle_type_id: 'vt-1',
  is_available: true,
}
