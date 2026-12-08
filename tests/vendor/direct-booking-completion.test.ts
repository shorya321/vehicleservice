/**
 * Offline (direct) bookings could be marked Completed before the trip happened
 * (vendor audit 2026-12-04, follow-up #1). A completed booking stops holding its vehicle
 * and driver, so the slot could be double-sold, and the customer was emailed that a trip
 * a week away was "Completed". All three writers (create, edit, row menu) now refuse
 * Completed until the pickup time, the same rule as assigned bookings (#6).
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

const VENDOR = '5b4d5b6f-c17e-493c-9bc6-f9d5470ccd39'
const VEHICLE = 'fa57b52c-6490-4916-b1ff-b5984d4985db'
const DRIVER = 'dc5ce89e-29a6-437e-847e-c99b1b8d6a44'
const BOOKING = 'ed8383e6-2426-43d0-af6e-0314dde14412'

// 14:00 Dubai on 8 Dec 2026.
const NOW = Date.parse('2026-12-08T10:00:00Z')

let calls: FakeQuery[]
let storedRow: { booking_status: string; driver_id: string; pickup_datetime: string } | null

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'vendor_applications') return { data: { id: VENDOR }, error: null }
  if (q.table === 'vehicles') return { data: { id: VEHICLE }, error: null }
  if (q.table === 'vendor_drivers') return { data: { id: DRIVER }, error: null }
  if (q.table === 'vendor_direct_bookings') {
    if (q.op === 'insert') return { data: { id: BOOKING, reference_number: 'DB-1' }, error: null }
    if (q.op === 'update') return { data: null, error: null }
    return { data: storedRow, error: null }
  }
  return { data: null, error: null }
}

jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => makeFakeClient(respond, calls, 'user-anshul'),
}))
jest.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => makeFakeClient(respond, calls),
}))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))
jest.mock('@/lib/vendor/suspension', () => ({ isVendorSuspended: async () => false }))
jest.mock('@/lib/vendor/direct-bookings/availability', () => ({
  findResourceConflicts: async () => ({ vehicle: [], driver: [] }),
  getFleetAvailability: async () => ({ vehicles: [], drivers: [] }),
  isOverlapError: () => false,
}))
jest.mock('@/lib/vendor/direct-bookings/email-payload', () => ({
  getDirectBookingEmailPayload: async () => null,
}))
jest.mock('@/lib/email/services/direct-booking-emails', () => ({
  sendDirectBookingCustomerCancelledEmail: jest.fn(),
  sendDirectBookingCustomerConfirmationEmail: jest.fn(),
  sendDirectBookingCustomerStatusUpdateEmail: jest.fn(),
  sendDirectBookingDriverAssignmentEmail: jest.fn(),
}))

import {
  createDirectBooking,
  updateDirectBooking,
  updateDirectBookingStatus,
} from '@/app/vendor/direct-bookings/actions'
import {
  directCompletionAllowed,
  EARLY_COMPLETION_MESSAGE,
} from '@/lib/vendor/direct-bookings/completion'
import type { DirectBookingMutationInput } from '@/lib/vendor/direct-bookings/schema'

const bookingWrites = () =>
  calls.filter((c) => c.table === 'vendor_direct_bookings' && c.op !== 'select')

/** Dubai wall clock, as the form sends it. */
function input(
  status: DirectBookingMutationInput['booking_status'],
  pickupDate: string,
  pickupTime: string
): DirectBookingMutationInput {
  return {
    customer_name: 'AUDIT TEST',
    customer_phone: '+971500000000',
    customer_email: 'audit-test@example.invalid',
    customer_notes: '',
    vehicle_id: VEHICLE,
    driver_id: DRIVER,
    pickup_date: pickupDate,
    pickup_time: pickupTime,
    return_date: '2026-12-31',
    return_time: '23:00',
    pickup_location: 'AUDIT TEST pickup',
    dropoff_location: '',
    total_price: 100,
    amount_paid: 0,
    payment_status: 'unpaid',
    payment_method: '',
    booking_status: status,
    cancellation_reason: '',
    internal_notes: '',
  }
}

