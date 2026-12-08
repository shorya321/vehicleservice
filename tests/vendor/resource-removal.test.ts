/**
 * Removing a driver or vehicle that still has work (vendor audit 2026-12-04, #9).
 *
 * Deleting a vehicle cleared it off accepted trips without a word (booking_assignments
 * FK was ON DELETE SET NULL), left its holds behind, and failed with a raw foreign-key
 * error when a direct booking had ever used it. Deleting or terminating a driver hid them
 * while upcoming trips still named them. Now:
 * - a driver cannot be deleted or terminated while they have upcoming work;
 * - a vehicle cannot be deleted while it has upcoming work, nor once it has any trip
 *   history (that history keeps its vehicle); it is retired with Available instead;
 * - bulk actions refuse as a whole, so nothing is half done;
 * - the vendor comes from the login, never from the browser.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

const VENDOR = '5b4d5b6f-c17e-493c-9bc6-f9d5470ccd39'
const OTHER_VENDOR = '7a541163-e237-4b21-99dc-23f98920f668'
const HOUR = 3600_000

type Row = Record<string, unknown>

let calls: FakeQuery[]
let drivers: Row[]
let vehicles: Row[]
let assignments: Row[]
let bookings: Row[]
let businessBookings: Row[]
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
  if (failTable === q.table) return { data: null, error: { message: 'boom' } }
  if (q.table === 'vendor_applications') return { data: { id: VENDOR }, error: null }
  if (q.op === 'delete' && q.table === 'vehicles' && deleteError) return { data: null, error: deleteError }
  if (q.op !== 'select') return { data: null, error: null }
  const tables: Record<string, Row[]> = {
    vendor_drivers: drivers,
    vehicles,
    booking_assignments: assignments,
    bookings,
    business_bookings: businessBookings,
    vendor_direct_bookings: direct,
  }
  const rows = tables[q.table]
  // updateDriver reads the current status with maybeSingle(): one row, not a list.
  // So does the licence lookup (audit follow-up #3).
  if (
    q.table === 'vendor_drivers' &&
    (q.columns === 'employment_status' || q.columns === 'id, vendor_id, is_active, first_name, last_name')
  ) {
    return { data: drivers.find((r) => matches(r, q)) ?? null, error: null }
  }
  return { data: rows ? rows.filter((r) => matches(r, q)) : null, error: null }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => makeFakeClient(respond, calls) }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => makeFakeClient(respond, calls) }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))
jest.mock('next/navigation', () => ({ redirect: jest.fn() }))
jest.mock('@/lib/vehicles/server-storage', () => ({
  removeVehicleImage: jest.fn(),
  removeVehicleImages: jest.fn(),
}))

import {
  bulkDeleteDrivers,
  bulkUpdateDriverStatus,
  deleteDriver,
  updateDriver,
  updateDriverStatus,
} from '@/app/vendor/drivers/actions'
import { bulkDeleteVehicles, deleteVehicle } from '@/app/vendor/vehicles/actions'
import { removalBlockMessage } from '@/lib/vendor/resources/removal-guard'

const iso = (ms: number) => new Date(ms).toISOString()
const writesTo = (table: string) => calls.filter((c) => c.table === table && c.op !== 'select')

function accepted(over: Row): Row {
  return { status: 'accepted', vendor_id: VENDOR, driver_id: null, vehicle_id: null, booking_id: null, business_booking_id: null, estimated_duration_hours: 3, ...over }
}

function driverForm(status: string): FormData {
  const f = new FormData()
  for (const [k, v] of Object.entries({
    first_name: 'Vikas', last_name: 'K', phone: '+971500000001', license_number: 'L1',
    license_expiry: '2030-01-01', employment_status: status, is_available: 'true',
  })) f.set(k, v)
  return f
}

beforeEach(() => {
  calls = []
  failTable = null
  deleteError = null
  drivers = [
    { id: 'drv-1', vendor_id: VENDOR, first_name: 'Vikas', last_name: 'K', employment_status: 'active' },
    { id: 'drv-2', vendor_id: VENDOR, first_name: 'Ravi', last_name: 'S', employment_status: 'active' },
  ]
  vehicles = [
    { id: 'veh-1', business_id: VENDOR, make: 'Mercedes', model: 'V-Class', registration_number: 'DUB1', primary_image_url: null },
    { id: 'veh-2', business_id: VENDOR, make: 'BMW', model: '7 Series', registration_number: 'DUB2', primary_image_url: null },
  ]
  assignments = []
  bookings = [
    { id: 'b-future', trip_number: 'INFT-FUTURE', booking_number: 'BK1', pickup_datetime: iso(Date.now() + 4 * 24 * HOUR) },
    { id: 'b-past', trip_number: 'INFT-PAST', booking_number: 'BK2', pickup_datetime: iso(Date.now() - 10 * 24 * HOUR) },
    { id: 'b-now', trip_number: 'INFT-NOW', booking_number: 'BK3', pickup_datetime: iso(Date.now() - HOUR) },
  ]
  businessBookings = [
    { id: 'bb-future', trip_number: 'INFT-BIZ', booking_number: 'BB1', pickup_datetime: iso(Date.now() + 2 * 24 * HOUR) },
  ]
  direct = []
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('removalBlockMessage', () => {
  it('allows a driver or vehicle with no work', () => {
    expect(removalBlockMessage('driver', 'delete', 'Vikas K', [])).toBeNull()
    expect(removalBlockMessage('vehicle', 'delete', 'BMW', [])).toBeNull()
  })

  it('names upcoming trips, at most three, for a driver', () => {
    const work = ['A', 'B', 'C', 'D'].map((ref) => ({ ref, upcoming: true }))
    expect(removalBlockMessage('driver', 'delete', 'Vikas K', work)).toBe(
      'Vikas K has 4 upcoming trips (A, B, C and 1 more). Change the driver on them first, then try again.'
    )
  })

  it('lets a driver go when only past trips remain', () => {
    expect(removalBlockMessage('driver', 'delete', 'Vikas K', [{ ref: 'OLD', upcoming: false }])).toBeNull()
  })

  it('words termination as well as deletion', () => {
    expect(removalBlockMessage('driver', 'terminate', 'Vikas K', [{ ref: 'T1', upcoming: true }])).toBe(
      'Vikas K has 1 upcoming trip (T1), so they cannot be marked terminated. Change the driver on it first, then try again.'
    )
  })

  it('keeps a vehicle with only trip history, pointing at Available', () => {
    expect(removalBlockMessage('vehicle', 'delete', 'BMW 7 Series (DUB2)', [{ ref: 'OLD', upcoming: false }])).toBe(
      'BMW 7 Series (DUB2) has trip history, so it cannot be deleted. Switch off Available to retire it instead.'
    )
  })
})

describe('deleteDriver', () => {
  it('refuses while an accepted trip is still ahead, and changes nothing', async () => {
    assignments = [accepted({ driver_id: 'drv-1', booking_id: 'b-future' })]
    const result = await deleteDriver('drv-1')
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/Vikas K has 1 upcoming trip \(INFT-FUTURE\)/)
    expect(writesTo('vendor_drivers')).toEqual([])
  })

  it('refuses during a trip in progress (pickup passed, not yet ended)', async () => {
    assignments = [accepted({ driver_id: 'drv-1', booking_id: 'b-now' })]
    expect((await deleteDriver('drv-1')).error).toMatch(/INFT-NOW/)
  })

  it('counts business trips too', async () => {
    assignments = [accepted({ driver_id: 'drv-1', business_booking_id: 'bb-future' })]
    expect((await deleteDriver('drv-1')).error).toMatch(/INFT-BIZ/)
  })

  it('refuses while an open direct booking is ahead', async () => {
    direct = [{ vendor_id: VENDOR, driver_id: 'drv-1', vehicle_id: 'veh-1', reference_number: 'DB-1', booking_status: 'confirmed', return_datetime: iso(Date.now() + 5 * HOUR) }]
    expect((await deleteDriver('drv-1')).error).toMatch(/DB-1/)
  })

  it('ignores finished, cancelled and past work', async () => {
    assignments = [accepted({ driver_id: 'drv-1', booking_id: 'b-past' })]
    direct = [
      { vendor_id: VENDOR, driver_id: 'drv-1', vehicle_id: 'veh-1', reference_number: 'DB-C', booking_status: 'cancelled', return_datetime: iso(Date.now() + 5 * HOUR) },
      { vendor_id: VENDOR, driver_id: 'drv-1', vehicle_id: 'veh-1', reference_number: 'DB-OLD', booking_status: 'confirmed', return_datetime: iso(Date.now() - 5 * HOUR) },
    ]
    const result = await deleteDriver('drv-1')
    expect(result).toEqual({ success: true, error: null })
    expect(writesTo('vendor_drivers')).toHaveLength(1)
  })

  it('refuses when the trips cannot be checked', async () => {
    failTable = 'booking_assignments'
    const result = await deleteDriver('drv-1')
    expect(result.error).toMatch(/could not check/i)
    expect(writesTo('vendor_drivers')).toEqual([])
  })
})

describe('bulkDeleteDrivers', () => {
  it('refuses as a whole when any driver still has work', async () => {
    assignments = [accepted({ driver_id: 'drv-2', booking_id: 'b-future' })]
    const result = await bulkDeleteDrivers(['drv-1', 'drv-2'])
    expect(result.error).toMatch(/Nothing was changed/)
    expect(result.error).toMatch(/Ravi S has 1 upcoming trip/)
    expect(writesTo('vendor_drivers')).toEqual([])
  })

  it('deletes all when none has work', async () => {
    expect(await bulkDeleteDrivers(['drv-1', 'drv-2'])).toEqual({ success: true, error: null })
  })
})

describe('terminating a driver', () => {
  beforeEach(() => {
    assignments = [accepted({ driver_id: 'drv-1', booking_id: 'b-future' })]
  })

  it('updateDriverStatus refuses terminated while work is ahead', async () => {
    expect((await updateDriverStatus('drv-1', 'terminated')).error).toMatch(/cannot be marked terminated/)
    expect(writesTo('vendor_drivers')).toEqual([])
  })

  it('updateDriverStatus still allows on leave (temporary, trips stay theirs)', async () => {
    expect(await updateDriverStatus('drv-1', 'on_leave')).toEqual({ success: true, error: null })
  })

  it('bulkUpdateDriverStatus refuses terminated as a whole', async () => {
    expect((await bulkUpdateDriverStatus(['drv-1', 'drv-2'], 'terminated')).error).toMatch(/Vikas K/)
    expect(writesTo('vendor_drivers')).toEqual([])
  })

  it('updateDriver refuses a change to terminated', async () => {
    expect((await updateDriver('drv-1', driverForm('terminated'))).error).toMatch(/cannot be marked terminated/)
    expect(writesTo('vendor_drivers')).toEqual([])
  })

  it('updateDriver still saves other edits of an active driver with trips', async () => {
    expect((await updateDriver('drv-1', driverForm('active'))).error).toBeNull()
  })

  it('updateDriver still saves edits of a driver already terminated', async () => {
    drivers = drivers.map((d) => (d.id === 'drv-1' ? { ...d, employment_status: 'terminated' } : d))
    expect((await updateDriver('drv-1', driverForm('terminated'))).error).toBeNull()
  })
})

describe('deleteVehicle', () => {
  it('refuses while an accepted trip is ahead, naming it', async () => {
    assignments = [accepted({ vehicle_id: 'veh-1', booking_id: 'b-future' })]
    const result = await deleteVehicle('veh-1', VENDOR)
    expect(result.error).toBe(
      'Mercedes V-Class (DUB1) has 1 upcoming trip (INFT-FUTURE). Change the vehicle on it first, then try again.'
    )
    expect(writesTo('vehicles')).toEqual([])
  })

  it('refuses a vehicle with only past trips, keeping that history', async () => {
    assignments = [{ ...accepted({ vehicle_id: 'veh-1', booking_id: 'b-past' }), status: 'completed' }]
    expect((await deleteVehicle('veh-1', VENDOR)).error).toMatch(/has trip history.*Switch off Available/)
    expect(writesTo('vehicles')).toEqual([])
  })

  it('refuses a vehicle a direct booking used, instead of the raw database error', async () => {
    direct = [{ vendor_id: VENDOR, driver_id: 'drv-1', vehicle_id: 'veh-1', reference_number: 'DB-OLD', booking_status: 'completed', return_datetime: iso(Date.now() - 20 * 24 * HOUR) }]
    expect((await deleteVehicle('veh-1', VENDOR)).error).toMatch(/has trip history/)
  })

  it('deletes a vehicle that was never used, with its calendar blocks', async () => {
    expect(await deleteVehicle('veh-2', VENDOR)).toEqual({ success: true })
    expect(writesTo('vehicles')).toHaveLength(1)
    const [blocks] = writesTo('resource_unavailability')
    expect(blocks.op).toBe('delete')
    expect(blocks.filters).toEqual(expect.arrayContaining([
      ['eq', 'vendor_id', VENDOR],
      ['eq', 'resource_type', 'vehicle'],
      ['in', 'resource_id', ['veh-2']],
    ]))
  })

  it('turns a foreign-key refusal (trip added meanwhile) into the plain message', async () => {
    deleteError = { code: '23503', message: 'violates foreign key constraint "vendor_direct_bookings_vehicle_id_fkey"' }
    const result = await deleteVehicle('veh-2', VENDOR)
    expect(result.error).toMatch(/has trip history/)
    expect(result.error).not.toMatch(/foreign key/)
  })

  it('refuses another vendor\'s business id without reading its trips', async () => {
    const result = await deleteVehicle('veh-1', OTHER_VENDOR)
    expect(result.error).toMatch(/not found/i)
    expect(calls.some((c) => c.table === 'booking_assignments')).toBe(false)
    expect(writesTo('vehicles')).toEqual([])
  })
})

describe('bulkDeleteVehicles', () => {
  it('refuses as a whole when any vehicle has work or history', async () => {
    assignments = [accepted({ vehicle_id: 'veh-1', booking_id: 'b-future' })]
    const result = await bulkDeleteVehicles(['veh-1', 'veh-2'], VENDOR)
    expect(result.error).toMatch(/Nothing was changed/)
    expect(result.error).toMatch(/Mercedes V-Class \(DUB1\)/)
    expect(writesTo('vehicles')).toEqual([])
  })

  it('deletes unused vehicles', async () => {
    expect(await bulkDeleteVehicles(['veh-1', 'veh-2'], VENDOR)).toEqual({ success: true })
  })
})
