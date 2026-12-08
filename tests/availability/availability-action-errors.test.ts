/**
 * Vendor availability actions return their refusals as { error } (vendor audit
 * 2026-12-04, #11). They used to throw, and production replaces a thrown message with
 * "An error occurred in the Server Components render...", so the vendor never learned
 * why a block was refused. Every rule is unchanged; only how the answer travels.
 */

type Result = { data: unknown; error: unknown }

const VENDOR = 'vendor-own'
const VEHICLE = 'vehicle-own'
const BLOCK = 'block-1'

let user: { id: string } | null
let vendorApp: { id: string } | null
let blockRow: { start_datetime: string } | null
let deleteError: unknown
let deleted: number
let authThrows: boolean

function makeClient() {
  return {
    auth: {
      getUser: jest.fn(async () => {
        if (authThrows) throw new Error('fetch failed: ECONNRESET auth.internal')
        return { data: { user } }
      }),
    },
    from(table: string) {
      let op = 'select'
      const resolve = (): Result => {
        if (table === 'vendor_applications') return { data: vendorApp, error: null }
        if (table === 'vehicles') return { data: { id: VEHICLE }, error: null }
        if (table === 'resource_unavailability' && op === 'delete') {
          if (!deleteError) deleted += 1
          return { data: null, error: deleteError }
        }
        if (table === 'resource_unavailability') {
          return blockRow ? { data: blockRow, error: null } : { data: null, error: { message: 'no rows' } }
        }
        return { data: null, error: { message: `unexpected ${table}` } }
      }
      const builder: Record<string, unknown> = {
        select: () => builder,
        delete: () => { op = 'delete'; return builder },
        eq: () => builder,
        single: () => Promise.resolve(resolve()),
        maybeSingle: () => Promise.resolve(resolve()),
        then: (ok: (r: Result) => unknown, fail: (e: unknown) => unknown) => Promise.resolve(resolve()).then(ok, fail),
      }
      return builder
    },
  }
}

const markUnavailable = jest.fn()
const getBusyResourceWindows = jest.fn()
const revalidatePath = jest.fn()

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
jest.mock('next/cache', () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }))

import { markResourceUnavailable, removeUnavailability } from '@/app/vendor/availability/actions'

const START = '2099-01-01T08:00:00.000Z'
const END = '2099-01-01T12:00:00.000Z'
const MARK_FALLBACK = 'Could not mark this resource unavailable. Please try again.'
const REMOVE_FALLBACK = 'Could not remove this unavailability. Please try again.'

// jest.config restores spies before each test, so the spy is made per test.
let errorSpy: jest.SpyInstance

beforeEach(() => {
  user = { id: 'user-own' }
  vendorApp = { id: VENDOR }
  blockRow = { start_datetime: START }
  deleteError = null
  deleted = 0
  authThrows = false
  markUnavailable.mockReset().mockResolvedValue(true)
  getBusyResourceWindows.mockReset().mockResolvedValue([])
  revalidatePath.mockReset()
  errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
})


const mark = (start = START, end = END) => markResourceUnavailable(VEHICLE, 'vehicle', start, end, 'maintenance')

describe('markResourceUnavailable returns refusals the vendor can read', () => {
  it('saves a free period and reports success', async () => {
    await expect(mark()).resolves.toEqual({ success: true })
    expect(markUnavailable).toHaveBeenCalledTimes(1)
    expect(revalidatePath).toHaveBeenCalledWith('/vendor/availability')
  })

  it.each([
    ['signed out', () => { user = null }, 'User not authenticated'],
    ['no vendor account', () => { vendorApp = null }, 'Vendor application not found'],
  ])('%s', async (_label, arrange, message) => {
    arrange()
    await expect(mark()).resolves.toEqual({ error: message })
    expect(markUnavailable).not.toHaveBeenCalled()
  })

  it.each([
    ['an unreadable date', 'not-a-date', END, 'Invalid unavailability period'],
    ['an end before the start', END, START, 'Unavailability must end after it starts'],
    ['an end equal to the start', START, START, 'Unavailability must end after it starts'],
    ['a past date', '2000-01-01T08:00:00.000Z', '2000-01-01T12:00:00.000Z', 'Cannot mark a resource unavailable for a past date'],
  ])('refuses %s', async (_label, start, end, message) => {
    await expect(mark(start, end)).resolves.toEqual({ error: message })
    expect(markUnavailable).not.toHaveBeenCalled()
  })

  it('names the existing block when the period is already blocked', async () => {
    getBusyResourceWindows.mockResolvedValue([{ source: 'unavailability', label: 'marked unavailable (other), 20 Dec 00:00 - 21 Dec 00:00' }])
    await expect(mark()).resolves.toEqual({
      error: 'This vehicle is already marked unavailable for part of that period: marked unavailable (other), 20 Dec 00:00 - 21 Dec 00:00',
    })
    expect(markUnavailable).not.toHaveBeenCalled()
  })

  it('names the trip when the vehicle is committed', async () => {
    getBusyResourceWindows.mockResolvedValue([{ source: 'schedule', label: 'trip INFT12260001' }])
    await expect(mark()).resolves.toEqual({ error: 'This vehicle is committed during that period: trip INFT12260001' })
  })

  it('reports a failed save', async () => {
    markUnavailable.mockResolvedValue(false)
    await expect(mark()).resolves.toEqual({ error: 'Failed to mark resource as unavailable' })
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it('hides an unexpected failure behind a plain message and logs it', async () => {
    getBusyResourceWindows.mockRejectedValue(new Error('relation "resource_schedules" timed out'))
    const result = await mark()
    expect(result).toEqual({ error: MARK_FALLBACK })
    expect(errorSpy).toHaveBeenCalled()
    expect(markUnavailable).not.toHaveBeenCalled()
  })
})

describe('removeUnavailability returns refusals the vendor can read', () => {
  it('removes an upcoming block and reports success', async () => {
    await expect(removeUnavailability(BLOCK)).resolves.toEqual({ success: true })
    expect(deleted).toBe(1)
    expect(revalidatePath).toHaveBeenCalledWith('/vendor/availability')
  })

  it.each([
    ['signed out', () => { user = null }, 'User not authenticated'],
    ['no vendor account', () => { vendorApp = null }, 'Vendor application not found'],
    ['a block that is not theirs or is gone', () => { blockRow = null }, 'Unavailability period not found'],
    ['a past block', () => { blockRow = { start_datetime: '2000-01-01T08:00:00.000Z' } }, 'Past unavailability is a record and cannot be removed'],
    ['a failed delete', () => { deleteError = { message: 'boom' } }, 'Failed to remove unavailability'],
  ])('refuses %s', async (_label, arrange, message) => {
    arrange()
    await expect(removeUnavailability(BLOCK)).resolves.toEqual({ error: message })
    expect(deleted).toBe(0)
  })

  it('hides an unexpected failure behind a plain message and logs it', async () => {
    authThrows = true
    await expect(removeUnavailability(BLOCK)).resolves.toEqual({ error: REMOVE_FALLBACK })
    expect(errorSpy).toHaveBeenCalled()
    expect(deleted).toBe(0)
  })
})
