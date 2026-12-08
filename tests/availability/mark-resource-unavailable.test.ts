/**
 * markResourceUnavailable must only block the caller's own drivers and vehicles.
 *
 * It used to check only that the caller was a vendor, so a request carrying another
 * vendor's driver or vehicle id saved a block on it. That block is invisible to the
 * owner (RLS shows each vendor only its own rows) yet the SECURITY DEFINER trigger on
 * vendor_direct_bookings matches by resource id alone, so the owner's offline bookings
 * for that resource were refused with no way to see or remove the cause.
 *
 * The database policy is the real guard (supabase/migrations/20261204092403_resource_rows_require_own_driver_or_vehicle.sql);
 * this check gives a clear message and stops before any availability work.
 */

type Result = { data: unknown; error: unknown }

const OWN_VENDOR = 'vendor-own'
const OWN_DRIVER = 'driver-own'
const OWN_VEHICLE = 'vehicle-own'
const OTHER_DRIVER = 'driver-other'
const OTHER_VEHICLE = 'vehicle-other'

const fleet = {
  vendor_drivers: [{ id: OWN_DRIVER, vendor_id: OWN_VENDOR }, { id: OTHER_DRIVER, vendor_id: 'vendor-other' }],
  vehicles: [{ id: OWN_VEHICLE, business_id: OWN_VENDOR }, { id: OTHER_VEHICLE, business_id: 'vendor-other' }],
}

let lookupFails = false

function makeClient() {
  return {
    auth: { getUser: jest.fn().mockResolvedValue({ data: { user: { id: 'user-own' } } }) },
    from(table: string) {
      const filters: Array<[string, unknown]> = []
      const resolve = (): Result => {
        if (table === 'vendor_applications') return { data: { id: OWN_VENDOR }, error: null }
        if (table === 'vendor_drivers' || table === 'vehicles') {
          if (lookupFails) return { data: null, error: { message: 'connection reset' } }
          const row = (fleet[table] as Array<Record<string, unknown>>).find((r) =>
            filters.every(([col, val]) => r[col] === val)
          )
          return { data: row ? { id: row.id } : null, error: null }
        }
        return { data: null, error: { message: `unexpected table ${table}` } }
      }
      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: (col: string, val: unknown) => {
          filters.push([col, val])
          return builder
        },
        single: () => Promise.resolve(resolve()),
        maybeSingle: () => Promise.resolve(resolve()),
      }
      return builder
    },
  }
}

const markUnavailable = jest.fn()
const getBusyResourceWindows = jest.fn()

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => makeClient() }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: jest.fn() }))
jest.mock('@/lib/availability/service', () => ({
  AvailabilityService: { markUnavailable: (...args: unknown[]) => markUnavailable(...args) },
}))
jest.mock('@/lib/availability/direct-bookings', () => ({}))
jest.mock('@/lib/availability/pending-assignments', () => ({}))
jest.mock('@/lib/vendor/direct-bookings/availability', () => ({
  getBusyResourceWindows: (...args: unknown[]) => getBusyResourceWindows(...args),
}))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

import { markResourceUnavailable } from '@/app/vendor/availability/actions'

const START = '2099-01-01T08:00:00.000Z'
const END = '2099-01-01T12:00:00.000Z'

const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined)

beforeEach(() => {
  lookupFails = false
  markUnavailable.mockReset().mockResolvedValue(true)
  getBusyResourceWindows.mockReset().mockResolvedValue([])
  errorSpy.mockClear()
})

afterAll(() => errorSpy.mockRestore())

describe('markResourceUnavailable ownership', () => {
  it.each([
    ['another vendor\'s driver', OTHER_DRIVER, 'driver' as const],
    ['another vendor\'s vehicle', OTHER_VEHICLE, 'vehicle' as const],
    ['an own driver sent as a vehicle', OWN_DRIVER, 'vehicle' as const],
    ['an own vehicle sent as a driver', OWN_VEHICLE, 'driver' as const],
  ])('refuses %s and saves nothing', async (_label, resourceId, resourceType) => {
    // Returned, not thrown: production hides thrown messages (#11).
    await expect(
      markResourceUnavailable(resourceId, resourceType, START, END, 'other')
    ).resolves.toEqual({ error: `This ${resourceType} is not in your fleet` })

    expect(getBusyResourceWindows).not.toHaveBeenCalled()
    expect(markUnavailable).not.toHaveBeenCalled()
  })

  it.each([
    ['driver', OWN_DRIVER, 'driver' as const],
    ['vehicle', OWN_VEHICLE, 'vehicle' as const],
  ])('blocks an own %s', async (_label, resourceId, resourceType) => {
    await expect(
      markResourceUnavailable(resourceId, resourceType, START, END, 'maintenance')
    ).resolves.toEqual({ success: true })

    expect(markUnavailable).toHaveBeenCalledWith(
      resourceId, resourceType, OWN_VENDOR, new Date(START), new Date(END), 'maintenance', undefined
    )
  })

  it('fails closed when ownership cannot be checked', async () => {
    lookupFails = true

    await expect(
      markResourceUnavailable(OWN_DRIVER, 'driver', START, END, 'leave')
    ).resolves.toEqual({ error: 'Could not verify this resource. Please try again.' })

    expect(markUnavailable).not.toHaveBeenCalled()
  })
})
