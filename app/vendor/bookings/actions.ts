'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { revalidatePath } from 'next/cache'
import { AvailabilityService } from '@/lib/availability/service'
import { getBookingFromAssignment } from '@/lib/bookings/unified-service'
import { getCurrentVendorId } from '@/lib/vendor/get-vendor-id'
import type {
  VendorBookingAddon,
  VendorBookingDetail,
  VendorBookingDetailResult,
  VendorBookingPassenger,
  VendorBookingReschedule,
} from '@/lib/vendor/bookings/types'
import { assertHoldCoversBooking, defaultHoldHours, minimumHoldHours, parseDurationHours, tripEndFrom } from '@/lib/vendor/bookings/duration'
import {
  currentAssignmentSelection,
  openingHoldHours,
  replacedDriverId,
  sendsAssignmentNotices,
} from '@/lib/vendor/bookings/change-assignment'
import { notifyReplacedDriver } from '@/lib/vendor/bookings/replaced-driver-notice'
import {
  findResourceConflicts,
  getBusyResourceWindows,
} from '@/lib/vendor/direct-bookings/availability'
import { sendDriverBookingAssignmentEmail } from '@/lib/email/services/driver-emails'
import { sendBookingDriverAssignedEmail } from '@/lib/email/services/booking-emails'
import {
  sendBusinessCustomerDriverAssignedEmail,
  sendBusinessCustomerBookingCompletedEmail,
  sendBusinessBookingStatusUpdateEmail,
} from '@/lib/business/email/services/business-emails'
import {
  notifyBusinessDriverAssigned,
  notifyBusinessVendorRejected,
} from '@/lib/business/email/notify'
import {
  buildBusinessSideRecipients,
  loadBookingCreatorById,
} from '@/lib/business/email/recipients'
import { toBookingTz, getBookingTimezone, formatBookingDateTime } from '@/lib/utils/timezone'
import {
  BOOKING_STATUSES_CLOSED_TO_COMPLETION,
  OFFER_EXPIRED_MESSAGE,
  pickupTimeReached,
} from '@/lib/vendor/bookings/completion'
import { tripAssignmentLabel } from '@/lib/trips/display'
import { isVendorSuspended, SUSPENDED_VENDOR_MESSAGE } from '@/lib/vendor/suspension'
import { VendorActionError, runVendorAction } from '@/lib/vendor/action-result'
import { parseFilterDay, pickupInFilterDays } from '@/lib/vendor/date-windows'

/**
 * Loads everything a business-booking notification needs, or null when the booking is
 * not a business one.
 *
 * Vendor actions operate on both `bookings` and `business_bookings`, so every caller
 * guards on this returning null rather than on a booking-type check of its own.
 */
async function businessBookingEmailDetails(bookingId: string) {
  const adminClient = createAdminClient()

  const { data: booking } = await adminClient
    .from('business_bookings')
    .select(
      `booking_number, trip_number, customer_name, customer_email,
       pickup_address, dropoff_address, pickup_datetime, business_account_id,
       created_by_user_id,
       from_location:from_location_id(name),
       to_location:to_location_id(name)`
    )
    .eq('id', bookingId)
    .maybeSingle()

  const row = booking as any
  if (!row?.business_account_id) return null

  const { data: account } = await adminClient
    .from('business_accounts')
    .select('business_name, business_email')
    .eq('id', row.business_account_id)
    .maybeSingle()

  const withAddress = (name: string | undefined, address: string | null) =>
    name ? `${name}${address ? ` - ${address}` : ''}` : address || 'N/A'

  return {
    businessAccountId: row.business_account_id as string,
    bookingNumber: row.booking_number as string,
    tripNumber: (row.trip_number as string) || undefined,
    customerName: (row.customer_name as string) || 'Customer',
    customerEmail: (row.customer_email as string) || null,
    businessName: (account as any)?.business_name || 'Business',
    businessEmail: (account as any)?.business_email || null,
    /** business_users.id of whoever created the booking, for the staff copy. */
    createdByUserId: (row.created_by_user_id as string) || null,
    pickupLocation: withAddress(row.from_location?.name, row.pickup_address),
    dropoffLocation: withAddress(row.to_location?.name, row.dropoff_address),
    pickupDateTime: new Date(row.pickup_datetime).toLocaleString('en-US', {
      timeZone: getBookingTimezone(),
      dateStyle: 'full',
      timeStyle: 'short',
    }),
  }
}

export interface VendorBooking {
  id: string
  booking_id: string
  vendor_id: string
  driver_id: string | null
  vehicle_id: string | null
  status: string
  assigned_at: string
  accepted_at: string | null
  /** Set when the database job closed this trip because nobody marked it completed. */
  auto_completed_at: string | null
  /** Hours the vehicle and driver are held from pickup. Null on assignments never accepted. */
  estimated_duration_hours: number | null
  /**
   * Still waiting on the vendor while its departure time is already behind us. Derived
   * server-side, never in the component: `Date.now()` during render is impure, and a
   * browser clock could disagree with the availability answer this explains.
   */
  pickup_has_passed?: boolean
  /** Pickup time is now or past, so Mark Completed may be offered. Derived server-side. */
  pickup_time_reached?: boolean
  notes: string | null
  booking: {
    id: string
    booking_number: string
    trip_number: string | null
    pickup_datetime: string
    pickup_address: string
    /** Google Maps link to the exact pickup pin, when known. */
    pickup_map_url: string | null
    /** Google Maps link to the exact drop-off pin, when known. */
    dropoff_map_url: string | null
    /** Customer-entered flight number, when given. */
    flight_number: string | null
    dropoff_address: string
    passenger_count: number
    total_price: number
    booking_status: string
    payment_status: string
    customer_notes: string | null
    booking_passengers: Array<{
      id: string
      first_name: string
      last_name: string
      email: string | null
      phone: string | null
      is_primary: boolean | null
    }>
    customer_name?: string
    customer_email?: string | null
    customer_phone?: string | null
    /** Hourly hire or trip leg, for the list badge. Null for a plain transfer. */
    trip_label?: string | null
    /** Paid hours of an hourly hire; the hold may not be shorter. */
    booked_hours?: number | null
    vehicle_type: {
      id: string
      name: string
      passenger_capacity: number
      category?: {
        id: string
        name: string
      } | null
    } | null
  }
  driver?: {
    id: string
    first_name: string
    last_name: string
    phone: string
    license_number: string
  } | null
  vehicle?: {
    id: string
    make: string
    model: string
    year: number
    registration_number: string
    seats: number | null
  } | null
}

export interface BookingFilters {
  search?: string
  status?: string
  sortBy?: string
  startDate?: string
  endDate?: string
}

