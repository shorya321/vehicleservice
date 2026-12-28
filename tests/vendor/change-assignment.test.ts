/**
 * "Change Assignment" on an accepted trip (vendor audit 2026-12-04, follow-up #2).
 *
 * The dialog opened empty at 3 hours whatever the trip held. Re-picking the same driver and
 * car and saving cut a 6-hour hold to 3 (freeing both for other jobs while the trip still
 * ran), re-emailed the driver and customer although nothing changed, and overwrote the
 * original accepted_at. The availability check now tells the dialog what the trip currently
 * holds, and a save only emails when the driver actually changes.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

const VENDOR = '5b4d5b6f-c17e-493c-9bc6-f9d5470ccd39'
const ASSIGNMENT = 'assign-1'

let userCalls: FakeQuery[]
let adminCalls: FakeQuery[]
let assignmentRow: Record<string, unknown>
let bookedHours: number | null

const DRIVERS = [
  { id: 'drv-1', vendor_id: VENDOR, first_name: 'A', last_name: 'One', email: 'd1@example.invalid', phone: '1', is_active: true, is_available: true, employment_status: 'active' },
  { id: 'drv-2', vendor_id: VENDOR, first_name: 'B', last_name: 'Two', email: 'd2@example.invalid', phone: '2', is_active: true, is_available: true, employment_status: 'active' },
]
const VEHICLES = [
  { id: 'veh-1', business_id: VENDOR, make: 'M', model: 'One', is_available: true },
  { id: 'veh-2', business_id: VENDOR, make: 'M', model: 'Two', is_available: true },
]

const byId = (q: FakeQuery) => q.filters.find(([op, col]) => op === 'eq' && col === 'id')?.[2]

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'vendor_applications') return { data: { id: VENDOR, business_name: 'Anshul' }, error: null }
  if (q.table === 'vendor_drivers') {
    const id = byId(q)
    return { data: id ? DRIVERS.find((d) => d.id === id) ?? null : DRIVERS, error: null }
  }
  if (q.table === 'vehicles') {
    const id = byId(q)
    return { data: id ? VEHICLES.find((v) => v.id === id) ?? null : VEHICLES, error: null }
  }
  if (q.table === 'vehicle_types') return { data: { category_id: 'cat-1' }, error: null }
  if (q.table === 'booking_assignments') {
    if (q.op === 'update') return { data: [{ id: ASSIGNMENT }], error: null }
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
    bookingNumber: 'B-1',
    tripNumber: 'T-1',
    pickupDatetime: '2099-01-10T06:00:00Z',
    durationHours: bookedHours,
    customerEmail: 'audit-test@example.invalid',
    customerName: 'AUDIT',
    vehicleTypeId: 'vt-1',
  }),
}))
jest.mock('@/lib/availability/service', () => ({
  AvailabilityService: { createSchedule: jest.fn(async () => true) },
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
  checkResourceAvailabilityForBooking,
} from '@/app/vendor/bookings/actions'
import {
  currentAssignmentSelection,
  openingHoldHours,
  sendsAssignmentNotices,
} from '@/lib/vendor/bookings/change-assignment'

const { sendDriverBookingAssignmentEmail } = jest.requireMock('@/lib/email/services/driver-emails')
const { sendBookingDriverAssignedEmail } = jest.requireMock('@/lib/email/services/booking-emails')

const assignmentWrite = () =>
  adminCalls.find((c) => c.table === 'booking_assignments' && c.op === 'update')

beforeEach(() => {
  userCalls = []
  adminCalls = []
  bookedHours = null
  assignmentRow = {
    id: ASSIGNMENT,
    vendor_id: VENDOR,
    status: 'accepted',
    driver_id: 'drv-1',
    vehicle_id: 'veh-1',
    accepted_at: '2026-12-01T08:00:00Z',
    estimated_duration_hours: 6,
  }
  sendDriverBookingAssignmentEmail.mockClear()
  sendBookingDriverAssignedEmail.mockClear()
  jest.spyOn(console, 'log').mockImplementation(() => undefined)
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('openingHoldHours', () => {
  const accepted = (hours: number | null) => ({ status: 'accepted', estimated_duration_hours: hours })

  it('opens an accepted trip on the hold it already has', () => {
    expect(openingHoldHours(accepted(6), null)).toBe(6)
    expect(openingHoldHours(accepted(1), null)).toBe(1)
  })

  it('opens a new offer on the usual default, or the paid hours for hourly hire', () => {
    expect(openingHoldHours({ status: 'pending', estimated_duration_hours: 6 }, null)).toBe(3)
    expect(openingHoldHours({ status: 'pending', estimated_duration_hours: null }, 5)).toBe(5)
  })

  it('falls back to the default when an accepted trip has no usable saved hold', () => {
    expect(openingHoldHours(accepted(null), null)).toBe(3)
    expect(openingHoldHours(accepted(0), null)).toBe(3)
    expect(openingHoldHours(accepted(30), null)).toBe(3)
    expect(openingHoldHours(accepted(2.5), null)).toBe(3)
  })

  it('never opens below the paid hours of an hourly hire', () => {
    expect(openingHoldHours(accepted(2), 5)).toBe(5)
    expect(openingHoldHours(accepted(8), 5)).toBe(8)
  })
})

describe('currentAssignmentSelection', () => {
  it('returns the driver and vehicle an accepted trip holds', () => {
    expect(currentAssignmentSelection({ status: 'accepted', driver_id: 'drv-1', vehicle_id: 'veh-1' }))
      .toEqual({ driverId: 'drv-1', vehicleId: 'veh-1' })
  })

  it('returns nothing for a new offer or a trip missing either resource', () => {
    expect(currentAssignmentSelection({ status: 'pending', driver_id: 'drv-1', vehicle_id: 'veh-1' })).toBeNull()
    expect(currentAssignmentSelection({ status: 'accepted', driver_id: null, vehicle_id: 'veh-1' })).toBeNull()
    expect(currentAssignmentSelection({ status: 'accepted', driver_id: 'drv-1', vehicle_id: null })).toBeNull()
  })
})

describe('sendsAssignmentNotices', () => {
  it('notifies on the first accept', () => {
    expect(sendsAssignmentNotices({ status: 'pending', driver_id: null }, 'drv-1')).toBe(true)
  })

  it('notifies when the driver changes, or an accepted trip gets its first driver', () => {
    expect(sendsAssignmentNotices({ status: 'accepted', driver_id: 'drv-1' }, 'drv-2')).toBe(true)
    expect(sendsAssignmentNotices({ status: 'accepted', driver_id: null }, 'drv-1')).toBe(true)
  })

  it('stays quiet when the driver is the same (vehicle or duration change only)', () => {
    expect(sendsAssignmentNotices({ status: 'accepted', driver_id: 'drv-1' }, 'drv-1')).toBe(false)
  })
})

describe('checkResourceAvailabilityForBooking tells the dialog what the trip holds', () => {
  it('opens an accepted trip on its saved hours, driver and vehicle', async () => {
    const result = await checkResourceAvailabilityForBooking(ASSIGNMENT)
    expect(result).toMatchObject({
      durationHours: 6,
      assignmentStatus: 'accepted',
      current: { driverId: 'drv-1', vehicleId: 'veh-1' },
    })
  })

  it('reads the assignment scoped to this vendor', async () => {
    await checkResourceAvailabilityForBooking(ASSIGNMENT)
    const read = adminCalls.find((c) => c.table === 'booking_assignments' && c.op === 'select')
    expect(read?.filters).toEqual(expect.arrayContaining([['eq', 'id', ASSIGNMENT], ['eq', 'vendor_id', VENDOR]]))
  })

  it('opens a new offer on 3 hours with nothing selected', async () => {
    assignmentRow = { ...assignmentRow, status: 'pending', driver_id: null, vehicle_id: null, estimated_duration_hours: null }
    const result = await checkResourceAvailabilityForBooking(ASSIGNMENT)
    expect(result).toMatchObject({ durationHours: 3, assignmentStatus: 'pending', current: null })
  })

  it('still checks the hours the vendor typed', async () => {
    const result = await checkResourceAvailabilityForBooking(ASSIGNMENT, 4)
    expect(result).toMatchObject({ durationHours: 4 })
  })

  it('refuses an assignment that is not this vendor\'s', async () => {
    assignmentRow = null as unknown as Record<string, unknown>
    const result = await checkResourceAvailabilityForBooking(ASSIGNMENT)
    expect(result).toHaveProperty('error')
  })
})

describe('acceptAndAssignResources on a trip already accepted', () => {
  it('re-saving the same driver and vehicle keeps the hours given, emails nobody, keeps accepted_at', async () => {
    const result = await acceptAndAssignResources(ASSIGNMENT, 'drv-1', 'veh-1', 6)
    expect(result).toMatchObject({ success: true })
    expect(assignmentWrite()?.payload).toMatchObject({ estimated_duration_hours: 6, driver_id: 'drv-1' })
    expect(assignmentWrite()?.payload).not.toHaveProperty('accepted_at')
    expect(sendDriverBookingAssignmentEmail).not.toHaveBeenCalled()
    expect(sendBookingDriverAssignedEmail).not.toHaveBeenCalled()
  })

  it('swapping only the vehicle emails nobody (the notice carries driver details only)', async () => {
    await acceptAndAssignResources(ASSIGNMENT, 'drv-1', 'veh-2', 6)
    expect(assignmentWrite()?.payload).toMatchObject({ vehicle_id: 'veh-2' })
    expect(sendDriverBookingAssignmentEmail).not.toHaveBeenCalled()
    expect(sendBookingDriverAssignedEmail).not.toHaveBeenCalled()
  })

  it('swapping the driver emails the new driver and the customer, and keeps accepted_at', async () => {
    await acceptAndAssignResources(ASSIGNMENT, 'drv-2', 'veh-1', 6)
    expect(assignmentWrite()?.payload).not.toHaveProperty('accepted_at')
    expect(sendDriverBookingAssignmentEmail).toHaveBeenCalledWith(expect.objectContaining({ driverEmail: 'd2@example.invalid' }))
    expect(sendBookingDriverAssignedEmail).toHaveBeenCalledWith(expect.objectContaining({ driverName: 'B Two' }))
  })

  it('stamps accepted_at on an accepted row that never had one', async () => {
    assignmentRow = { ...assignmentRow, accepted_at: null }
    await acceptAndAssignResources(ASSIGNMENT, 'drv-1', 'veh-1', 6)
    expect(assignmentWrite()?.payload).toHaveProperty('accepted_at')
  })
})

describe('acceptAndAssignResources on a new offer (unchanged)', () => {
  beforeEach(() => {
    assignmentRow = { ...assignmentRow, status: 'pending', driver_id: null, vehicle_id: null, accepted_at: null, estimated_duration_hours: null }
  })

  it('stamps accepted_at and emails the driver and customer', async () => {
    await acceptAndAssignResources(ASSIGNMENT, 'drv-1', 'veh-1', 3)
    expect(assignmentWrite()?.payload).toMatchObject({ status: 'accepted', estimated_duration_hours: 3 })
    expect(assignmentWrite()?.payload).toHaveProperty('accepted_at')
    expect(sendDriverBookingAssignmentEmail).toHaveBeenCalledTimes(1)
    expect(sendBookingDriverAssignedEmail).toHaveBeenCalledTimes(1)
  })

  it('logs the driver by id, never by name', async () => {
    await acceptAndAssignResources(ASSIGNMENT, 'drv-2', 'veh-1', 3)
    const logged = JSON.stringify(jest.mocked(console.log).mock.calls)
    expect(logged).toContain('drv-2')
    expect(logged).not.toContain('B Two')
  })
})
