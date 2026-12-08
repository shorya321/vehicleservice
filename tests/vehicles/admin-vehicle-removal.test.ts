/**
 * Admin vehicle delete and vendor move (vendor audit 2026-12-04, #9 follow-up).
 *
 * Admin → Vehicles deleted a vehicle with no trip check: upcoming trips silently lost
 * their vehicle (booking_assignments.vehicle_id was ON DELETE SET NULL), past trips lost
 * the record of which car did them, a direct booking made it fail with the raw database
 * text, and calendar blocks were left behind. Now, like the vendor portal:
 * - upcoming work refuses, naming the trips; any trip history refuses too;
 * - a selection is refused as a whole;
 * - database refusals become plain messages;
 * - an unused vehicle goes with its image and calendar blocks;
 * - edit refuses moving a vehicle to another vendor while it has upcoming work.
 * The admin sees every vendor, so the trip check is not scoped to one.
 */

import { makeFakeClient, VALID_VEHICLE, type FakeQuery } from './support/fake-vehicle-client'

const VENDOR = '5b4d5b6f-c17e-493c-9bc6-f9d5470ccd39'
const OTHER_VENDOR = '7a541163-e237-4b21-99dc-23f98920f668'
const V1 = '11111111-1111-4111-8111-111111111111'
const V2 = '22222222-2222-4222-8222-222222222222'
const MISSING = '33333333-3333-4333-8333-333333333333'
const HOUR = 3600_000
const IMG1 = `http://127.0.0.1:9/storage/v1/object/public/vehicles/${VENDOR}/v1.jpg`
const IMG2 = `http://127.0.0.1:9/storage/v1/object/public/vehicles/${OTHER_VENDOR}/v2.jpg`

type Row = Record<string, unknown>

const removeVehicleImage = jest.fn()
const removeVehicleImages = jest.fn()
let calls: FakeQuery[]
let role: string
let vehicles: Row[]
let assignments: Row[]
let bookings: Row[]
let direct: Row[]
let failTable: string | null
let deleteError: { code: string; message: string } | null

function matches(row: Row, q: FakeQuery): boolean {
  return q.filters.every(([op, col, val]) => {
    if (op === 'eq') return row[col] === val
    if (op === 'in') return (val as unknown[]).includes(row[col])
    return true
  })
}

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'profiles') return { data: { role }, error: null }
  if (failTable === q.table && q.op === 'select') return { data: null, error: { message: 'boom' } }
  const tables: Record<string, Row[]> = {
    vehicles,
    booking_assignments: assignments,
    bookings,
    business_bookings: [],
    vendor_direct_bookings: direct,
  }
  if (q.table === 'vehicles' && q.op === 'delete') {
    if (deleteError) return { data: null, error: deleteError }
    return { data: vehicles.filter((r) => matches(r, q)), error: null }
  }
  if (q.table === 'vehicles' && q.op === 'select' && !q.filters.some(([op]) => op === 'in')) {
    // updateAdminVehicle reads the stored row with single().
    return { data: vehicles.find((r) => matches(r, q)) ?? null, error: null }
  }
  if (q.table === 'vehicles' && q.op === 'update') return { data: { id: V1 }, error: null }
  if (q.op !== 'select') return { data: null, error: null }
  const rows = tables[q.table]
  return { data: rows ? rows.filter((r) => matches(r, q)) : null, error: null }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => makeFakeClient(respond, calls) }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => makeFakeClient(respond, calls) }))