export async function getVendorAssignedBookings(filters?: BookingFilters) {
  const supabase = await createClient()
  const adminClient = createAdminClient()

  // Get current user
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    throw new Error('User not authenticated')
  }

  // Get vendor application for current user using admin client to bypass RLS
  const { data: vendorApp, error: vendorError } = await adminClient
    .from('vendor_applications')
    .select('id, business_name')
    .eq('user_id', user.id)
    .single()

  if (vendorError) {
    console.error('Error fetching vendor application:', vendorError)
    throw new Error('Vendor application not found')
  }

  if (!vendorApp) {
    throw new Error('Vendor application not found')
  }

  // Build query with filters
  let query = adminClient
    .from('booking_assignments')
    .select(`
      id,
      booking_id,
      business_booking_id,
      vendor_id,
      driver_id,
      vehicle_id,
      status,
      assigned_at,
      accepted_at,
      auto_completed_at,
      estimated_duration_hours,
      notes,
      driver:vendor_drivers(
        id,
        first_name,
        last_name,
        phone,
        license_number
      ),
      vehicle:vehicles(
        id,
        make,
        model,
        year,
        registration_number,
        seats
      )
    `)
    .eq('vendor_id', vendorApp.id)

  // Apply status filter
  if (filters?.status && filters.status !== 'all') {
    query = query.eq('status', filters.status)
  }

  // Apply sorting
  const sortBy = filters?.sortBy || 'newest'
  switch (sortBy) {
    case 'oldest':
      query = query.order('assigned_at', { ascending: true })
      break
    case 'newest':
    default:
      query = query.order('assigned_at', { ascending: false })
      break
  }

  const { data: assignments, error } = await query

  if (error) {
    console.error('Error fetching vendor bookings:', error)
    throw new Error('Failed to fetch assigned bookings')
  }

  // Fetch booking details for each assignment using unified service
  console.log(`📋 Processing ${assignments?.length || 0} assignments for vendor`)

  const vendorBookings = await Promise.all(
    (assignments || []).map(async (assignment) => {
      const assignmentType = assignment.booking_id ? 'customer' : assignment.business_booking_id ? 'business' : 'unknown'
      console.log(`🔍 Processing assignment ${assignment.id} - Type: ${assignmentType}, booking_id: ${assignment.booking_id}, business_booking_id: ${assignment.business_booking_id}`)

      // Use unified service to get booking details (handles both customer and business)
      const booking = await getBookingFromAssignment(assignment.id)

      if (!booking) {
        console.error(`❌ Booking not found for assignment ${assignment.id} (Type: ${assignmentType})`)
        return null
      }

      console.log(`✅ Successfully fetched ${booking.bookingType} booking ${booking.id} for assignment ${assignment.id}`)

      // Get booking passengers if it's a customer booking
      let bookingPassengers: VendorBooking['booking']['booking_passengers'] = []
      if (booking.bookingType === 'customer') {
        const { data: passengers } = await adminClient
          .from('booking_passengers')
          .select('id, first_name, last_name, email, phone, is_primary')
          .eq('booking_id', booking.id)
          .order('is_primary', { ascending: false })

        bookingPassengers = passengers || []
      }

      // Transform to VendorBooking format
      return {
        id: assignment.id,
        booking_id: booking.id, // Can be either customer or business booking ID
        vendor_id: assignment.vendor_id,
        driver_id: assignment.driver_id,
        vehicle_id: assignment.vehicle_id,
        status: assignment.status,
        assigned_at: assignment.assigned_at,
        accepted_at: assignment.accepted_at,
        auto_completed_at: assignment.auto_completed_at ?? null,
        estimated_duration_hours: assignment.estimated_duration_hours,
        notes: assignment.notes,
        booking: {
          id: booking.id,
          booking_number: booking.bookingNumber,
          trip_number: booking.tripNumber,
          pickup_datetime: booking.pickupDatetime,
          pickup_address: booking.pickupAddress || '',
          dropoff_address: booking.dropoffAddress || '',
          pickup_map_url: booking.pickupMapUrl,
          dropoff_map_url: booking.dropoffMapUrl,
          flight_number: booking.flightNumber,
          passenger_count: booking.passengerCount,
          total_price: booking.totalPrice,
          booking_status: booking.bookingStatus,
          payment_status: 'pending', // Business bookings don't have payment_status
          customer_notes: booking.customerNotes,
          booking_passengers: bookingPassengers,
          customer_name: booking.customerName,
          customer_email: booking.customerEmail,
          customer_phone: booking.customerPhone,
          trip_label: tripAssignmentLabel(
            {
              trip_type: booking.tripType,
              hourly_package: booking.hourlyPackage,
              duration_hours: booking.durationHours,
              included_km: booking.includedKm,
              leg_index: booking.legIndex,
            },
            booking.legCount
          ),
          booked_hours: booking.tripType === 'hourly' ? booking.durationHours : null,
          vehicle_type: booking.vehicleTypes ? {
            id: booking.vehicleTypeId,
            name: booking.vehicleTypes.name,
            passenger_capacity: booking.vehicleTypes.passengerCapacity,
            category: booking.vehicleTypes.vehicleCategories ? {
              id: booking.vehicleTypes.vehicleCategories.name,
              name: booking.vehicleTypes.vehicleCategories.name
            } : null
          } : null
        },
        driver: assignment.driver,
        vehicle: assignment.vehicle
      } as VendorBooking
    })
  )

  // Filter out any null entries (bookings that couldn't be found)
  let filteredBookings = vendorBookings.filter(b => b !== null) as VendorBooking[]

  // Apply client-side filters (for fields in the booking table)
  if (filters?.search) {
    const search = filters.search
    const searchLower = search.toLowerCase()
    filteredBookings = filteredBookings.filter(b =>
      b.booking.booking_number.toLowerCase().includes(searchLower) ||
      b.booking.trip_number?.toLowerCase().includes(searchLower) ||
      b.booking.customer_name?.toLowerCase().includes(searchLower) ||
      b.booking.customer_email?.toLowerCase().includes(searchLower) ||
      b.booking.customer_phone?.includes(search)
    )
  }

  // Date range filter on pickup, as whole Dubai days (vendor audit #12). It used to cut the
  // end day with setHours on the server's UTC clock, which ended "today" at 03:59 Dubai.
  const filterDays = {
    startDay: parseFilterDay(filters?.startDate),
    endDay: parseFilterDay(filters?.endDate),
  }
  if (filterDays.startDay || filterDays.endDay) {
    filteredBookings = filteredBookings.filter(b =>
      pickupInFilterDays(b.booking.pickup_datetime, filterDays)
    )
  }

  // Apply pickup date sorting if specified
  if (filters?.sortBy === 'pickup_asc') {
    filteredBookings.sort((a, b) =>
      new Date(a.booking.pickup_datetime).getTime() - new Date(b.booking.pickup_datetime).getTime()
    )
  } else if (filters?.sortBy === 'pickup_desc') {
    filteredBookings.sort((a, b) =>
      new Date(b.booking.pickup_datetime).getTime() - new Date(a.booking.pickup_datetime).getTime()
    )
  }

  // Stamp the past-pickup marker here, where reading the clock is legitimate. Doing it in
  // the table would be an impure read during render, and a browser clock could contradict
  // the availability verdict the marker is there to explain.
  const now = Date.now()

  return filteredBookings.map((assignment) => ({
    ...assignment,
    pickup_has_passed:
      assignment.status === 'pending' &&
      !!assignment.booking?.pickup_datetime &&
      new Date(assignment.booking.pickup_datetime).getTime() < now,
    pickup_time_reached: pickupTimeReached(assignment.booking?.pickup_datetime, now),
  }))
}

// There is deliberately no plain "list the free drivers" or "list the free vehicles"
// helper here. Both used to exist and filtered on the standing `is_available` /
// `is_active` flags alone, which reports a resource as free while a calendar block or
// another booking is holding it. Occupancy is a question about a time window, so ask
// `checkResourceAvailabilityForBooking` below, which answers it against the booking's
// own window across all three sources.

/*
 * The five actions the bookings pages call from the browser return their refusals as
 * `{ error }` instead of throwing: production replaces a thrown message with a generic
 * one, so the vendor would never learn why (vendor audit #11). Each body below throws
 * VendorActionError for a message meant for the vendor; anything else is logged and
 * answered with the plain fallback.
 */

export async function acceptAndAssignResources(
  assignmentId: string,
  driverId: string,
  vehicleId: string,
  durationHours?: number
) {
  return runVendorAction('acceptAndAssignResources', 'Could not assign this booking. Please try again.', () => acceptAndAssignResourcesBody(assignmentId, driverId, vehicleId, durationHours))
}

export async function rejectAssignment(
  assignmentId: string,
  reason?: string
) {
  return runVendorAction('rejectAssignment', 'Could not reject this booking. Please try again.', () => rejectAssignmentBody(assignmentId, reason))
}

export async function checkResourceAvailabilityForBooking(
  assignmentId: string,
  durationHours?: number
) {
  return runVendorAction('checkResourceAvailabilityForBooking', 'Could not load your drivers and vehicles. Please try again.', () => checkResourceAvailabilityForBookingBody(assignmentId, durationHours))
}

