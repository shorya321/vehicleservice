/**
 * The public zone page (/zones/[slug]) reads its data through app/zones/[slug]/actions.ts.
 *
 * Two faults this guards against:
 * - A price row pointing at a zone the visitor may not read (turned off) comes back with
 *   `to_zone: null`; reading `.id` from it crashed the whole page with a 500.
 * - The page only shows how many pickup points the zone has, but it downloaded every row,
 *   which timed out on big zones and was capped at 1,000 rows when it did answer.
 */
jest.mock('server-only', () => ({}), { virtual: true })

interface Recorded {
  table: string
  columns?: string
  options?: { count?: string; head?: boolean }
  filters: Array<[string, string, unknown]>
  ordered: boolean
}

type Answer = { data?: unknown; error?: unknown; count?: number | null }

let answer: (q: Recorded) => Answer = () => ({ data: [], error: null })
const calls: Recorded[] = []

function fakeClient() {
  return {
    from(table: string) {
      const q: Recorded = { table, filters: [], ordered: false }
      const finish = () => {
        calls.push(q)
        const a = answer(q)
        return Promise.resolve({ data: a.data ?? null, error: a.error ?? null, count: a.count ?? null })
      }
      const builder: Record<string, unknown> = {
        select(columns?: string, options?: { count?: string; head?: boolean }) {
          q.columns = columns
          q.options = options
          return builder
        },
        eq(col: string, val: unknown) { q.filters.push(['eq', col, val]); return builder },
        neq(col: string, val: unknown) { q.filters.push(['neq', col, val]); return builder },
        order() { q.ordered = true; return builder },
        single: finish,
        then: (ok: (r: unknown) => unknown, fail?: (e: unknown) => unknown) => finish().then(ok, fail),
      }
      return builder
    },
  }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => fakeClient() }))

import * as zoneData from '@/app/zones/[slug]/actions'

const ZONE = 'zone-from'

function pricing(id: string, toZone: unknown, basePrice = 100) {
  return { id, from_zone_id: ZONE, to_zone_id: id, base_price: basePrice, currency: 'AED', is_active: true, to_zone: toZone }
}

const activeZone = (id: string, name = `Zone ${id}`) => ({ id, name, slug: `slug-${id}`, description: null, is_active: true })

beforeEach(() => {
  calls.length = 0
  answer = () => ({ data: [], error: null })
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('getDestinationZones', () => {
  it('skips a price row whose destination zone the visitor cannot read, instead of crashing', async () => {
    answer = () => ({ data: [pricing('a', activeZone('a')), pricing('hidden', null), pricing('b', activeZone('b'))] })

    const result = await zoneData.getDestinationZones(ZONE)

    expect(result.map((d) => d.id)).toEqual(['a', 'b'])
  })

  it('skips a destination zone that is turned off, so admins see the same list as visitors', async () => {
    const off = { ...activeZone('off'), is_active: false }
    answer = () => ({ data: [pricing('a', activeZone('a')), pricing('off', off)] })

    const result = await zoneData.getDestinationZones(ZONE)

    expect(result.map((d) => d.id)).toEqual(['a'])
  })

  it('asks for the destination zone active flag so it can filter on it', async () => {
    await zoneData.getDestinationZones(ZONE)

    const q = calls.find((c) => c.table === 'zone_pricing')
    expect(q?.columns).toMatch(/to_zone:zones!zone_pricing_to_zone_id_fkey\([^)]*is_active/)
  })

  it('keeps every visible destination, in the order the database returned, with its price', async () => {
    answer = () => ({ data: [pricing('a', activeZone('a', 'Alpha'), 80), pricing('b', activeZone('b', 'Beta'), 120)] })

    const result = await zoneData.getDestinationZones(ZONE)

    expect(result).toEqual([
      { id: 'a', name: 'Alpha', slug: 'slug-a', description: null, basePrice: 80, currency: 'AED' },
      { id: 'b', name: 'Beta', slug: 'slug-b', description: null, basePrice: 120, currency: 'AED' },
    ])
  })

  it('keeps the existing filters: this zone, no self-transfer, active prices only', async () => {
    await zoneData.getDestinationZones(ZONE)

    const q = calls.find((c) => c.table === 'zone_pricing')
    expect(q?.filters).toEqual(
      expect.arrayContaining([
        ['eq', 'from_zone_id', ZONE],
        ['neq', 'to_zone_id', ZONE],
        ['eq', 'is_active', true],
      ]),
    )
  })

  it('returns no destinations when every destination is hidden', async () => {
    answer = () => ({ data: [pricing('hidden', null)] })

    await expect(zoneData.getDestinationZones(ZONE)).resolves.toEqual([])
  })

  it('returns no destinations and logs when the query fails', async () => {
    answer = () => ({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } })

    await expect(zoneData.getDestinationZones(ZONE)).resolves.toEqual([])
    expect(console.error).toHaveBeenCalled()
  })
})

describe('getZoneLocationCount', () => {
  it('asks the database for a count only, without downloading the location rows', async () => {
    answer = () => ({ count: 4747 })

    await zoneData.getZoneLocationCount(ZONE)

    const q = calls.find((c) => c.table === 'locations')
    expect(q?.options).toEqual({ count: 'exact', head: true })
    expect(q?.ordered).toBe(false)
  })

  it('counts only the active locations of this zone', async () => {
    answer = () => ({ count: 1 })

    await zoneData.getZoneLocationCount(ZONE)

    const q = calls.find((c) => c.table === 'locations')
    expect(q?.filters).toEqual(
      expect.arrayContaining([
        ['eq', 'zone_id', ZONE],
        ['eq', 'is_active', true],
      ]),
    )
  })

  it('returns the full count, past the 1,000 row limit of a normal read', async () => {
    answer = () => ({ count: 4747 })

    await expect(zoneData.getZoneLocationCount(ZONE)).resolves.toBe(4747)
  })

  it('returns 0 for a zone with no locations', async () => {
    answer = () => ({ count: 0 })

    await expect(zoneData.getZoneLocationCount(ZONE)).resolves.toBe(0)
  })

  it('returns 0 and logs when the count fails, instead of crashing the page', async () => {
    answer = () => ({ count: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } })

    await expect(zoneData.getZoneLocationCount(ZONE)).resolves.toBe(0)
    expect(console.error).toHaveBeenCalled()
  })
})
