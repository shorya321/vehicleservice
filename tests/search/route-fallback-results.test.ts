/**
 * The route fallback of getSearchResults: origin and destination both resolve, but no
 * active zone price exists for the pair, so the zone branch falls through and a routeId
 * search is answered from the route.
 *
 * The page renders only `vehicleTypes`, which come from `vehicle_types`. The branch also
 * used to query `vehicles` joined to `vendor_applications!inner` to build a `vehicles` list
 * nothing reads. Pinned here:
 * - that list is no longer fetched (one wasted query per search, and since the public
 *   vendor_applications policy was dropped it is always empty for guests anyway);
 * - a failing vehicles query can no longer blank the page: it used to return early with
 *   no `vehicleTypes`, so the customer saw no cars;
 * - the zone branch, which serves every search on today's data, is unchanged.
 *
 * Supabase is a table-driven fake: each table answers from `tables`, and every table
 * touched is recorded.
 */

type Result = { data: unknown; error: unknown }
type Resolver = (ops: Array<[string, unknown[]]>) => Result

const createClient = jest.fn()
jest.mock('@/lib/supabase/server', () => ({ createClient: () => createClient() }))

import { getSearchResults } from '@/app/search/results/actions'

const ORIGIN = 'loc-origin'
const DEST = 'loc-dest'
const ZONE_A = 'zone-a'
const ZONE_B = 'zone-b'
const ROUTE = 'route-1'

const VEHICLE_TYPES = [
  {
    id: 'vt-sedan', name: 'Toyota Camry', slug: 'toyota-camry', passenger_capacity: 3,
    luggage_capacity: 2, description: 'Sedan', category_id: 'cat-exec', image_url: null,
    price_multiplier: 1, vehicle_categories: { id: 'cat-exec', name: 'Executive', slug: 'executive', sort_order: 1 },
  },
  {
    id: 'vt-van', name: 'Mercedes V-Class', slug: 'v-class', passenger_capacity: 6,
    luggage_capacity: 5, description: 'Van', category_id: 'cat-van', image_url: null,
    price_multiplier: 1.6, vehicle_categories: { id: 'cat-van', name: 'Mini Vans', slug: 'mini-vans', sort_order: 2 },
  },
]

function makeClient(tables: Record<string, Resolver>, touched: string[]) {
  return {
    auth: { getUser: jest.fn().mockResolvedValue({ data: { user: null } }) },
    from(table: string) {
      touched.push(table)
      const ops: Array<[string, unknown[]]> = []
      const resolve = (): Result =>
        (tables[table] ?? (() => ({ data: null, error: { message: `unexpected table ${table}` } })))(ops)
      const builder: Record<string, unknown> = {
        then: (ok: (r: Result) => unknown, fail?: (e: unknown) => unknown) =>
          Promise.resolve(resolve()).then(ok, fail),
        single: () => Promise.resolve(resolve()),
        maybeSingle: () => Promise.resolve(resolve()),
      }
      for (const name of ['select', 'eq', 'in', 'gte', 'order', 'limit', 'neq', 'or']) {
        builder[name] = (...args: unknown[]) => {
          ops.push([name, args])
          return builder
        }
      }
      return builder
    },
  }
}

const eqValue = (ops: Array<[string, unknown[]]>, col: string) =>
  ops.find(([op, args]) => op === 'eq' && args[0] === col)?.[1][1]

/** Origin and destination are zoned; whether the pair is priced decides the branch. */
function baseTables(opts: { zonePriced: boolean; vehiclesFail?: boolean }): Record<string, Resolver> {
  return {
    locations: (ops) => {
      const id = eqValue(ops, 'id')
      const zone_id = id === ORIGIN ? ZONE_A : ZONE_B
      return { data: { id, name: id === ORIGIN ? 'Atlantis' : 'Marina Walk', zone_id }, error: null }
    },
    zones: () => ({
      data: [
        { id: ZONE_A, name: 'Palm', slug: 'palm', description: null },
        { id: ZONE_B, name: 'Marina', slug: 'marina', description: null },
      ],
      error: null,
    }),
    zone_pricing: () =>
      opts.zonePriced
        ? { data: { base_price: 100, currency: 'AED' }, error: null }
        : { data: null, error: { code: 'PGRST116', message: 'no rows' } },
    routes: () => ({
      data: { id: ROUTE, route_name: 'Atlantis to Marina Walk', distance_km: 12, estimated_duration_minutes: 25 },
      error: null,
    }),
    vehicle_types: () => ({ data: VEHICLE_TYPES, error: null }),
    vehicle_categories: () => ({ data: [], error: null }),
    vehicles: () =>
      opts.vehiclesFail
        ? { data: null, error: { message: 'statement timeout' } }
        : { data: [], error: null },
  }
}

const routeSearch = () =>
  getSearchResults({ originId: ORIGIN, destinationId: DEST, routeId: ROUTE, date: new Date('2026-12-20'), passengers: 2 })

let touched: string[]
const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined)

beforeEach(() => {
  touched = []
  createClient.mockReset()
  errorSpy.mockClear()
})

afterAll(() => errorSpy.mockRestore())

describe('getSearchResults route fallback', () => {
  it('returns the vehicle types the page renders', async () => {
    createClient.mockImplementation(async () => makeClient(baseTables({ zonePriced: false }), touched))

    const result = await routeSearch()

    expect(result?.type).toBe('route')
    expect(result?.routeId).toBe(ROUTE)
    expect(result?.routeName).toBe('Atlantis to Marina Walk')
    expect(result?.distance).toBe(12)
    // passengers=2: both types seat the party. No zone price, so the 50 AED default applies.
    expect(result?.vehicleTypes?.map((vt) => [vt.name, vt.price])).toEqual([
      ['Toyota Camry', 50],
      ['Mercedes V-Class', 80],
    ])
    expect(result?.vehicleTypesByCategory?.map((c) => c.categoryName)).toEqual(['Executive', 'Mini Vans'])
  })

  it('does not query vehicles or vendor data it never displays', async () => {
    createClient.mockImplementation(async () => makeClient(baseTables({ zonePriced: false }), touched))

    const result = await routeSearch()

    expect(touched).not.toContain('vehicles')
    expect(touched).not.toContain('vehicle_categories')
    expect(result).not.toHaveProperty('vehicles')
    expect(result).not.toHaveProperty('vehiclesByCategory')
  })

  it('still shows vehicle types when the vehicles table is failing', async () => {
    createClient.mockImplementation(
      async () => makeClient(baseTables({ zonePriced: false, vehiclesFail: true }), touched)
    )

    const result = await routeSearch()

    expect(result?.type).toBe('route')
    expect(result?.vehicleTypes?.map((vt) => vt.name)).toEqual(['Toyota Camry', 'Mercedes V-Class'])
  })
})

describe('getSearchResults zone branch (unchanged)', () => {
  it('answers a priced zone pair from the zone path without touching routes or vehicles', async () => {
    createClient.mockImplementation(async () => makeClient(baseTables({ zonePriced: true }), touched))

    const result = await routeSearch()

    expect(result?.type).toBe('zone')
    expect(result?.zone?.basePrice).toBe(100)
    expect(result?.vehicleTypes?.length).toBeGreaterThan(0)
    expect(touched).not.toContain('routes')
    expect(touched).not.toContain('vehicles')
  })
})