export async function updateAssignmentDuration(
  assignmentId: string,
  durationHours: number
) {
  return runVendorAction('updateAssignmentDuration', 'Could not change the booking duration. Please try again.', () => updateAssignmentDurationBody(assignmentId, durationHours))
}

export async function completeBooking(assignmentId: string) {
  return runVendorAction('completeBooking', 'Could not complete this booking. Please try again.', () => completeBookingBody(assignmentId))
}

async function acceptAndAssignResourcesBody(
  assignmentId: string,
  driverId: string,
  vehicleId: string,
  durationHours?: number
) {
  // Never trust the browser's number: the database CHECK is the last line, not the first.
  let holdHours = parseDurationHours(durationHours)
  const supabase = await createClient()
  const adminClient = createAdminClient()

  // Get current user
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    throw new VendorActionError('User not authenticated')
  }

  // Get vendor application for current user
  const { data: vendorApp } = await supabase
    .from('vendor_applications')
    .select('id')
    .eq('user_id', user.id)
    .single()

  if (!vendorApp) {
    throw new VendorActionError('Vendor application not found')
  }

  // Get booking details using unified service
  const booking = await getBookingFromAssignment(assignmentId)

  if (!booking) {
    throw new VendorActionError('Booking not found')
  }

  // An hourly hire holds for at least its paid hours, whatever the modal sent.
  if (durationHours === undefined || durationHours === null) {
    holdHours = defaultHoldHours(booking.durationHours)
  }
  assertHoldCoversBooking(holdHours, booking.durationHours)

  // Get assignment details
  const { data: assignment } = await adminClient
    .from('booking_assignments')
    .select('*')
    .eq('id', assignmentId)
    .single()

  if (!assignment) {
    throw new VendorActionError('Assignment not found')
  }

  // A suspended vendor cannot accept new work. Re-assigning the driver or vehicle on
  // a trip they already accepted stays allowed. The database guard refuses it too.
  if (assignment.status === 'pending' && (await isVendorSuspended(vendorApp.id))) {
    throw new VendorActionError(SUSPENDED_VENDOR_MESSAGE)
  }

  // Verify driver belongs to vendor
  const { data: driverCheck, error: driverError } = await supabase
    .from('vendor_drivers')
    .select('id, vendor_id, first_name, last_name, email, phone, is_active, employment_status')
    .eq('id', driverId)
    .single()

  if (driverError || !driverCheck) {
    console.error('Driver validation error:', {
      driverId,
      vendorId: vendorApp.id,
      error: driverError
    })
    throw new VendorActionError('Selected driver not found. Please refresh and try again.')
  }

  if (driverCheck.vendor_id !== vendorApp.id) {
    console.error('Driver ownership mismatch:', {
      driverId,
      driverVendorId: driverCheck.vendor_id,
      currentVendorId: vendorApp.id
    })
    throw new VendorActionError('Selected driver does not belong to your vendor account')
  }

  // A driver deleted (soft: is_active false) or terminated after this dialog opened must not
  // be put on a trip (vendor audit #9). The list only offers active drivers; this is the stale-tab case.
  if (driverCheck.is_active === false || driverCheck.employment_status === 'terminated') {
    throw new VendorActionError('The selected driver is no longer active. Choose another driver.')
  }

  // Verify vehicle belongs to vendor
  const { data: vehicleCheck, error: vehicleError } = await supabase
    .from('vehicles')
    .select('id, business_id, make, model')
    .eq('id', vehicleId)
    .single()

  if (vehicleError || !vehicleCheck) {
    console.error('Vehicle validation error:', {
      vehicleId,
      vendorId: vendorApp.id,
      error: vehicleError
    })
    throw new VendorActionError('Selected vehicle not found. Please refresh and try again.')
  }

  if (vehicleCheck.business_id !== vendorApp.id) {
    console.error('Vehicle ownership mismatch:', {
      vehicleId,
      vehicleBusinessId: vehicleCheck.business_id,
      currentVendorId: vendorApp.id
    })
    throw new VendorActionError('Selected vehicle does not belong to your vendor account')
  }

  // Verify assignment belongs to vendor
  const { data: assignmentCheck, error: assignmentError } = await adminClient
    .from('booking_assignments')
    .select('vendor_id, status')
    .eq('id', assignmentId)
    .single()

  if (assignmentError || !assignmentCheck) {
    console.error('Assignment validation error:', {
      assignmentId,
      vendorId: vendorApp.id,
      error: assignmentError
    })
    throw new VendorActionError('Assignment not found. Please refresh and try again.')
  }

  if (assignmentCheck.vendor_id !== vendorApp.id) {
    console.error('Assignment ownership mismatch:', {
      assignmentId,
      assignmentVendorId: assignmentCheck.vendor_id,
      currentVendorId: vendorApp.id
    })
    throw new VendorActionError('This assignment does not belong to your vendor account')
  }

  // 'accepted' is allowed as well as 'pending': "Change Assignment" re-runs this action to
  // swap the driver or vehicle on a job the vendor already took. Anything else is closed,
  // and accepting it from a stale tab would re-book resources for a dead booking.
  if (assignmentCheck.status !== 'pending' && assignmentCheck.status !== 'accepted') {
    throw new VendorActionError(
      `This booking is no longer open (${assignmentCheck.status}). Refresh your bookings list.`
    )
  }

  // An offer can be accepted only before its pickup (vendor audit #8). Accepting later emailed
  // the customer and driver about a trip already over, held resources in the past, and the
  // auto-complete job then recorded it as fulfilled. Change Assignment on a trip the vendor
  // already accepted stays allowed: swapping a driver on the day is legitimate.
  if (assignmentCheck.status === 'pending' && pickupTimeReached(booking.pickupDatetime, Date.now())) {
    throw new VendorActionError(OFFER_EXPIRED_MESSAGE)
  }

  console.log('Assignment validation successful:', {
    assignmentId,
    vendorId: vendorApp.id,
    driverId,
    driverName: `${driverCheck.first_name} ${driverCheck.last_name}`,
    vehicleId,
    vehicle: `${vehicleCheck.make} ${vehicleCheck.model}`
  })

  // The hold this acceptance creates: pickup → pickup + the hours the vendor chose.
  const pickupTime = new Date(booking.pickupDatetime)
  const estimatedEndTime = tripEndFrom(pickupTime, holdHours)

  // Nothing at the database level stops the same driver or vehicle being held twice,
  // resource_schedules has no exclusion constraint, so the overlap is checked here, before
  // anything is written. Excluding this assignment lets a vendor re-assign or re-time a
  // booking without it blocking itself.
  const conflicts = await findResourceConflicts({
    vendorId: vendorApp.id,
    vehicleId,
    driverId,
    start: pickupTime,
    end: estimatedEndTime,
    excludeAssignmentId: assignmentId,
  })

  if (conflicts.vehicle.length > 0 || conflicts.driver.length > 0) {
    const blocking = [
      conflicts.vehicle[0] && `Vehicle is busy: ${conflicts.vehicle[0].label}`,
      conflicts.driver[0] && `Driver is busy: ${conflicts.driver[0].label}`,
    ].filter(Boolean)

    throw new VendorActionError(
      `${blocking.join('. ')}. Pick another driver or vehicle, or shorten the duration.`
    )
  }

  // A re-save from Change Assignment keeps the original acceptance time, and only a first
  // accept or a new driver is worth an email: the notices carry the driver's details and
  // nothing about the vehicle (vendor audit follow-up #2).
  const firstAcceptance = assignment.status === 'pending' || !assignment.accepted_at
  const notifyPeople = sendsAssignmentNotices(assignment, driverId)
  const removedDriverId = replacedDriverId(assignment, driverId)

  // Vendors can only read booking_assignments under RLS, so this writes with the service
  // role. It stays scoped to this vendor's row, and to a status that is still open, so a
  // row that closed after the check above is refused rather than silently re-opened.
  const { data: acceptedRows, error } = await adminClient
    .from('booking_assignments')
    .update({
      driver_id: driverId,
      vehicle_id: vehicleId,
      status: 'accepted',
      ...(firstAcceptance ? { accepted_at: new Date().toISOString() } : {}),
      estimated_duration_hours: holdHours
    })
    .eq('id', assignmentId)
    .eq('vendor_id', vendorApp.id)
    .in('status', ['pending', 'accepted'])
    .select('id')

  if (error) {
    console.error('Failed to update booking assignment - Full error details:', {
      message: error.message,
      code: error.code,
      details: error.details,
      hint: error.hint,
      assignmentId,
      driverId,
      vehicleId,
      vendorId: vendorApp.id,
      status: 'accepted'
    })
    // The database detail is logged above; it is not for the vendor.
    throw new VendorActionError('Failed to accept and assign resources. Please try again.')
  }

  if (!acceptedRows || acceptedRows.length === 0) {
    throw new VendorActionError('This booking is no longer open. Refresh your bookings list.')
  }

  // Create schedule entries for both driver and vehicle.
  //
  // Deliberately non-fatal: the assignment row is already accepted, so throwing here would
  // tell the vendor the acceptance failed when it did not. But a booking holding nothing is
  // exactly the double-booking this feature exists to prevent, so the failure is reported
  // back and surfaced as a warning instead of being swallowed.
  let scheduleWarning: string | undefined

  try {
    const created = await AvailabilityService.createSchedule(
      assignmentId,
      vendorApp.id,
      vehicleId,
      driverId,
      pickupTime,
      estimatedEndTime
    )

    if (!created) {
      scheduleWarning =
        'Booking accepted, but the vehicle and driver could not be reserved. Set the duration again from the bookings list.'
    }
  } catch (scheduleError) {
    console.error('Error creating schedule:', scheduleError)
    scheduleWarning =
      'Booking accepted, but the vehicle and driver could not be reserved. Set the duration again from the bookings list.'
  }

  // Send driver assignment email (non-blocking)
  try {
    if (notifyPeople && driverCheck.email) {
      const { data: vendorInfo } = await adminClient
        .from('vendor_applications')
        .select('business_name')
        .eq('id', vendorApp.id)
        .single()

      const { data: vehicleTypeData } = await adminClient
        .from('vehicle_types')
        .select('name, vehicle_categories(name)')
        .eq('id', booking.vehicleTypeId)
        .single()

      const { format } = await import('date-fns')
      const pickupDt = toBookingTz(booking.pickupDatetime)

      await sendDriverBookingAssignmentEmail({
        driverName: `${driverCheck.first_name} ${driverCheck.last_name}`,
        driverEmail: driverCheck.email,
        bookingReference: booking.bookingNumber,
        tripNumber: booking.tripNumber || undefined,
        customerName: booking.customerName,
        vehicleCategory: (vehicleTypeData as any)?.vehicle_categories?.name || 'Vehicle',
        vehicleType: vehicleTypeData?.name || 'Vehicle',
        pickupLocation: booking.pickupAddress || 'TBD',
        dropoffLocation: booking.dropoffAddress || 'TBD',
        pickupDate: format(pickupDt, 'MMMM d, yyyy'),
        pickupTime: format(pickupDt, 'h:mm a'),
        vendorName: vendorInfo?.business_name || 'Your Company',
        pickupMapUrl: booking.pickupMapUrl,
        dropoffMapUrl: booking.dropoffMapUrl,
        flightNumber: booking.flightNumber,
        tripLabel:
          tripAssignmentLabel(
            {
              trip_type: booking.tripType,
              hourly_package: booking.hourlyPackage,
              duration_hours: booking.durationHours,
              included_km: booking.includedKm,
              leg_index: booking.legIndex,
            },
            booking.legCount
          ) ?? undefined,
      })
    }
  } catch (driverEmailError) {
    console.error('Failed to send driver assignment email (non-critical):', driverEmailError)
  }

  // Send driver contact details to the customer (non-blocking).
  // Business bookings notify both the passenger and the business account.
  try {
    const { format } = await import('date-fns')
    const pickupDt = toBookingTz(booking.pickupDatetime)

    const tripDetails = {
      bookingReference: booking.bookingNumber,
      tripNumber: booking.tripNumber || undefined,
      driverName: `${driverCheck.first_name} ${driverCheck.last_name}`,
      driverPhone: driverCheck.phone,
      pickupDate: format(pickupDt, 'MMMM d, yyyy'),
      pickupTime: format(pickupDt, 'h:mm a'),
    }

    if (!notifyPeople) {
      // Same driver as before: the customer and business already have these details.
    } else if (booking.bookingType === 'customer') {
      if (booking.customerEmail) {
        await sendBookingDriverAssignedEmail({
          ...tripDetails,
          customerName: booking.customerName,
          customerEmail: booking.customerEmail,
          isGuest: booking.isGuest,
        })
      }
    } else {
      // Hoisted above the customer send: both messages belong to the tenant and need
      // its id to pick the right SMTP credentials and brand, so the lookup has to
      // happen before either goes out. It previously ran only for the second one.
      const { data: businessBooking } = await adminClient
        .from('business_bookings')
        .select(
          'business_account_id, created_by_user_id, business_account:business_accounts!business_bookings_business_account_id_fkey(business_name, business_email)'
        )
        .eq('id', booking.id)
        .single()

      const businessAccountId = (businessBooking as any)?.business_account_id as string | undefined
      const businessAccount = (businessBooking as any)?.business_account

      if (booking.customerEmail && businessAccountId) {
        await sendBusinessCustomerDriverAssignedEmail({
          ...tripDetails,
          businessAccountId,
          customerName: booking.customerName,
          customerEmail: booking.customerEmail,
        })
      }

      if (businessAccountId) {
        // The driver's name and number is the detail the guest phones to ask for, and the
        // staff member who created the booking is who answers that phone.
        const recipients = buildBusinessSideRecipients({
          ownerEmail: businessAccount?.business_email ?? null,
          ownerName: businessAccount?.business_name ?? null,
          creator: await loadBookingCreatorById(
            (businessBooking as any)?.created_by_user_id ?? null
          ),
        })

        await notifyBusinessDriverAssigned(recipients, {
          ...tripDetails,
          businessAccountId,
          businessName: businessAccount?.business_name || 'Business',
          passengerName: booking.customerName,
          bookingId: booking.id,
        })
      }
    }
  } catch (customerEmailError) {
    console.error(
      'Failed to send customer driver-assignment email (non-critical):',
      customerEmailError
    )
  }

  // The driver taken off the trip is told too, or they may still turn up. Never throws.
  if (removedDriverId) {
    await notifyReplacedDriver(adminClient, {
      vendorId: vendorApp.id,
      driverId: removedDriverId,
      trip: booking,
    })
  }

  // Revalidate paths - don't let cache revalidation failures block the response
  try {
    revalidatePath('/vendor/bookings')
    // The detail route renders this same assignment, so the list alone is not enough.
    revalidatePath(`/vendor/bookings/${assignmentId}`)
    revalidatePath('/vendor/availability')
    revalidatePath('/admin/bookings')
    // Revalidate booking detail pages (works for both customer and business)
    revalidatePath(`/admin/bookings/${booking.id}`)
    if (booking.bookingType === 'customer') {
      revalidatePath('/account')
    }
    console.log('Cache revalidation successful for assignment:', assignmentId)
  } catch (revalidationError) {
    // Log but don't throw - revalidation errors shouldn't fail the action
    console.error('Cache revalidation error (non-critical):', {
      error: revalidationError,
      assignmentId,
      bookingId: booking.id
    })
  }

  return {
    success: true,
    durationHours: holdHours,
    releaseAt: estimatedEndTime.toISOString(),
    warning: scheduleWarning,
  }
}

