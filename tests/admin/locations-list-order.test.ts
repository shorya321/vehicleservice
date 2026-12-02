/**
 * The two admin location lists sort by name, and how they ask for that sort
 * decides which query plan Postgres picks on the 111k-row locations table.
 *
 * With the btree index on locations(name), a plain `ORDER BY name LIMIT 10`
 * reads the first ten rows straight from the index: the unfiltered list drops
 * from a full-table sort (9s cold, past the 8s statement timeout) to a few ms.
 *
 * A search must NOT take that path. For `name/city/address ILIKE '%term%'`
 * Postgres guesses ~500 matches, so it walks the name index expecting to find
 * ten quickly; when the term matches nothing it visits every row (measured
 * 0.46s -> 1.0s warm, worse cold). Asking for NULLS FIRST, which an ascending
 * nulls-last btree cannot serve, keeps the search on the trigram indexes it
 * uses today. `name` is NOT NULL, so the rows come back in exactly the same
 * order either way.
 *
 * What is pinned, for both lists:
 * 1. No search: `order('name', { ascending: true })`, no nullsFirst.
 * 2. With search: `order('name', { ascending: true, nullsFirst: true })`.
 */

jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

const requireAdminAction = jest.fn()
jest.mock('@/lib/auth/admin-action', () => ({ requireAdminAction: () => requireAdminAction() }))

type Call = { method: string; args: unknown[] }
let calls: Call[] = []

/** A chainable query stub that records every builder call; awaiting it yields an empty page. */
function makeClient() {
  const result = { data: [], error: null, count: 0 }
  const chain: Record<string, unknown> = new Proxy(
    {},
    {
      get(_target, prop: string) {
        if (prop === 'then') return (resolve: (v: typeof result) => unknown) => resolve(result)
        return (...args: unknown[]) => {
          calls.push({ method: prop, args })
          return chain
        }
      },
    },
  )
  return { from: (table: string) => (calls.push({ method: 'from', args: [table] }), chain) }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => makeClient() }))

import { getLocations } from '@/app/admin/(shell)/locations/actions'
import { getLocationsWithZones } from '@/app/admin/(shell)/zones/[id]/locations/actions'

function nameOrders(): unknown[][] {
  return calls.filter((c) => c.method === 'order' && c.args[0] === 'name').map((c) => c.args)
}

beforeEach(() => {
  calls = []
  requireAdminAction.mockResolvedValue({ user: { id: 'admin' } })
})

describe('admin All Locations list (getLocations)', () => {
  it('sorts the unfiltered list by name so the name index serves it', async () => {
    await getLocations({ page: 1, limit: 10 })
    expect(nameOrders()).toEqual([['name', { ascending: true }]])
  })

  it('sorts a search NULLS FIRST so it keeps the trigram plan', async () => {
    await getLocations({ search: 'marina', page: 1, limit: 10 })
    expect(nameOrders()).toEqual([['name', { ascending: true, nullsFirst: true }]])
  })

  it('keeps the plain sort when only non-search filters are set', async () => {
    await getLocations({ status: 'active', page: 2, limit: 10 })
    expect(nameOrders()).toEqual([['name', { ascending: true }]])
  })
})

describe('admin zone Location Assignment list (getLocationsWithZones)', () => {
  it('sorts the unfiltered list by name so the name index serves it', async () => {
    await getLocationsWithZones({ page: 1 })
    expect(nameOrders()).toEqual([['name', { ascending: true }]])
  })

  it('sorts a search NULLS FIRST so it keeps the trigram plan', async () => {
    await getLocationsWithZones({ search: 'mall', page: 1 })
    expect(nameOrders()).toEqual([['name', { ascending: true, nullsFirst: true }]])
  })

  it('keeps the plain sort for a zone filter without a search', async () => {
    await getLocationsWithZones({ zoneFilter: 'unassigned', page: 1 })
    expect(nameOrders()).toEqual([['name', { ascending: true }]])
  })
})
