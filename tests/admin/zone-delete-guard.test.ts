/**
 * Bulk zone delete used to skip the checks single delete runs. Deleting a zone
 * cascades its zone_pricing rows and sets locations.zone_id NULL, so a bulk
 * delete silently wiped pricing and unzoned every location in the zone, with a
 * "N zones deleted" toast. A zone with bookings failed with the raw Postgres
 * foreign-key text instead. Reproduced in the browser on 2026-12-03.
 *
 * Now both deletes refuse a zone that has locations, pricing or bookings, and
 * bulk delete is all or nothing.
 */
type Row = Record<string, string | null>

const db: Record<string, Row[]> = {}
const deleted: string[][] = []
let failTable: string | null = null
let deleteError: { code: string; message: string } | null = null

function matchesOr(row: Row, filter: string): boolean {
  return filter.split(',').some((part) => {
    const [col, , value] = part.split('.')
    return row[col] === value
  })
}

function query(table: string) {
  let rows = [...(db[table] ?? [])]
  let isDelete = false
  const builder = {
    select: () => builder,
    delete: () => {
      isDelete = true
      return builder
    },
    eq: (col: string, value: string) => {
      rows = rows.filter((r) => r[col] === value)
      return isDelete ? finish() : builder
    },
    in: (col: string, values: string[]) => {
      rows = rows.filter((r) => values.includes(r[col] as string))
      return isDelete ? finish() : builder
    },
    or: (filter: string) => {
      rows = rows.filter((r) => matchesOr(r, filter))
      return builder
    },
    limit: (n: number) => {
      rows = rows.slice(0, n)
      return builder
    },
    then: (resolve: (v: unknown) => unknown) => resolve(result()),
  }
  function result() {
    if (failTable === table) return { data: null, error: { message: 'boom' } }
    return { data: rows, error: null }
  }
  function finish() {
    if (deleteError) return Promise.resolve({ error: deleteError })
    deleted.push(rows.map((r) => r.id as string))
    db[table] = (db[table] ?? []).filter((r) => !rows.includes(r))
    return Promise.resolve({ error: null })
  }
  return builder
}

jest.mock('next/cache', () => ({ revalidatePath: () => {} }))
jest.mock('@/lib/auth/admin-action', () => ({ requireAdminAction: async () => ({ userId: 'admin-1' }) }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }))
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ from: query }) }))

import { bulkDeleteZones, deleteZone } from '@/app/admin/(shell)/zones/actions'

const EMPTY = '11111111-1111-4111-8111-111111111111'
const WITH_LOCATION = '22222222-2222-4222-8222-222222222222'
const WITH_PRICING = '33333333-3333-4333-8333-333333333333'
const WITH_BOOKING = '44444444-4444-4444-8444-444444444444'
const EMPTY_2 = '55555555-5555-4555-8555-555555555555'

beforeEach(() => {
  failTable = null
  deleteError = null
  deleted.length = 0
  db.zones = [
    { id: EMPTY, name: 'Empty' },
    { id: WITH_LOCATION, name: 'Marina' },
    { id: WITH_PRICING, name: 'Deira' },
    { id: WITH_BOOKING, name: 'Airport' },
    { id: EMPTY_2, name: 'Empty Two' },
  ]
  db.locations = [{ id: 'l1', zone_id: WITH_LOCATION }]
  db.zone_pricing = [{ id: 'p1', from_zone_id: 'other', to_zone_id: WITH_PRICING }]
  db.bookings = [{ id: 'b1', from_zone_id: WITH_BOOKING, to_zone_id: null }]
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

describe('bulkDeleteZones', () => {
  it('deletes zones that are not in use', async () => {
    expect(await bulkDeleteZones([EMPTY, EMPTY_2])).toEqual({ success: true, count: 2 })
    expect(deleted).toEqual([[EMPTY, EMPTY_2]])
  })

  it.each([
    ['locations', WITH_LOCATION, 'Marina (locations)'],
    ['pricing', WITH_PRICING, 'Deira (pricing)'],
    ['bookings', WITH_BOOKING, 'Airport (bookings)'],
  ])('refuses a zone with %s and deletes nothing, not even the empty one', async (_use, id, label) => {
    const result = await bulkDeleteZones([EMPTY, id])
    expect(result).toEqual({ error: expect.stringContaining(label) })
    expect(deleted).toEqual([])
  })

  it('names every blocked zone with its reasons', async () => {
    const result = (await bulkDeleteZones([WITH_LOCATION, WITH_PRICING, WITH_BOOKING, EMPTY])) as { error: string }
    expect(result.error).toContain("Can't delete 3 zones still in use")
    expect(result.error).toContain('Marina (locations)')
    expect(result.error).toContain('Deira (pricing)')
    expect(result.error).toContain('Airport (bookings)')
    expect(deleted).toEqual([])
  })

  it('refuses when a check cannot run, rather than deleting blind', async () => {
    failTable = 'zone_pricing'
    expect(await bulkDeleteZones([EMPTY])).toEqual({ error: expect.stringContaining('Could not check') })
    expect(deleted).toEqual([])
  })

  it('rejects an empty or malformed id list', async () => {
    expect(await bulkDeleteZones([])).toEqual({ error: 'No zones selected' })
    expect(await bulkDeleteZones(['not-a-uuid'])).toEqual({ error: 'Invalid zone selection' })
    expect(deleted).toEqual([])
  })

  it('turns a foreign-key failure into a readable message', async () => {
    deleteError = { code: '23503', message: 'update or delete on table "zones" violates foreign key constraint' }
    const result = (await bulkDeleteZones([EMPTY])) as { error: string }
    expect(result.error).not.toContain('foreign key')
    expect(result.error).toContain('still in use')
  })
})

describe('deleteZone', () => {
  it('keeps its existing messages for locations and pricing', async () => {
    expect(await deleteZone(WITH_LOCATION)).toEqual({ error: 'Cannot delete zone with assigned locations' })
    expect(await deleteZone(WITH_PRICING)).toEqual({ error: 'Cannot delete zone with pricing rules' })
    expect(deleted).toEqual([])
  })

  it('refuses a zone with bookings with a readable message', async () => {
    expect(await deleteZone(WITH_BOOKING)).toEqual({ error: 'Cannot delete zone with bookings' })
    expect(deleted).toEqual([])
  })

  it('refuses when a check cannot run', async () => {
    failTable = 'locations'
    expect(await deleteZone(EMPTY)).toEqual({ error: expect.stringContaining('Could not check') })
    expect(deleted).toEqual([])
  })

  it('still deletes an empty zone', async () => {
    expect(await deleteZone(EMPTY)).toEqual({ success: true })
    expect(deleted).toEqual([[EMPTY]])
  })
})