async function rejectAssignmentBody(
  assignmentId: string,
  reason?: string
) {
  const supabase = await createClient()
  const adminClient = createAdminClient()

  // Get current user
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    throw new VendorActionError('User not authenticated')
  }

  // Get vendor application for current user
  const { data: vendorApp } = await supabase
    .from('vendor_applications')
    .select('id')
    .eq('user_id', user.id)
    .single()

  if (!vendorApp) {
    throw new VendorActionError('Vendor application not found')
  }

  // Get booking details using unified service
  const booking = await getBookingFromAssignment(assignmentId)

  // Only an untouched assignment can be rejected. Rejecting one that was already accepted,
  // cancelled or completed from a stale tab would rewrite a closed record.
  const { data: rejectCheck } = await adminClient
    .from('booking_assignments')
    .select('status')
    .eq('id', assignmentId)
    .eq('vendor_id', vendorApp.id)
    .single()

  if (!rejectCheck) {
    throw new VendorActionError('Assignment not found. Please refresh and try again.')
  }

  if (rejectCheck.status !== 'pending') {
    throw new VendorActionError(
      `This booking can no longer be rejected (${rejectCheck.status}). Refresh your bookings list.`
    )
  }

  // Service role: vendors can only read booking_assignments under RLS. Scoped to this
  // vendor's row and to 'pending', so a row that changed since the check is not rewritten.
  const { data: rejectedRows, error } = await adminClient
    .from('booking_assignments')
    .update({
      status: 'rejected',
      rejection_reason: reason || 'Rejected by vendor',
      rejected_at: new Date().toISOString(),
      notes: reason ? `Rejected: ${reason}` : 'Rejected by vendor'
    })
    .eq('id', assignmentId)
    .eq('vendor_id', vendorApp.id)
    .eq('status', 'pending')
    .select('id')

  if (error) {
    console.error('Error rejecting assignment:', error)
    throw new VendorActionError('Failed to reject assignment')
  }

  if (!rejectedRows || rejectedRows.length === 0) {
    throw new VendorActionError('This booking can no longer be rejected. Refresh your bookings list.')
  }

  // The business is left holding an unassigned booking, so tell it. Owner only: nothing
  // has changed for the passenger, and a rejection they cannot act on is only a worry.
  if (booking?.bookingType === 'business') {
    try {
      const details = await businessBookingEmailDetails(booking.id)

      if (details) {
        // The staff member who booked it needs the warning too: the guest is at risk of
        // no pickup and has deliberately not been told.
        const recipients = buildBusinessSideRecipients({
          ownerEmail: details.businessEmail,
          ownerName: details.businessName,
          creator: await loadBookingCreatorById(details.createdByUserId),
        })

        await notifyBusinessVendorRejected(recipients, {
          businessAccountId: details.businessAccountId,
          businessName: details.businessName,
          bookingId: booking.id,
          bookingNumber: details.bookingNumber,
          tripNumber: details.tripNumber,
          customerName: details.customerName,
          pickupLocation: details.pickupLocation,
          dropoffLocation: details.dropoffLocation,
          pickupDateTime: details.pickupDateTime,
        })
      }
    } catch (rejectionEmailError) {
      console.error('Failed to send rejection email (non-critical):', rejectionEmailError)
    }
  }

  revalidatePath('/vendor/bookings')
  // The detail route renders this same assignment, so the list alone is not enough.
  revalidatePath(`/vendor/bookings/${assignmentId}`)
  revalidatePath('/admin/bookings')
  revalidatePath('/admin/dashboard')
  if (booking) {
    revalidatePath(`/admin/bookings/${booking.id}`)
    if (booking.bookingType === 'customer') {
      revalidatePath('/account')
    }
  }

  return { success: true }
}