beforeEach(() => {
  calls = []
  storedRow = null
  jest.spyOn(Date, 'now').mockReturnValue(NOW)
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

describe('directCompletionAllowed', () => {
  it('refuses Completed before the pickup time', () => {
    expect(directCompletionAllowed('completed', '2026-12-08T10:00:01Z', NOW)).toBe(false)
    expect(directCompletionAllowed('completed', '2026-12-15T06:00:00Z', NOW)).toBe(false)
  })

  it('allows Completed from the pickup time onward', () => {
    expect(directCompletionAllowed('completed', '2026-12-08T10:00:00Z', NOW)).toBe(true)
    expect(directCompletionAllowed('completed', '2026-12-01T06:00:00Z', NOW)).toBe(true)
  })

  it.each(['pending', 'confirmed', 'in_progress', 'cancelled'])(
    'never blocks %s, whatever the pickup time',
    (status) => {
      expect(directCompletionAllowed(status, '2026-12-15T06:00:00Z', NOW)).toBe(true)
    }
  )
})

describe('createDirectBooking', () => {
  it('refuses a future trip created as Completed, before any write', async () => {
    const result = await createDirectBooking(input('completed', '2026-12-15', '10:00'))
    expect(result).toEqual({ error: EARLY_COMPLETION_MESSAGE })
    expect(bookingWrites()).toHaveLength(0)
  })

  it('still records a trip that already happened as Completed', async () => {
    const result = await createDirectBooking(input('completed', '2026-12-08', '13:00'))
    expect(result.success).toBe(true)
    expect(bookingWrites()).toHaveLength(1)
  })

  it('creates a future Confirmed trip as before', async () => {
    const result = await createDirectBooking(input('confirmed', '2026-12-15', '10:00'))
    expect(result.success).toBe(true)
  })
})

describe('updateDirectBooking (edit form)', () => {
  beforeEach(() => {
    storedRow = { booking_status: 'confirmed', driver_id: DRIVER, pickup_datetime: '2026-12-15T06:00:00Z' }
  })

  it('refuses setting a future trip to Completed, before any write', async () => {
    const result = await updateDirectBooking(BOOKING, input('completed', '2026-12-15', '10:00'))
    expect(result).toEqual({ error: EARLY_COMPLETION_MESSAGE })
    expect(bookingWrites()).toHaveLength(0)
  })

  it('refuses moving a completed trip\'s pickup into the future', async () => {
    storedRow = { booking_status: 'completed', driver_id: DRIVER, pickup_datetime: '2026-12-01T06:00:00Z' }
    const result = await updateDirectBooking(BOOKING, input('completed', '2026-12-20', '09:00'))
    expect(result).toEqual({ error: EARLY_COMPLETION_MESSAGE })
    expect(bookingWrites()).toHaveLength(0)
  })

  it('allows Completed at exactly the pickup time (14:00 Dubai)', async () => {
    const result = await updateDirectBooking(BOOKING, input('completed', '2026-12-08', '14:00'))
    expect(result.success).toBe(true)
    expect(bookingWrites()).toHaveLength(1)
  })

  it('edits other details of a completed past trip as before', async () => {
    storedRow = { booking_status: 'completed', driver_id: DRIVER, pickup_datetime: '2026-12-01T06:00:00Z' }
    const result = await updateDirectBooking(BOOKING, input('completed', '2026-12-01', '10:00'))
    expect(result.success).toBe(true)
  })

  it('edits a future In Progress trip as before', async () => {
    const result = await updateDirectBooking(BOOKING, input('in_progress', '2026-12-15', '10:00'))
    expect(result.success).toBe(true)
  })
})

describe('updateDirectBookingStatus (row menu)', () => {
  it('refuses Completed before the stored pickup time, before any write', async () => {
    storedRow = { booking_status: 'confirmed', driver_id: DRIVER, pickup_datetime: '2026-12-15T06:00:00Z' }
    const result = await updateDirectBookingStatus(BOOKING, 'completed')
    expect(result).toEqual({ error: EARLY_COMPLETION_MESSAGE })
    expect(bookingWrites()).toHaveLength(0)
  })

  it('reads the pickup time scoped to this vendor', async () => {
    storedRow = { booking_status: 'confirmed', driver_id: DRIVER, pickup_datetime: '2026-12-15T06:00:00Z' }
    await updateDirectBookingStatus(BOOKING, 'completed')
    const read = calls.find((c) => c.table === 'vendor_direct_bookings' && c.op === 'select')
    expect(read?.columns).toContain('pickup_datetime')
    expect(read?.filters).toEqual(expect.arrayContaining([['eq', 'id', BOOKING], ['eq', 'vendor_id', VENDOR]]))
  })

  it('completes a trip whose pickup time has passed', async () => {
    storedRow = { booking_status: 'in_progress', driver_id: DRIVER, pickup_datetime: '2026-12-08T09:00:00Z' }
    const result = await updateDirectBookingStatus(BOOKING, 'completed')
    expect(result.success).toBe(true)
    expect(bookingWrites()).toHaveLength(1)
  })

  it('completes at exactly the pickup time', async () => {
    storedRow = { booking_status: 'confirmed', driver_id: DRIVER, pickup_datetime: '2026-12-08T10:00:00Z' }
    const result = await updateDirectBookingStatus(BOOKING, 'completed')
    expect(result.success).toBe(true)
  })

  it('refuses Completed when the booking is not found, instead of reporting success', async () => {
    storedRow = null
    const result = await updateDirectBookingStatus(BOOKING, 'completed')
    expect(result.error).toBeTruthy()
    expect(bookingWrites()).toHaveLength(0)
  })

  it.each(['pending', 'confirmed', 'in_progress'] as const)(
    'still moves a future trip to %s',
    async (status) => {
      storedRow = { booking_status: 'completed', driver_id: DRIVER, pickup_datetime: '2026-12-15T06:00:00Z' }
      const result = await updateDirectBookingStatus(BOOKING, status)
      expect(result.success).toBe(true)
      expect(bookingWrites()).toHaveLength(1)
    }
  )
})