jest.mock('@/lib/vehicles/server-storage', () => ({
  removeVehicleImage: (...a: unknown[]) => removeVehicleImage(...a),
  removeVehicleImages: (...a: unknown[]) => removeVehicleImages(...a),
}))
jest.mock('@/lib/vehicles/type-validation', () => ({
  loadValidatedVehicleType: async () => ({ type: { id: 'vt-1' } }),
}))
jest.mock('@/lib/vehicles/capacity', () => ({ resolveLuggageCapacity: () => 2 }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

import {
  bulkDeleteAdminVehicles,
  deleteAdminVehicle,
  updateAdminVehicle,
} from '@/app/admin/(shell)/vehicles/actions'

const iso = (ms: number) => new Date(ms).toISOString()
const writesTo = (table: string) => calls.filter((c) => c.table === table && c.op !== 'select')
const reads = (table: string) => calls.filter((c) => c.table === table && c.op === 'select')

function assignment(over: Row): Row {
  return {
    status: 'accepted', vendor_id: VENDOR, driver_id: null, vehicle_id: V1,
    booking_id: 'b-future', business_booking_id: null, estimated_duration_hours: 3, ...over,
  }
}

beforeEach(() => {
  calls = []
  role = 'admin'
  failTable = null
  deleteError = null
  vehicles = [
    { id: V1, business_id: VENDOR, make: 'Mercedes', model: 'V-Class', registration_number: 'DUB1', primary_image_url: IMG1 },
    { id: V2, business_id: OTHER_VENDOR, make: 'BMW', model: '7 Series', registration_number: 'DUB2', primary_image_url: IMG2 },
  ]
  assignments = []
  bookings = [
    { id: 'b-future', trip_number: 'INFT-FUTURE', booking_number: 'BK1', pickup_datetime: iso(Date.now() + 4 * 24 * HOUR) },
    { id: 'b-past', trip_number: 'INFT-PAST', booking_number: 'BK2', pickup_datetime: iso(Date.now() - 10 * 24 * HOUR) },
  ]
  direct = []
  removeVehicleImage.mockReset()
  removeVehicleImages.mockReset()
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('deleteAdminVehicle', () => {
  it('refuses a vehicle with an upcoming trip, names it, and deletes nothing', async () => {
    assignments = [assignment({})]
    const result = await deleteAdminVehicle(V1)
    expect(result.error).toBe(
      'Mercedes V-Class (DUB1) has 1 upcoming trip (INFT-FUTURE). The vendor must change the vehicle on it first, then try again.'
    )
    expect(writesTo('vehicles')).toEqual([])
    expect(removeVehicleImage).not.toHaveBeenCalled()
  })

  it('checks trips across every vendor, not only the vehicle owner', async () => {
    assignments = [assignment({ vendor_id: OTHER_VENDOR })]
    expect((await deleteAdminVehicle(V1)).error).toMatch(/INFT-FUTURE/)
    const tripRead = reads('booking_assignments')[0]
    expect(tripRead.filters.some(([, col]) => col === 'vendor_id')).toBe(false)
  })

  it.each(['completed', 'cancelled', 'rejected'])('keeps a vehicle with %s trip history', async (status) => {
    assignments = [assignment({ status, booking_id: 'b-past' })]
    expect((await deleteAdminVehicle(V1)).error).toBe(
      'Mercedes V-Class (DUB1) has trip history, so it cannot be deleted. Switch off Available to retire it instead.'
    )
    expect(writesTo('vehicles')).toEqual([])
  })

  it('keeps a vehicle any direct booking used', async () => {
    direct = [{ vendor_id: VENDOR, vehicle_id: V1, driver_id: null, reference_number: 'DB-1', booking_status: 'completed', return_datetime: iso(Date.now() - HOUR) }]
    expect((await deleteAdminVehicle(V1)).error).toMatch(/has trip history/)
    expect(writesTo('vehicles')).toEqual([])
  })

  it('deletes an unused vehicle with its image and calendar blocks', async () => {
    const result = await deleteAdminVehicle(V1)
    expect(result).toEqual({ success: true })
    expect(writesTo('vehicles')).toHaveLength(1)
    expect(removeVehicleImage).toHaveBeenCalledWith(IMG1, VENDOR)
    const blocks = writesTo('resource_unavailability')
    expect(blocks).toHaveLength(1)
    expect(blocks[0].op).toBe('delete')
    expect(blocks[0].filters).toEqual(expect.arrayContaining([['eq', 'resource_type', 'vehicle'], ['in', 'resource_id', [V1]]]))
  })

  it('refuses when the trips cannot be checked', async () => {
    failTable = 'booking_assignments'
    expect((await deleteAdminVehicle(V1)).error).toMatch(/could not check/i)
    expect(writesTo('vehicles')).toEqual([])
  })

  it('turns a database foreign-key refusal into the plain message', async () => {
    deleteError = { code: '23503', message: 'update or delete on table "vehicles" violates foreign key constraint' }
    const result = await deleteAdminVehicle(V1)
    expect(result.error).toBe(
      'Mercedes V-Class (DUB1) has trip history, so it cannot be deleted. Switch off Available to retire it instead.'
    )
    expect(removeVehicleImage).not.toHaveBeenCalled()
    expect(writesTo('resource_unavailability')).toEqual([])
  })

  it('never shows other raw database errors', async () => {
    deleteError = { code: 'XX000', message: 'internal relation detail' }
    expect((await deleteAdminVehicle(V1)).error).toBe('The vehicle could not be deleted. Please try again.')
  })

  it('reports a vehicle that no longer exists', async () => {
    expect((await deleteAdminVehicle(MISSING)).error).toBe('Vehicle not found. Refresh the page and try again.')
    expect(writesTo('vehicles')).toEqual([])
  })

  it('refuses a malformed id without querying', async () => {
    expect((await deleteAdminVehicle('not-a-uuid')).error).toBe('Vehicle not found. Refresh the page and try again.')
    expect(reads('vehicles')).toEqual([])
  })

  it('refuses non-admins', async () => {
    role = 'vendor'
    expect((await deleteAdminVehicle(V1)).error).toBe('Only admins can delete vehicles')
    expect(writesTo('vehicles')).toEqual([])
  })
})

describe('bulkDeleteAdminVehicles', () => {
  it('refuses the whole selection when one vehicle is in use', async () => {
    assignments = [assignment({ vehicle_id: V2, vendor_id: OTHER_VENDOR })]
    const result = await bulkDeleteAdminVehicles([V1, V2])
    expect(result.error).toBe(
      'Nothing was changed. BMW 7 Series (DUB2) has 1 upcoming trip (INFT-FUTURE). The vendor must change the vehicle on it first, then try again.'
    )
    expect(writesTo('vehicles')).toEqual([])
    expect(removeVehicleImages).not.toHaveBeenCalled()
  })

  it('deletes unused vehicles of different vendors, each image as its owner', async () => {
    const result = await bulkDeleteAdminVehicles([V1, V2])
    expect(result).toEqual({ success: true })
    expect(removeVehicleImages).toHaveBeenCalledWith([
      { url: IMG1, businessId: VENDOR },
      { url: IMG2, businessId: OTHER_VENDOR },
    ])
    expect(writesTo('resource_unavailability')[0].filters).toEqual(
      expect.arrayContaining([['in', 'resource_id', [V1, V2]]])
    )
  })

  it('turns a foreign-key refusal into a plain bulk message', async () => {
    deleteError = { code: '23503', message: 'violates foreign key constraint' }
    expect((await bulkDeleteAdminVehicles([V1, V2])).error).toBe(
      'Nothing was changed. One of these vehicles has trip history, so it cannot be deleted. Switch off Available to retire it instead.'
    )
  })

  it('refuses an empty selection', async () => {
    expect((await bulkDeleteAdminVehicles([])).error).toBe('No vehicles selected')
  })
})

describe('updateAdminVehicle vendor move', () => {
  const edit = (businessId: string) =>
    updateAdminVehicle(V1, { ...VALID_VEHICLE, business_id: businessId, primaryImageUrl: IMG1 })

  it('refuses moving a vehicle with an upcoming trip to another vendor', async () => {
    assignments = [assignment({})]
    const result = await edit(OTHER_VENDOR)
    expect(result.error).toBe(
      'Mercedes V-Class (AUDIT123) has 1 upcoming trip (INFT-FUTURE), so it cannot be moved to another vendor. The vendor must change the vehicle on it first, then try again.'
    )
    expect(writesTo('vehicles')).toEqual([])
  })

  it('refuses the move when the trips cannot be checked', async () => {
    failTable = 'booking_assignments'
    expect((await edit(OTHER_VENDOR)).error).toMatch(/could not check/i)
    expect(writesTo('vehicles')).toEqual([])
  })

  it('allows the move when only past trips remain', async () => {
    assignments = [assignment({ status: 'completed', booking_id: 'b-past' })]
    expect((await edit(OTHER_VENDOR)).error).toBeUndefined()
    expect(writesTo('vehicles').map((w) => w.op)).toEqual(['update'])
  })

  it('a normal edit (same vendor) skips the trip check entirely', async () => {
    assignments = [assignment({})]
    expect((await edit(VENDOR)).error).toBeUndefined()
    expect(reads('booking_assignments')).toEqual([])
    expect(writesTo('vehicles').map((w) => w.op)).toEqual(['update'])
  })
})