async function checkResourceAvailabilityForBookingBody(
  assignmentId: string,
  durationHours?: number
) {
  let holdHours = parseDurationHours(durationHours)
  const supabase = await createClient()
  const adminClient = createAdminClient()

  // Get current user
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    throw new VendorActionError('User not authenticated')
  }

  // Get vendor application
  const { data: vendorApp } = await supabase
    .from('vendor_applications')
    .select('id')
    .eq('user_id', user.id)
    .single()

  if (!vendorApp) {
    throw new VendorActionError('Vendor application not found')
  }

  // Get booking details using unified service
  const booking = await getBookingFromAssignment(assignmentId)

  if (!booking) {
    throw new VendorActionError('Booking not found')
  }

  // What the trip holds now, so Change Assignment opens on it instead of empty at 3 hours
  // (vendor audit follow-up #2). Scoped to this vendor, so another vendor's assignment id
  // is refused rather than answered.
  const { data: assignmentRow } = await adminClient
    .from('booking_assignments')
    .select('status, driver_id, vehicle_id, estimated_duration_hours')
    .eq('id', assignmentId)
    .eq('vendor_id', vendorApp.id)
    .maybeSingle()

  if (!assignmentRow) {
    throw new VendorActionError('Assignment not found. Please refresh and try again.')
  }

  // Check the window the booking will actually hold: never shorter than a paid hourly hire.
  // With no hours given (the dialog opening), an accepted trip keeps its saved hold.
  if (durationHours === undefined || durationHours === null) {
    holdHours = openingHoldHours(assignmentRow, booking.durationHours)
  }
  holdHours = Math.max(holdHours, minimumHoldHours(booking.durationHours))

  const pickupTime = new Date(booking.pickupDatetime)
  const estimatedEndTime = tripEndFrom(pickupTime, holdHours)

  // Get all drivers with availability status
  const { data: drivers } = await supabase
    .from('vendor_drivers')
    .select('*')
    .eq('vendor_id', vendorApp.id)
    .eq('is_active', true)

  // Get category ID from vehicle type
  const { data: vehicleType } = await adminClient
    .from('vehicle_types')
    .select('category_id')
    .eq('id', booking.vehicleTypeId)
    .single()

  // Get all vehicles with availability status - filtered by booking category
  const bookingCategoryId = vehicleType?.category_id
  const { data: vehicles } = await supabase
    .from('vehicles')
    .select('*')
    .eq('business_id', vendorApp.id)
    // Unknown category matches nothing, as it always has.
    .eq('category_id', bookingCategoryId as string)

  // Every busy window for the whole fleet in one batched read, from the module that also
  // backs direct bookings, so "busy" means the same thing on both sides, including direct
  // bookings, which the old per-resource queries here never looked at. This assignment is
  // excluded so re-assigning or re-timing a booking is not blocked by its own hold.
  const busyWindows = await getBusyResourceWindows({
    vendorId: vendorApp.id,
    resourceIds: [
      ...(drivers || []).map((driver) => driver.id),
      ...(vehicles || []).map((vehicle) => vehicle.id),
    ],
    start: pickupTime,
    end: estimatedEndTime,
    excludeAssignmentId: assignmentId,
  })

  const conflictsByResource = new Map<string, typeof busyWindows>()
  for (const window of busyWindows) {
    const existing = conflictsByResource.get(window.resourceId)
    if (existing) {
      existing.push(window)
    } else {
      conflictsByResource.set(window.resourceId, [window])
    }
  }

  // Why an option is offered or not, in words the vendor can act on. A time conflict
  // already carries a formatted label; the standing flag has no window to describe, so
  // it needs wording of its own that points at the page where it is switched back.
  const driversWithAvailability = (drivers || []).map((driver) => {
    const conflicts = conflictsByResource.get(driver.id) ?? []
    // A terminated driver is never offered, even if the edit form left them flagged
    // available: acceptAndAssignResources refuses them (vendor audit #9).
    const terminated = driver.employment_status === 'terminated'
    const flaggedOff = !driver.is_available || terminated

    return {
      ...driver,
      availability: {
        // Flag first, exactly as before: a driver not flagged available is never offered.
        available: flaggedOff ? false : conflicts.length === 0,
        conflicts,
        unavailableReason: terminated
          ? 'Terminated on the Drivers page'
          : flaggedOff
            ? 'Marked unavailable on the Drivers page'
            : null,
      },
    }
  })

  const vehiclesWithAvailability = (vehicles || []).map((vehicle) => {
    const conflicts = conflictsByResource.get(vehicle.id) ?? []
    const flaggedOff = !vehicle.is_available

    return {
      ...vehicle,
      availability: {
        available: flaggedOff ? false : conflicts.length === 0,
        conflicts,
        unavailableReason: flaggedOff ? 'Marked out of service on the Vehicles page' : null,
      },
    }
  })

  return {
    durationHours: holdHours,
    /** 'accepted' means the dialog is changing a trip the vendor already took. */
    assignmentStatus: assignmentRow.status as string,
    /** The driver and vehicle the trip holds now, for the dialog to pre-select. */
    current: currentAssignmentSelection(assignmentRow),
    /** Hours the customer paid for on an hourly hire; the hold may not be shorter. */
    bookedHours: booking.durationHours,
    minimumHoldHours: minimumHoldHours(booking.durationHours),
    bookingTime: pickupTime.toISOString(),
    estimatedEndTime: estimatedEndTime.toISOString(),
    // Availability is judged against the booking's own window, never against the clock.
    // Once pickup is in the past that window is history, so a block or trip that is long
    // over in wall-clock terms still reports a conflict. Correct, and baffling without a
    // word of warning, so the dialog says it outright. Computed here because the server
    // owns the authoritative clock and the client must not disagree at hydration.
    pickupHasPassed: pickupTime.getTime() < Date.now(),
    drivers: driversWithAvailability,
    vehicles: vehiclesWithAvailability
  }
}

