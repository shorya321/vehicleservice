/**
 * Vendor "Mark Completed" (vendor audit 2026-12-04, #6 and #7).
 *
 * #6: a trip could be completed before it happened. One click on a January booking set it
 * completed, freed the driver and vehicle for other bookings, and took away the customer's
 * and business's cancel option. Completion now waits for the pickup time.
 *
 * #7: a booking admin had already cancelled could be flipped to completed when its
 * assignment was left accepted, which also blocks the admin refund (refund needs cancelled).
 *
 * Write order matters because of database triggers: rolling an assignment back to accepted
 * re-sends "vendor accepted" notices, and rolling a booking back from completed tells the
 * customer it un-finished. So every refusal happens before any write, the assignment is
 * claimed first (scoped to this vendor and accepted), and the booking write is guarded.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

const VENDOR = '5b4d5b6f-c17e-493c-9bc6-f9d5470ccd39'
const ASSIGNMENT = 'assign-1'
const HOUR = 60 * 60 * 1000

let userCalls: FakeQuery[]
let adminCalls: FakeQuery[]
let assignmentRow: Record<string, unknown>
let assignmentUpdatedRows: Array<{ id: string }>
let bookingUpdatedRows: Array<{ id: string }>
let booking: {
  id: string
  bookingType: 'customer' | 'business'
  bookingStatus: string
  pickupDatetime: string
}

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'vendor_applications') return { data: { id: VENDOR }, error: null }
  if (q.table === 'booking_assignments') {
    if (q.op === 'update') return { data: assignmentUpdatedRows, error: null }
    return { data: assignmentRow, error: null }
  }
  if (q.table === 'bookings' || q.table === 'business_bookings') {
    if (q.op === 'update') return { data: bookingUpdatedRows, error: null }
  }
  return { data: null, error: null }
}

jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => makeFakeClient(respond, userCalls, 'user-anshul'),
}))
jest.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => makeFakeClient(respond, adminCalls),
}))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))
jest.mock('@/lib/bookings/unified-service', () => ({
  getBookingFromAssignment: async () => booking,
}))
jest.mock('@/lib/availability/service', () => ({
  AvailabilityService: { removeSchedule: jest.fn(async () => undefined) },
}))
jest.mock('@/lib/vendor/direct-bookings/availability', () => ({
  findResourceConflicts: async () => ({ vehicle: [], driver: [] }),
  getBusyResourceWindows: async () => [],
}))
jest.mock('@/lib/vendor/suspension', () => ({
  isVendorSuspended: async () => false,
  SUSPENDED_VENDOR_MESSAGE: 'suspended',
}))
jest.mock('@/lib/email/services/driver-emails', () => ({ sendDriverBookingAssignmentEmail: jest.fn() }))
jest.mock('@/lib/email/services/booking-emails', () => ({ sendBookingDriverAssignedEmail: jest.fn() }))
jest.mock('@/lib/business/email/services/business-emails', () => ({
  sendBusinessCustomerDriverAssignedEmail: jest.fn(),
  sendBusinessCustomerBookingCompletedEmail: jest.fn(),
  sendBusinessBookingStatusUpdateEmail: jest.fn(),
}))
jest.mock('@/lib/business/email/notify', () => ({
  notifyBusinessDriverAssigned: jest.fn(),
  notifyBusinessVendorRejected: jest.fn(),
}))
jest.mock('@/lib/business/email/recipients', () => ({
  buildBusinessSideRecipients: jest.fn(),
  loadBookingCreatorById: jest.fn(),
}))

import { completeBooking } from '@/app/vendor/bookings/actions'
import { pickupTimeReached } from '@/lib/vendor/bookings/completion'

const writes = (calls: FakeQuery[]) => calls.filter((c) => c.op !== 'select')
const filter = (q: FakeQuery, op: string, col: string) =>
  q.filters.find(([o, c]) => o === op && c === col)?.[2]

function removeSchedule(): jest.Mock {
  return jest.requireMock('@/lib/availability/service').AvailabilityService.removeSchedule
}

beforeEach(() => {
  userCalls = []
  adminCalls = []
  assignmentUpdatedRows = [{ id: ASSIGNMENT }]
  bookingUpdatedRows = [{ id: 'booking-1' }]
  assignmentRow = { vendor_id: VENDOR, status: 'accepted' }
  booking = {
    id: 'booking-1',
    bookingType: 'customer',
    bookingStatus: 'confirmed',
    pickupDatetime: new Date(Date.now() - 3 * HOUR).toISOString(),
  }
  removeSchedule().mockClear()
  jest.spyOn(console, 'log').mockImplementation(() => undefined)
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('pickupTimeReached', () => {
  const now = Date.parse('2027-01-21T06:00:00Z')

  it('is false before the pickup time', () => {
    expect(pickupTimeReached('2027-01-21T06:00:01Z', now)).toBe(false)
  })

  it('is true at and after the pickup time', () => {
    expect(pickupTimeReached('2027-01-21T06:00:00Z', now)).toBe(true)
    expect(pickupTimeReached('2027-01-21T05:00:00Z', now)).toBe(true)
  })

  it('does not block on a missing or unreadable time', () => {
    expect(pickupTimeReached(null, now)).toBe(true)
    expect(pickupTimeReached('not a date', now)).toBe(true)
  })
})

describe('completeBooking: refusals write nothing', () => {
  it('refuses a trip whose pickup time is still ahead (A, B)', async () => {
    booking = { ...booking, pickupDatetime: '2027-01-21T06:00:00Z' }

    await expect(completeBooking(ASSIGNMENT)).resolves.toEqual({ error: expect.stringMatching(/after its pickup time/i) })
    expect(writes(adminCalls)).toEqual([])
    expect(writes(userCalls)).toEqual([])
    expect(removeSchedule()).not.toHaveBeenCalled()
  })

  it('refuses 20 minutes before pickup (K)', async () => {
    booking = { ...booking, pickupDatetime: new Date(Date.now() + 20 * 60 * 1000).toISOString() }

    await expect(completeBooking(ASSIGNMENT)).resolves.toEqual({ error: expect.stringMatching(/after its pickup time/i) })
    expect(writes(adminCalls)).toEqual([])
  })

  it.each(['cancelled', 'refunded'])('refuses a %s booking even with its assignment still accepted (D)', async (status) => {
    booking = { ...booking, bookingStatus: status }

    await expect(completeBooking(ASSIGNMENT)).resolves.toEqual({ error: expect.stringMatching(/cancelled/i) })
    expect(writes(adminCalls)).toEqual([])
    expect(removeSchedule()).not.toHaveBeenCalled()
  })

  it('still refuses an assignment that is no longer accepted (H)', async () => {
    assignmentRow = { vendor_id: VENDOR, status: 'cancelled' }

    await expect(completeBooking(ASSIGNMENT)).resolves.toEqual({ error: expect.stringMatching(/can no longer be completed \(cancelled\)/) })
    expect(writes(adminCalls)).toEqual([])
  })

  it('refuses another vendor\'s assignment', async () => {
    assignmentRow = { vendor_id: 'someone-else', status: 'accepted' }

    await expect(completeBooking(ASSIGNMENT)).resolves.toEqual({ error: expect.stringMatching(/Unauthorized/) })
    expect(writes(adminCalls)).toEqual([])
  })
})

describe('completeBooking: a trip that has started (C)', () => {
  it('claims the assignment first, scoped to this vendor and accepted, then the booking, guarded', async () => {
    await expect(completeBooking(ASSIGNMENT)).resolves.toEqual({ success: true })

    const [assignmentWrite, bookingWrite, ...rest] = writes(adminCalls)
    expect(rest).toEqual([])

    expect(assignmentWrite.table).toBe('booking_assignments')
    expect(assignmentWrite.payload).toMatchObject({ status: 'completed' })
    expect(filter(assignmentWrite, 'eq', 'id')).toBe(ASSIGNMENT)
    expect(filter(assignmentWrite, 'eq', 'vendor_id')).toBe(VENDOR)
    expect(filter(assignmentWrite, 'eq', 'status')).toBe('accepted')

    expect(bookingWrite.table).toBe('bookings')
    expect(bookingWrite.payload).toMatchObject({ booking_status: 'completed' })
    expect(filter(bookingWrite, 'eq', 'id')).toBe('booking-1')
    expect(filter(bookingWrite, 'not.in', 'booking_status')).toBe('(cancelled,refunded)')

    expect(writes(userCalls)).toEqual([])
    expect(removeSchedule()).toHaveBeenCalledWith(ASSIGNMENT)
  })

  it('writes the business table for a business booking', async () => {
    booking = { ...booking, bookingType: 'business' }
    await completeBooking(ASSIGNMENT)

    expect(writes(adminCalls)[1].table).toBe('business_bookings')
  })

  it('refuses a double click without touching the booking', async () => {
    assignmentUpdatedRows = []

    await expect(completeBooking(ASSIGNMENT)).resolves.toEqual({ error: expect.stringMatching(/can no longer be completed/i) })
    expect(writes(adminCalls).map((w) => w.table)).toEqual(['booking_assignments'])
    expect(removeSchedule()).not.toHaveBeenCalled()
  })

  it('closes the assignment as cancelled when the booking was cancelled in between', async () => {
    bookingUpdatedRows = []

    await expect(completeBooking(ASSIGNMENT)).resolves.toEqual({ error: expect.stringMatching(/cancelled/i) })

    const [, , close, ...rest] = writes(adminCalls)
    expect(rest).toEqual([])
    expect(close.table).toBe('booking_assignments')
    expect(close.payload).toMatchObject({ status: 'cancelled' })
    expect(filter(close, 'eq', 'id')).toBe(ASSIGNMENT)
    expect(filter(close, 'eq', 'status')).toBe('completed')
    // The booking is cancelled, so its holds are released just as admin's cancel would.
    expect(removeSchedule()).toHaveBeenCalledWith(ASSIGNMENT)
  })
})
