/**
 * Vendors no longer write booking_assignments with their own token (2026-12-04).
 *
 * The "Vendors can manage their assignments" policy was FOR ALL, so any vendor could
 * insert, update or delete assignment rows straight through the REST API and skip every
 * check in these actions: self-assign a booking, mark a trip completed, borrow another
 * vendor's driver, delete history. The policy is now SELECT only, so the server actions
 * write with the service role, scoped by vendor_id and the expected status, and treat
 * "no row changed" as a refusal instead of a silent success.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

const VENDOR = '5b4d5b6f-c17e-493c-9bc6-f9d5470ccd39'
const ASSIGNMENT = 'assign-1'

let userCalls: FakeQuery[]
let adminCalls: FakeQuery[]
let assignmentRow: Record<string, unknown>
/** Rows the admin client reports as changed by an assignment update. */
let updatedRows: Array<{ id: string }>
/** Pickup of the booking behind the assignment. Far future by default, so the clock never matters. */
let pickupDatetime: string
/** Fields of the selected driver row that a test changes (vendor audit #9). */
let driverOverride: Record<string, unknown>

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'vendor_applications') return { data: { id: VENDOR, business_name: 'Anshul' }, error: null }
  if (q.table === 'vendor_drivers') {
    return { data: { id: 'drv-1', vendor_id: VENDOR, first_name: 'A', last_name: 'B', email: null, phone: '1', ...driverOverride }, error: null }
  }
  if (q.table === 'vehicles') return { data: { id: 'veh-1', business_id: VENDOR, make: 'M', model: 'V' }, error: null }
  if (q.table === 'booking_assignments') {
    if (q.op === 'update') return { data: updatedRows, error: null }
    return { data: assignmentRow, error: null }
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
  getBookingFromAssignment: async () => ({
    id: 'booking-1',
    bookingType: 'customer',
    pickupDatetime,
    durationHours: null,
    customerEmail: null,
  }),
}))
jest.mock('@/lib/availability/service', () => ({
  AvailabilityService: {
    createSchedule: jest.fn(async () => true),
    updateScheduleWindow: jest.fn(async () => 1),
  },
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

import {
  acceptAndAssignResources,
  rejectAssignment,
  updateAssignmentDuration,
} from '@/app/vendor/bookings/actions'

const assignmentWrites = (calls: FakeQuery[]) =>
  calls.filter((c) => c.table === 'booking_assignments' && c.op !== 'select')

const filter = (q: FakeQuery, op: string, col: string) =>
  q.filters.find(([o, c]) => o === op && c === col)?.[2]

beforeEach(() => {
  userCalls = []
  adminCalls = []
  updatedRows = [{ id: ASSIGNMENT }]
  pickupDatetime = '2099-01-10T06:00:00Z'
  driverOverride = { is_active: true, employment_status: 'active' }
  assignmentRow = {
    id: ASSIGNMENT,
    vendor_id: VENDOR,
    status: 'pending',
    driver_id: 'drv-1',
    vehicle_id: 'veh-1',
    completed_at: null,
    cancelled_at: null,
    estimated_duration_hours: 3,
  }
  jest.spyOn(console, 'log').mockImplementation(() => undefined)
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('acceptAndAssignResources', () => {
  it('writes with the service role, scoped to this vendor and an open status', async () => {
    await acceptAndAssignResources(ASSIGNMENT, 'drv-1', 'veh-1', 3)

    expect(assignmentWrites(userCalls)).toEqual([])
    const [write] = assignmentWrites(adminCalls)
    expect(write.op).toBe('update')
    expect(filter(write, 'eq', 'id')).toBe(ASSIGNMENT)
    expect(filter(write, 'eq', 'vendor_id')).toBe(VENDOR)
    expect(filter(write, 'in', 'status')).toEqual(['pending', 'accepted'])
    expect(write.payload).toMatchObject({ driver_id: 'drv-1', vehicle_id: 'veh-1', status: 'accepted' })
  })

  it('still lets Change Assignment re-run on an accepted booking', async () => {
    assignmentRow = { ...assignmentRow, status: 'accepted' }
    await expect(acceptAndAssignResources(ASSIGNMENT, 'drv-1', 'veh-1', 3)).resolves.toMatchObject({ success: true })
  })

  // Vendor audit 2026-12-04 #8: an offer whose pickup has passed was still acceptable. The
  // acceptance emailed the customer and driver about a trip already over, held resources in
  // the past, and the hourly auto-complete job then booked it as a fulfilled trip.
  it('refuses a pending offer once its pickup time has passed, and writes nothing', async () => {
    const { AvailabilityService } = jest.requireMock('@/lib/availability/service')
    const { sendBookingDriverAssignedEmail } = jest.requireMock('@/lib/email/services/booking-emails')
    AvailabilityService.createSchedule.mockClear()
    sendBookingDriverAssignedEmail.mockClear()
    pickupDatetime = new Date(Date.now() - 3 * 24 * 3600_000).toISOString()

    await expect(acceptAndAssignResources(ASSIGNMENT, 'drv-1', 'veh-1', 3)).resolves.toEqual({ error: expect.stringMatching(/pickup time has passed/i) })
    expect(assignmentWrites(adminCalls)).toEqual([])
    expect(AvailabilityService.createSchedule).not.toHaveBeenCalled()
    expect(sendBookingDriverAssignedEmail).not.toHaveBeenCalled()
  })

  it('refuses a pending offer exactly at its pickup time', async () => {
    pickupDatetime = new Date(Date.now() - 1000).toISOString()
    await expect(acceptAndAssignResources(ASSIGNMENT, 'drv-1', 'veh-1', 3)).resolves.toEqual({ error: expect.stringMatching(/pickup time has passed/i) })
  })

  it('still accepts a pending offer whose pickup is a minute away', async () => {
    pickupDatetime = new Date(Date.now() + 60_000).toISOString()
    await expect(acceptAndAssignResources(ASSIGNMENT, 'drv-1', 'veh-1', 3)).resolves.toMatchObject({ success: true })
  })

  it('still lets Change Assignment swap the driver on an accepted trip after pickup', async () => {
    assignmentRow = { ...assignmentRow, status: 'accepted' }
    pickupDatetime = new Date(Date.now() - 3600_000).toISOString()
    await expect(acceptAndAssignResources(ASSIGNMENT, 'drv-1', 'veh-1', 3)).resolves.toMatchObject({ success: true })
  })

  // Vendor audit #9: an assign dialog opened before the driver was deleted or terminated
  // could still put that driver on a trip.
  it.each([
    ['deleted', { is_active: false, employment_status: 'terminated' }],
    ['terminated', { is_active: true, employment_status: 'terminated' }],
  ])('refuses a %s driver and writes nothing', async (_label, override) => {
    driverOverride = override
    await expect(acceptAndAssignResources(ASSIGNMENT, 'drv-1', 'veh-1', 3)).resolves.toEqual({ error: expect.stringMatching(/no longer active/i) })
    expect(assignmentWrites(adminCalls)).toEqual([])
  })

  it('refuses, and reserves nothing, when the row closed after the check', async () => {
    const { AvailabilityService } = jest.requireMock('@/lib/availability/service')
    AvailabilityService.createSchedule.mockClear()
    updatedRows = []

    await expect(acceptAndAssignResources(ASSIGNMENT, 'drv-1', 'veh-1', 3)).resolves.toEqual({ error: expect.stringMatching(/no longer open/i) })
    expect(AvailabilityService.createSchedule).not.toHaveBeenCalled()
  })
})

describe('rejectAssignment', () => {
  it('writes with the service role, only while still pending', async () => {
    await rejectAssignment(ASSIGNMENT, 'No car')

    expect(assignmentWrites(userCalls)).toEqual([])
    const [write] = assignmentWrites(adminCalls)
    expect(filter(write, 'eq', 'vendor_id')).toBe(VENDOR)
    expect(filter(write, 'eq', 'status')).toBe('pending')
    expect(write.payload).toMatchObject({ status: 'rejected', rejection_reason: 'No car' })
  })

  it('refuses when the row changed after the check', async () => {
    updatedRows = []
    await expect(rejectAssignment(ASSIGNMENT)).resolves.toEqual({ error: expect.stringMatching(/no longer be rejected/i) })
  })
})

describe('updateAssignmentDuration', () => {
  beforeEach(() => {
    assignmentRow = { ...assignmentRow, status: 'accepted' }
  })

  it('writes with the service role, scoped to this vendor and accepted', async () => {
    await updateAssignmentDuration(ASSIGNMENT, 5)

    expect(assignmentWrites(userCalls)).toEqual([])
    const [write] = assignmentWrites(adminCalls)
    expect(write.payload).toEqual({ estimated_duration_hours: 5 })
    expect(filter(write, 'eq', 'vendor_id')).toBe(VENDOR)
    expect(filter(write, 'eq', 'status')).toBe('accepted')
  })

  it('returns the duration rule message, not a generic one, for an out-of-range duration', async () => {
    await expect(updateAssignmentDuration(ASSIGNMENT, 0)).resolves.toEqual({ error: 'Minimum 1 hour' })
    await expect(acceptAndAssignResources(ASSIGNMENT, 'drv-1', 'veh-1', 99)).resolves.toEqual({
      error: expect.stringMatching(/^Maximum \d+ hours$/),
    })
    expect(assignmentWrites(adminCalls)).toEqual([])
  })

  it('refuses, and moves no schedule, when the row closed after the check', async () => {
    const { AvailabilityService } = jest.requireMock('@/lib/availability/service')
    AvailabilityService.updateScheduleWindow.mockClear()
    updatedRows = []

    await expect(updateAssignmentDuration(ASSIGNMENT, 5)).resolves.toEqual({ error: expect.stringMatching(/no longer accepted/i) })
    expect(AvailabilityService.updateScheduleWindow).not.toHaveBeenCalled()
  })

  it('puts the old duration back with the service role when the schedule move fails', async () => {
    const { AvailabilityService } = jest.requireMock('@/lib/availability/service')
    AvailabilityService.updateScheduleWindow.mockRejectedValueOnce(new Error('calendar down'))

    // An unexpected failure is logged on the server; the vendor gets a plain message (#11).
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    await expect(updateAssignmentDuration(ASSIGNMENT, 5)).resolves.toEqual({
      error: 'Could not change the booking duration. Please try again.',
    })
    expect(errorSpy).toHaveBeenCalledWith('[vendor] updateAssignmentDuration failed:', expect.any(Error))

    expect(assignmentWrites(userCalls)).toEqual([])
    const writes = assignmentWrites(adminCalls)
    expect(writes.map((w) => w.payload)).toEqual([
      { estimated_duration_hours: 5 },
      { estimated_duration_hours: 3 },
    ])
    expect(filter(writes[1], 'eq', 'vendor_id')).toBe(VENDOR)
  })
})