/**
 * Change how long an already-accepted booking holds its vehicle and driver.
 *
 * A trip that runs longer than the vendor first estimated would otherwise release both
 * resources on time and let them be taken by another booking. This moves the hold's end
 * instead, and refuses when another job already occupies the extended window.
 */
async function updateAssignmentDurationBody(
  assignmentId: string,
  durationHours: number
) {
  const holdHours = parseDurationHours(durationHours)
  const supabase = await createClient()
  const adminClient = createAdminClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    throw new VendorActionError('User not authenticated')
  }

  const { data: vendorApp } = await supabase
    .from('vendor_applications')
    .select('id')
    .eq('user_id', user.id)
    .single()

  if (!vendorApp) {
    throw new VendorActionError('Vendor application not found')
  }

  const { data: assignment, error: assignmentError } = await adminClient
    .from('booking_assignments')
    .select('id, vendor_id, status, driver_id, vehicle_id, completed_at, cancelled_at, estimated_duration_hours')
    .eq('id', assignmentId)
    .single()

  if (assignmentError || !assignment) {
    console.error('Assignment lookup failed for duration change:', {
      assignmentId,
      error: assignmentError,
    })
    throw new VendorActionError('Assignment not found. Please refresh and try again.')
  }

  if (assignment.vendor_id !== vendorApp.id) {
    console.error('Assignment ownership mismatch on duration change:', {
      assignmentId,
      assignmentVendorId: assignment.vendor_id,
      currentVendorId: vendorApp.id,
    })
    throw new VendorActionError('This assignment does not belong to your vendor account')
  }

  if (assignment.status !== 'accepted') {
    throw new VendorActionError('Only an accepted booking can have its duration changed.')
  }

  if (assignment.completed_at || assignment.cancelled_at) {
    throw new VendorActionError('This booking is already closed, so its resources are already free.')
  }

  if (!assignment.driver_id || !assignment.vehicle_id) {
    throw new VendorActionError('Assign a driver and vehicle before setting the duration.')
  }

  const booking = await getBookingFromAssignment(assignmentId)

  if (!booking) {
    throw new VendorActionError('Booking not found')
  }

  assertHoldCoversBooking(holdHours, booking.durationHours)

  const pickupTime = new Date(booking.pickupDatetime)
  const releaseAt = tripEndFrom(pickupTime, holdHours)

  // Only *other* jobs may block an extension. This booking's own hold is excluded.
  const conflicts = await findResourceConflicts({
    vendorId: vendorApp.id,
    vehicleId: assignment.vehicle_id,
    driverId: assignment.driver_id,
    start: pickupTime,
    end: releaseAt,
    excludeAssignmentId: assignmentId,
  })

  if (conflicts.vehicle.length > 0 || conflicts.driver.length > 0) {
    const blocking = [
      conflicts.vehicle[0] && `Vehicle is busy: ${conflicts.vehicle[0].label}`,
      conflicts.driver[0] && `Driver is busy: ${conflicts.driver[0].label}`,
    ].filter(Boolean)

    throw new VendorActionError(`${blocking.join('. ')}. Choose a shorter duration.`)
  }

  const previousHours = assignment.estimated_duration_hours

  // Service role: vendors can only read booking_assignments under RLS. Scoped to this
  // vendor's row and to 'accepted', so a booking closed since the check keeps its hold.
  const { data: durationRows, error: durationError } = await adminClient
    .from('booking_assignments')
    .update({ estimated_duration_hours: holdHours })
    .eq('id', assignmentId)
    .eq('vendor_id', vendorApp.id)
    .eq('status', 'accepted')
    .select('id')

  if (durationError) {
    console.error('Failed to store booking duration:', {
      message: durationError.message,
      assignmentId,
      holdHours,
    })
    throw new VendorActionError('Could not save the new duration. Please try again.')
  }

  if (!durationRows || durationRows.length === 0) {
    throw new VendorActionError('This booking is no longer accepted. Refresh your bookings list.')
  }

  try {
    const moved = await AvailabilityService.updateScheduleWindow(
      assignmentId,
      pickupTime,
      releaseAt
    )

    // No rows means this booking never got a hold. Accepted back when schedule failures
    // were swallowed. Create it now rather than leaving the resources free.
    if (moved === 0) {
      const created = await AvailabilityService.createSchedule(
        assignmentId,
        vendorApp.id,
        assignment.vehicle_id,
        assignment.driver_id,
        pickupTime,
        releaseAt
      )

      if (!created) {
        throw new VendorActionError('Could not reserve the vehicle and driver for the new window.')
      }
    }
  } catch (scheduleError) {
    // The stored duration must not claim a window the calendar does not hold, so put it back.
    await adminClient
      .from('booking_assignments')
      .update({ estimated_duration_hours: previousHours })
      .eq('id', assignmentId)
      .eq('vendor_id', vendorApp.id)

    console.error('Failed to move schedule window:', { assignmentId, error: scheduleError })
    throw scheduleError instanceof Error
      ? scheduleError
      : new Error('Could not update the booking duration. Please try again.')
  }

  try {
    revalidatePath('/vendor/bookings')
    // The detail route renders this same assignment, so the list alone is not enough.
    revalidatePath(`/vendor/bookings/${assignmentId}`)
    revalidatePath('/vendor/availability')
    revalidatePath('/admin/bookings')
    revalidatePath(`/admin/bookings/${booking.id}`)
  } catch (revalidationError) {
    console.error('Cache revalidation error (non-critical):', {
      error: revalidationError,
      assignmentId,
    })
  }

  return {
    success: true,
    durationHours: holdHours,
    releaseAt: releaseAt.toISOString(),
  }
}

