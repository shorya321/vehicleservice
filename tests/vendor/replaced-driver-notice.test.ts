/**
 * Change Assignment on an accepted trip emailed the new driver and the customer, but the
 * driver taken off the trip heard nothing and could still turn up (proven in the browser
 * 2026-12-10: One -> Two sent 0 emails to One). They now get the existing "Trip Removed"
 * email, sent only after the change is saved and only when the driver really changed.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

const VENDOR = '5b4d5b6f-c17e-493c-9bc6-f9d5470ccd39'
const ASSIGNMENT = 'assign-1'

let userCalls: FakeQuery[]
let adminCalls: FakeQuery[]
let assignmentRow: Record<string, unknown>
let bookingType: 'customer' | 'business'
let updateFails: boolean
let drivers: Array<Record<string, unknown>>

const baseDrivers = () => [
  { id: 'drv-1', vendor_id: VENDOR, first_name: 'A', last_name: 'One', email: 'd1@example.invalid', phone: '1', is_active: true, is_available: true, employment_status: 'active' },
  { id: 'drv-2', vendor_id: VENDOR, first_name: 'B', last_name: 'Two', email: 'd2@example.invalid', phone: '2', is_active: true, is_available: true, employment_status: 'active' },
]
const VEHICLES = [
  { id: 'veh-1', business_id: VENDOR, make: 'M', model: 'One', is_available: true },
  { id: 'veh-2', business_id: VENDOR, make: 'M', model: 'Two', is_available: true },
]

const eqValue = (q: FakeQuery, col: string) => q.filters.find(([op, c]) => op === 'eq' && c === col)?.[2]

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'vendor_applications') return { data: { id: VENDOR, business_name: 'Anshul Car Rentals' }, error: null }
  if (q.table === 'vendor_drivers') {
    const id = eqValue(q, 'id')
    const vendor = eqValue(q, 'vendor_id')
    const found = drivers.find((d) => d.id === id && (vendor === undefined || d.vendor_id === vendor))
    return { data: id ? found ?? null : drivers, error: null }
  }
  if (q.table === 'vehicles') {
    const id = eqValue(q, 'id')
    return { data: id ? VEHICLES.find((v) => v.id === id) ?? null : VEHICLES, error: null }
  }
  if (q.table === 'vehicle_types') return { data: { name: 'Sedan', vehicle_categories: { name: 'Executive' } }, error: null }
  if (q.table === 'business_bookings') return { data: { business_account_id: 'biz-1', created_by_user_id: null, business_account: { business_name: 'Vrooem', business_email: 'biz@example.invalid' } }, error: null }
  if (q.table === 'booking_assignments') {
    if (q.op === 'update') {
      return updateFails ? { data: null, error: { message: 'boom', code: 'XX000' } } : { data: [{ id: ASSIGNMENT }], error: null }
    }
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
jest.mock('next/cache', () => ({ revalidatePath: () => undefined }))
jest.mock('@/lib/bookings/unified-service', () => ({
  getBookingFromAssignment: async () => ({
    id: 'booking-1',
    bookingType,
    bookingNumber: 'B-1',
    tripNumber: 'T-1',
    pickupDatetime: '2099-01-10T06:00:00Z',
    durationHours: null,
    customerEmail: 'audit-test@example.invalid',
    customerName: 'AUDIT Customer',
    pickupAddress: 'AUDIT Pickup, Dubai',
    dropoffAddress: 'AUDIT Dropoff',
    vehicleTypeId: 'vt-1',
  }),
}))
jest.mock('@/lib/availability/service', () => ({
  AvailabilityService: { createSchedule: async () => true },
}))
jest.mock('@/lib/vendor/direct-bookings/availability', () => ({
  findResourceConflicts: async () => ({ vehicle: [], driver: [] }),
  getBusyResourceWindows: async () => [],
}))
jest.mock('@/lib/vendor/suspension', () => ({
  isVendorSuspended: async () => false,
  SUSPENDED_VENDOR_MESSAGE: 'suspended',
}))
jest.mock('@/lib/email/services/driver-emails', () => ({
  sendDriverBookingAssignmentEmail: jest.fn(),
  sendDriverBookingUnassignmentEmail: jest.fn(),
}))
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
  buildBusinessSideRecipients: () => [],
  loadBookingCreatorById: async () => null,
}))

import { acceptAndAssignResources } from '@/app/vendor/bookings/actions'
import { replacedDriverId } from '@/lib/vendor/bookings/change-assignment'

const driverEmails = jest.requireMock('@/lib/email/services/driver-emails')
const { sendBookingDriverAssignedEmail } = jest.requireMock('@/lib/email/services/booking-emails')
const { sendBusinessCustomerDriverAssignedEmail } = jest.requireMock('@/lib/business/email/services/business-emails')

const removedNotice = () => driverEmails.sendDriverBookingUnassignmentEmail as jest.Mock

beforeEach(() => {
  userCalls = []
  adminCalls = []
  bookingType = 'customer'
  updateFails = false
  drivers = baseDrivers()
  assignmentRow = {
    id: ASSIGNMENT,
    vendor_id: VENDOR,
    status: 'accepted',
    driver_id: 'drv-1',
    vehicle_id: 'veh-1',
    accepted_at: '2026-12-01T08:00:00Z',
    estimated_duration_hours: 3,
  }
  removedNotice().mockReset()
  removedNotice().mockResolvedValue({ success: true })
  driverEmails.sendDriverBookingAssignmentEmail.mockReset()
  driverEmails.sendDriverBookingAssignmentEmail.mockResolvedValue({ success: true })
  sendBookingDriverAssignedEmail.mockReset()
  sendBusinessCustomerDriverAssignedEmail.mockReset()
  jest.spyOn(console, 'log').mockImplementation(() => undefined)
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('replacedDriverId', () => {
  it('names the old driver when an accepted trip gets a different driver', () => {
    expect(replacedDriverId({ status: 'accepted', driver_id: 'drv-1' }, 'drv-2')).toBe('drv-1')
  })

  it('is null when the same driver is saved again', () => {
    expect(replacedDriverId({ status: 'accepted', driver_id: 'drv-1' }, 'drv-1')).toBeNull()
  })

  it('is null on a first accept, which has nobody to tell', () => {
    expect(replacedDriverId({ status: 'pending', driver_id: null }, 'drv-1')).toBeNull()
    expect(replacedDriverId({ status: 'pending', driver_id: 'drv-1' }, 'drv-2')).toBeNull()
  })

  it('is null when the accepted trip had no driver left (driver deleted)', () => {
    expect(replacedDriverId({ status: 'accepted', driver_id: null }, 'drv-2')).toBeNull()
  })
})

describe('Change Assignment tells the removed driver', () => {
  it('emails the old driver "Trip Removed" with the trip, pickup in UAE time and the vendor', async () => {
    const result = await acceptAndAssignResources(ASSIGNMENT, 'drv-2', 'veh-1', 3)
    expect(result).toMatchObject({ success: true })
    expect(removedNotice()).toHaveBeenCalledTimes(1)
    expect(removedNotice()).toHaveBeenCalledWith({
      driverName: 'A One',
      driverEmail: 'd1@example.invalid',
      bookingReference: 'B-1',
      tripNumber: 'T-1',
      customerName: 'AUDIT Customer',
      pickupLocation: 'AUDIT Pickup, Dubai',
      pickupDate: 'January 10, 2099',
      pickupTime: '10:00 AM',
      reason: 'Moved to another driver by Anshul Car Rentals',
      vendorName: 'Anshul Car Rentals',
    })
  })

  it('still emails the new driver and the customer as before', async () => {
    await acceptAndAssignResources(ASSIGNMENT, 'drv-2', 'veh-1', 3)
    expect(driverEmails.sendDriverBookingAssignmentEmail).toHaveBeenCalledWith(expect.objectContaining({ driverEmail: 'd2@example.invalid' }))
    expect(sendBookingDriverAssignedEmail).toHaveBeenCalledWith(expect.objectContaining({ driverName: 'B Two' }))
  })

  it('reads the old driver scoped to this vendor', async () => {
    await acceptAndAssignResources(ASSIGNMENT, 'drv-2', 'veh-1', 3)
    const read = adminCalls.find((c) => c.table === 'vendor_drivers' && eqValue(c, 'id') === 'drv-1')
    expect(read?.filters).toEqual(expect.arrayContaining([['eq', 'id', 'drv-1'], ['eq', 'vendor_id', VENDOR]]))
  })

  it('does the same on a business trip', async () => {
    bookingType = 'business'
    await acceptAndAssignResources(ASSIGNMENT, 'drv-2', 'veh-1', 3)
    expect(removedNotice()).toHaveBeenCalledWith(expect.objectContaining({ driverEmail: 'd1@example.invalid' }))
    expect(sendBusinessCustomerDriverAssignedEmail).toHaveBeenCalled()
  })

  it('stays quiet when the same driver is saved again', async () => {
    await acceptAndAssignResources(ASSIGNMENT, 'drv-1', 'veh-1', 3)
    expect(removedNotice()).not.toHaveBeenCalled()
  })

  it('stays quiet when only the vehicle or the hours change', async () => {
    await acceptAndAssignResources(ASSIGNMENT, 'drv-1', 'veh-2', 5)
    expect(removedNotice()).not.toHaveBeenCalled()
  })

  it('stays quiet on a first accept', async () => {
    assignmentRow = { ...assignmentRow, status: 'pending', driver_id: null, vehicle_id: null, accepted_at: null }
    await acceptAndAssignResources(ASSIGNMENT, 'drv-1', 'veh-1', 3)
    expect(removedNotice()).not.toHaveBeenCalled()
  })

  it('skips an old driver with no email address, and the change still succeeds', async () => {
    drivers = baseDrivers().map((d) => (d.id === 'drv-1' ? { ...d, email: null } : d))
    const result = await acceptAndAssignResources(ASSIGNMENT, 'drv-2', 'veh-1', 3)
    expect(result).toMatchObject({ success: true })
    expect(removedNotice()).not.toHaveBeenCalled()
  })

  it('skips an old driver that no longer exists for this vendor, and the change still succeeds', async () => {
    drivers = baseDrivers().filter((d) => d.id !== 'drv-1')
    const result = await acceptAndAssignResources(ASSIGNMENT, 'drv-2', 'veh-1', 3)
    expect(result).toMatchObject({ success: true })
    expect(removedNotice()).not.toHaveBeenCalled()
  })

  it('keeps the change when the email fails, and logs it', async () => {
    removedNotice().mockRejectedValue(new Error('smtp down'))
    const result = await acceptAndAssignResources(ASSIGNMENT, 'drv-2', 'veh-1', 3)
    expect(result).toMatchObject({ success: true })
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('removed driver'), expect.anything())
  })

  it('emails nobody when the save itself fails', async () => {
    updateFails = true
    const result = await acceptAndAssignResources(ASSIGNMENT, 'drv-2', 'veh-1', 3)
    expect(result).toHaveProperty('error')
    expect(removedNotice()).not.toHaveBeenCalled()
  })
})
