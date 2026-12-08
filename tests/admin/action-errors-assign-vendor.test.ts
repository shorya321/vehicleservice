/**
 * Admin audit #4: Assign Vendor refusals ("not paid yet", "vendor suspended") were thrown,
 * and the modal always showed "Failed to assign booking to vendor", so the admin never
 * learned why (and production would have hidden the text anyway). They now come back as
 * `{ error }`. Whole-trip assign must count a returned `{ error }` as a failed journey:
 * before, only a rejected call counted, and a refusal would have read as success.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let paymentStatus: string | null
let suspended: boolean
let assignError: unknown
let auth: { userId: string } | { error: string }

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'bookings' && q.op === 'select') {
    return { data: paymentStatus === null ? null : { payment_status: paymentStatus }, error: null }
  }
  return { data: null, error: null }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => makeFakeClient(respond, calls, 'admin-1') }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => makeFakeClient(respond, calls) }))
jest.mock('@/lib/auth/admin-action', () => ({ requireAdminAction: async () => auth }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), updateTag: jest.fn(), unstable_cache: (fn: unknown) => fn }))
jest.mock('next/server', () => ({ after: jest.fn() }))
jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/vendor/suspension', () => ({
  ...jest.requireActual('@/lib/vendor/suspension'),
  isVendorSuspended: async () => suspended,
}))
jest.mock('@/lib/bookings/unified-service', () => ({
  createBookingAssignment: async () => ({ cancelledAssignment: null, error: assignError }),
  closeActiveAssignments: jest.fn(),
  getUnifiedBookingsList: jest.fn(),
  getUnifiedBookingDetails: jest.fn(),
}))
jest.mock('@/lib/email/services/vendor-emails', () => ({
  sendBookingAssignmentEmail: jest.fn(async () => undefined),
  sendBookingUnassignmentEmail: jest.fn(async () => undefined),
}))
jest.mock('@/lib/email/services/driver-emails', () => ({ sendDriverBookingUnassignmentEmail: jest.fn() }))

import { assignBookingToVendor } from '@/app/admin/(shell)/bookings/actions'
import { SUSPENDED_VENDOR_ADMIN_MESSAGE } from '@/lib/vendor/suspension'
import { countFailedJourneys } from '@/app/admin/(shell)/bookings/components/assign-results'

beforeEach(() => {
  calls = []
  paymentStatus = 'completed'
  suspended = false
  assignError = null
  auth = { userId: 'admin-1' }
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('assignBookingToVendor refusals come back as { error }', () => {
  it('not signed in as admin', async () => {
    auth = { error: 'Only admins can do that.' }
    await expect(assignBookingToVendor('b', 'customer', 'v')).resolves.toEqual({ error: 'Only admins can do that.' })
  })

  it('booking gone', async () => {
    paymentStatus = null
    await expect(assignBookingToVendor('b', 'customer', 'v')).resolves.toEqual({ error: 'This booking no longer exists.' })
  })

  it('customer has not paid', async () => {
    paymentStatus = 'pending'
    const result = await assignBookingToVendor('b', 'customer', 'v')
    expect(result).toEqual({ error: 'A vendor can be assigned once the customer has paid.' })
  })

  it('vendor suspended', async () => {
    suspended = true
    await expect(assignBookingToVendor('b', 'customer', 'v')).resolves.toEqual({ error: SUSPENDED_VENDOR_ADMIN_MESSAGE })
  })

  it('assignment write fails: plain message, no database text', async () => {
    assignError = { message: 'duplicate key value violates unique constraint "x"' }
    await expect(assignBookingToVendor('b', 'customer', 'v')).resolves.toEqual({
      error: 'Could not assign this booking. Please try again.',
    })
  })
})

describe('countFailedJourneys (whole-trip assign)', () => {
  const ok = { status: 'fulfilled', value: { success: true } } as const
  const refused = { status: 'fulfilled', value: { error: 'not paid' } } as const
  const crashed = { status: 'rejected', reason: new Error('network') } as const

  it('counts both a returned refusal and a failed call', () => {
    expect(countFailedJourneys([ok, refused, crashed])).toBe(2)
    expect(countFailedJourneys([ok, ok])).toBe(0)
    expect(countFailedJourneys([])).toBe(0)
  })
})