async function completeBookingBody(assignmentId: string) {
  const supabase = await createClient()
  const adminClient = createAdminClient()

  // Get current user
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    throw new VendorActionError('User not authenticated')
  }

  // Get vendor application for current user
  const { data: vendorApp } = await supabase
    .from('vendor_applications')
    .select('id')
    .eq('user_id', user.id)
    .single()

  if (!vendorApp) {
    throw new VendorActionError('Vendor application not found')
  }

  // Get booking details using unified service
  const booking = await getBookingFromAssignment(assignmentId)

  if (!booking) {
    throw new VendorActionError('Booking not found')
  }

  // Verify this assignment belongs to the vendor
  const { data: assignment, error: assignmentError } = await adminClient
    .from('booking_assignments')
    .select('vendor_id, status')
    .eq('id', assignmentId)
    .single()

  if (assignmentError || !assignment) {
    throw new VendorActionError('Assignment not found')
  }

  if (assignment.vendor_id !== vendorApp.id) {
    throw new VendorActionError('Unauthorized: This assignment does not belong to your vendor account')
  }

  // Only a job the vendor actually took can be completed. Completing a cancelled one from a
  // stale tab would flip the booking back to completed after it was called off.
  if (assignment.status !== 'accepted') {
    throw new VendorActionError(
      `This booking can no longer be completed (${assignment.status}). Refresh your bookings list.`
    )
  }

  // A booking admin already cancelled stays cancelled, even when its assignment was left
  // accepted. Flipping it to completed would also block the refund, which needs cancelled.
  if ((BOOKING_STATUSES_CLOSED_TO_COMPLETION as readonly string[]).includes(booking.bookingStatus)) {
    throw new VendorActionError('This booking was cancelled, so it cannot be marked completed. Refresh your bookings list.')
  }

  // A trip cannot be completed before it happens. Completing early frees the driver and
  // vehicle for other bookings and removes the customer's and business's cancel option.
  if (!pickupTimeReached(booking.pickupDatetime, Date.now())) {
    throw new VendorActionError(
      `You can mark this trip completed after its pickup time (${formatBookingDateTime(booking.pickupDatetime)}).`
    )
  }

  // Everything that can refuse has refused by now. The writes below run in this order
  // because the database triggers make rollbacks noisy: an assignment put back to accepted
  // re-sends "vendor accepted" notices, and a booking put back from completed tells the
  // customer it un-finished. So the assignment is claimed first, scoped to this vendor and
  // still accepted; zero rows means a double click or a change elsewhere, and nothing at all
  // has been written.
  const completedAt = new Date().toISOString()
  const { data: claimedRows, error: assignmentUpdateError } = await adminClient
    .from('booking_assignments')
    .update({ status: 'completed', completed_at: completedAt, updated_at: completedAt })
    .eq('id', assignmentId)
    .eq('vendor_id', vendorApp.id)
    .eq('status', 'accepted')
    .select('id')

  if (assignmentUpdateError) {
    console.error('Error updating assignment status:', assignmentUpdateError)
    throw new VendorActionError('Failed to complete booking')
  }
  if (!claimedRows || claimedRows.length === 0) {
    throw new VendorActionError('This booking can no longer be completed. Refresh your bookings list.')
  }

  // The booking write is guarded too, in case admin cancelled it after the check above.
  const tableName = booking.bookingType === 'customer' ? 'bookings' : 'business_bookings'
  const { data: completedRows, error: updateError } = await adminClient
    .from(tableName)
    .update({ booking_status: 'completed', updated_at: new Date().toISOString() })
    .eq('id', booking.id)
    .not('booking_status', 'in', `(${BOOKING_STATUSES_CLOSED_TO_COMPLETION.join(',')})`)
    .select('id')

  if (updateError) {
    // The trip is recorded as done on the vendor side; the booking row just did not follow.
    // Leaving it is safer than rolling the assignment back (see above), and admin can
    // complete or cancel the booking from its page.
    console.error('Error updating booking status after the assignment was completed:', updateError)
    throw new VendorActionError('Failed to complete booking')
  }

  if (!completedRows || completedRows.length === 0) {
    // Admin cancelled the booking in between. Close the assignment the way admin's cancel
    // does, and release its holds, so the vendor side does not read as completed.
    const { error: closeError } = await adminClient
      .from('booking_assignments')
      .update({
        status: 'cancelled',
        completed_at: null,
        cancelled_at: new Date().toISOString(),
        cancellation_reason: 'Booking cancelled',
        updated_at: new Date().toISOString(),
      })
      .eq('id', assignmentId)
      .eq('status', 'completed')
    if (closeError) {
      console.error('Error closing the assignment of a cancelled booking:', closeError)
    }
    await AvailabilityService.removeSchedule(assignmentId)
    throw new VendorActionError('This booking was cancelled, so it cannot be marked completed. Refresh your bookings list.')
  }

  // Free vehicle and driver resources
  await AvailabilityService.removeSchedule(assignmentId)

  // Close the loop with the passenger and the business. Completing a trip previously sent
  // nothing at all, so the confirmation from before the trip was the last thing either of
  // them heard about it. Guarded on the booking being a business one, so the B2C path is
  // untouched, and never allowed to fail the completion it is reporting.
  if (booking.bookingType === 'business') {
    try {
      const details = await businessBookingEmailDetails(booking.id)

      if (details?.customerEmail) {
        await sendBusinessCustomerBookingCompletedEmail({
          businessAccountId: details.businessAccountId,
          customerName: details.customerName,
          customerEmail: details.customerEmail,
          businessName: details.businessName,
          bookingNumber: details.bookingNumber,
          tripNumber: details.tripNumber,
          pickupLocation: details.pickupLocation,
          dropoffLocation: details.dropoffLocation,
          pickupDateTime: details.pickupDateTime,
        })
      }

      if (details?.businessEmail) {
        await sendBusinessBookingStatusUpdateEmail({
          businessAccountId: details.businessAccountId,
          email: details.businessEmail,
          businessName: details.businessName,
          bookingNumber: details.bookingNumber,
          tripNumber: details.tripNumber,
          customerName: details.customerName,
          pickupLocation: details.pickupLocation,
          dropoffLocation: details.dropoffLocation,
          pickupDateTime: details.pickupDateTime,
          previousStatus: 'in_progress',
          newStatus: 'completed',
        })
      }
    } catch (completionEmailError) {
      console.error('Failed to send completion emails (non-critical):', completionEmailError)
    }
  }

  revalidatePath('/vendor/bookings')
  // The detail route renders this same assignment, so the list alone is not enough.
  revalidatePath(`/vendor/bookings/${assignmentId}`)
  revalidatePath('/admin/bookings')
  revalidatePath(`/admin/bookings/${booking.id}`)
  if (booking.bookingType === 'customer') {
    revalidatePath('/account')
  }

  return { success: true }
}
/**
 * A uuid, loosely. Guards the route parameter before it reaches Postgres: a non-uuid in a
 * `.eq()` against a uuid column raises 22P02 rather than returning no rows, which would turn
 * a mistyped URL into a 500 instead of a 404.
 */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Most interesting assignment first, for the legacy booking-id fallback below. */
const FALLBACK_STATUS_RANK: Record<string, number> = {
  accepted: 0,
  pending: 1,
  completed: 2,
}

/**
 * Loads one assignment for the signed-in vendor, with everything the detail page shows.
 *
 * Keyed on `booking_assignments.id`, not on a booking id. Vendor ownership exists only on the
 * assignment row, and for business bookings a booking id does not identify one: the
 * `unique_booking_vendor` index covers `(booking_id, vendor_id)`, and business rows leave
 * `booking_id` null, which Postgres treats as distinct.
 *
 * A booking id passed in the slot still resolves, because vendor mail sent before this route
 * existed links that way. It answers with a redirect to the canonical assignment URL rather
 * than rendering, so there is only ever one address for a job.
 */
export async function getVendorBookingDetail(
  id: string
): Promise<VendorBookingDetailResult> {
  if (!UUID_PATTERN.test(id)) return { status: 'not_found' }

  // Throws when the signed-in user has no approved vendor application. That is a hard stop,
  // but on a page it should read as "no such booking" rather than surfacing the error
  // boundary: an unapproved vendor has no bookings to be denied.
  let vendorId: string
  try {
    vendorId = await getCurrentVendorId()
  } catch {
    return { status: 'not_found' }
  }

  const adminClient = createAdminClient()

  const { data: assignment } = await adminClient
    .from('booking_assignments')
    .select(
      `
      id, booking_id, business_booking_id, vendor_id, status,
      assigned_at, accepted_at, rejected_at, rejection_reason,
      completed_at, auto_completed_at, cancelled_at, cancellation_reason,
      estimated_duration_hours, notes,
      driver:vendor_drivers(id, first_name, last_name, phone, license_number),
      vehicle:vehicles(id, make, model, year, registration_number, seats)
    `
    )
    .eq('id', id)
    .maybeSingle()

  // Not an assignment id. Try it as a booking id belonging to this vendor before giving up,
  // so links in already-delivered mail keep working.
  if (!assignment) {
    const { data: candidates } = await adminClient
      .from('booking_assignments')
      .select('id, status, assigned_at')
      .or(`booking_id.eq.${id},business_booking_id.eq.${id}`)
      .eq('vendor_id', vendorId)

    if (!candidates || candidates.length === 0) return { status: 'not_found' }

    const [best] = [...candidates].sort((a, b) => {
      const rank =
        (FALLBACK_STATUS_RANK[a.status] ?? 9) - (FALLBACK_STATUS_RANK[b.status] ?? 9)
      if (rank !== 0) return rank
      return new Date(b.assigned_at).getTime() - new Date(a.assigned_at).getTime()
    })

    return { status: 'redirect', assignmentId: best.id }
  }

  // The whole security boundary. `getUnifiedBookingDetails` below reads with the service role
  // and takes no vendor id, so it enforces nothing on its own; the assigned-bookings list is
  // safe only because of its own `.eq('vendor_id', ...)`. Without this comparison the route
  // would serve every booking in the system to any signed-in vendor.
  if (assignment.vendor_id !== vendorId) return { status: 'not_found' }

  const booking = await getBookingFromAssignment(assignment.id)
  if (!booking) return { status: 'not_found' }

  const isBusiness = booking.bookingType === 'business'

  const [extras, addonRows, passengerRows, rescheduleRows, holdRows] = await Promise.all([
    isBusiness
      ? adminClient
          .from('business_bookings')
          .select(
            'adults, children, infants, reference_number, business_account_id'
          )
          .eq('id', booking.id)
          .maybeSingle()
      : adminClient
          .from('bookings')
          .select('adults, children, infants, luggage_count')
          .eq('id', booking.id)
          .maybeSingle(),

    isBusiness
      ? adminClient
          .from('business_booking_addons')
          .select('id, quantity, child_ages, addon:addon_id(name, category, icon)')
          .eq('business_booking_id', booking.id)
      : adminClient
          .from('booking_amenities')
          .select(
            'id, quantity, child_ages, amenity_type, addon:addon_id(name, category, icon)'
          )
          .eq('booking_id', booking.id),

    isBusiness
      ? Promise.resolve({ data: [] as any[] })
      : adminClient
          .from('booking_passengers')
          .select('id, first_name, last_name, email, phone, is_primary')
          .eq('booking_id', booking.id)
          .order('is_primary', { ascending: false }),

    // Business only: the FK on this table points at `business_bookings` despite the
    // `booking_id` column name, so running it for a customer booking would match nothing.
    isBusiness
      ? adminClient
          .from('booking_datetime_modifications')
          .select('id, previous_datetime, new_datetime, modification_reason, created_at')
          .eq('booking_id', booking.id)
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [] as any[] }),

    adminClient
      .from('resource_schedules')
      .select('start_datetime, end_datetime')
      .eq('booking_assignment_id', assignment.id)
      .limit(1),
  ])

  const extraRow = (extras as any)?.data as any

  let clientName: string | null = null
  if (isBusiness && extraRow?.business_account_id) {
    const { data: account } = await adminClient
      .from('business_accounts')
      .select('business_name')
      .eq('id', extraRow.business_account_id)
      .maybeSingle()
    clientName = (account as any)?.business_name ?? null
  }

  // The two add-on tables disagree on column names and on how they price. Only the operational
  // half is carried across, so one card renders both.
  const addons: VendorBookingAddon[] = ((addonRows as any)?.data || []).map((row: any) => ({
    id: row.id,
    name: row.addon?.name || row.amenity_type || 'Additional service',
    category: row.addon?.category ?? null,
    icon: row.addon?.icon ?? null,
    quantity: row.quantity ?? 1,
    childAges: row.child_ages ?? null,
  }))

  const passengers: VendorBookingPassenger[] = ((passengerRows as any)?.data || []).map(
    (row: any) => ({
      id: row.id,
      firstName: row.first_name,
      lastName: row.last_name,
      email: row.email ?? null,
      phone: row.phone ?? null,
      isPrimary: !!row.is_primary,
    })
  )

  const reschedules: VendorBookingReschedule[] = ((rescheduleRows as any)?.data || []).map(
    (row: any) => ({
      id: row.id,
      previousDatetime: row.previous_datetime,
      newDatetime: row.new_datetime,
      reason: row.modification_reason ?? null,
      createdAt: row.created_at,
    })
  )

  const holdRow = ((holdRows as any)?.data || [])[0]
  const driver = (assignment as any).driver
  const vehicle = (assignment as any).vehicle

  const detail: VendorBookingDetail = {
    assignmentId: assignment.id,
    assignmentStatus: assignment.status,
    assignedAt: assignment.assigned_at,
    acceptedAt: assignment.accepted_at,
    rejectedAt: assignment.rejected_at,
    rejectionReason: assignment.rejection_reason,
    completedAt: assignment.completed_at,
    autoCompletedAt: assignment.auto_completed_at,
    cancelledAt: assignment.cancelled_at,
    cancellationReason: assignment.cancellation_reason,
    assignmentNotes: assignment.notes,
    estimatedDurationHours: assignment.estimated_duration_hours,
    hold: holdRow
      ? { startDatetime: holdRow.start_datetime, endDatetime: holdRow.end_datetime }
      : null,
    driver: driver
      ? {
          id: driver.id,
          firstName: driver.first_name,
          lastName: driver.last_name,
          phone: driver.phone,
          licenseNumber: driver.license_number,
        }
      : null,
    vehicle: vehicle
      ? {
          id: vehicle.id,
          make: vehicle.make,
          model: vehicle.model,
          year: vehicle.year,
          registrationNumber: vehicle.registration_number,
          seats: vehicle.seats ?? null,
        }
      : null,

    bookingId: booking.id,
    bookingType: booking.bookingType,
    bookingNumber: booking.bookingNumber,
    tripNumber: booking.tripNumber,
    referenceNumber: extraRow?.reference_number ?? null,
    bookingStatus: booking.bookingStatus,
    clientName,

    pickupDatetime: booking.pickupDatetime,
    pickupAddress: booking.pickupAddress || '',
    dropoffAddress: booking.dropoffAddress || '',
    fromLocationName: booking.fromLocations?.name ?? null,
    toLocationName: booking.toLocations?.name ?? null,
    pickupMapUrl: booking.pickupMapUrl,
    dropoffMapUrl: booking.dropoffMapUrl,
    flightNumber: booking.flightNumber,
    tripLabel: tripAssignmentLabel(
      {
        trip_type: booking.tripType,
        hourly_package: booking.hourlyPackage,
        duration_hours: booking.durationHours,
        included_km: booking.includedKm,
        leg_index: booking.legIndex,
      },
      booking.legCount
    ),
    bookedHours: booking.tripType === 'hourly' ? booking.durationHours : null,

    adults: extraRow?.adults ?? 0,
    children: extraRow?.children ?? 0,
    infants: extraRow?.infants ?? 0,
    passengerCount: booking.passengerCount,
    luggageCount: isBusiness ? null : extraRow?.luggage_count ?? null,

    vehicleTypeName: booking.vehicleTypes?.name ?? null,
    vehicleTypeCategory: booking.vehicleTypes?.vehicleCategories?.name ?? null,
    vehicleTypePassengerCapacity: booking.vehicleTypes?.passengerCapacity ?? null,
    vehicleTypeLuggageCapacity: booking.vehicleTypes?.luggageCapacity ?? null,

    customerName: booking.customerName,
    customerEmail: booking.customerEmail,
    customerPhone: booking.customerPhone,
    customerNotes: booking.customerNotes,

    addons,
    passengers,
    reschedules,

    totalPrice: booking.totalPrice,

    // Read the clock here, where it is legitimate, not during render.
    pickupHasPassed:
      assignment.status === 'pending' &&
      !!booking.pickupDatetime &&
      new Date(booking.pickupDatetime).getTime() < Date.now(),
    pickupTimeReached: pickupTimeReached(booking.pickupDatetime, Date.now()),
  }

  return { status: 'ok', detail }
}
