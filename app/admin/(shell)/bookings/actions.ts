'use server'

import { AdminActionError, runAdminAction, type AdminActionResult } from '@/lib/admin/actions/action-result'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { requireAdminAction } from '@/lib/auth/admin-action'
import { after } from 'next/server'
import { getUnifiedBookingsList, createBookingAssignment, closeActiveAssignments, getUnifiedBookingDetails, type BookingType } from '@/lib/bookings/unified-service'
import { sendBookingAssignmentEmail, sendBookingUnassignmentEmail } from '@/lib/email/services/vendor-emails'
import { sendDriverBookingUnassignmentEmail } from '@/lib/email/services/driver-emails'
import {
  sendBusinessCustomerBookingCancelledEmail,
  sendBusinessCustomerBookingStatusUpdateEmail,
  sendBusinessVendorAssignedEmail,
} from '@/lib/business/email/services/business-emails'
import {
  notifyBusinessBookingCancelled,
  notifyBusinessBookingStatus,
} from '@/lib/business/email/notify'
import {
  buildBusinessSideRecipients,
  loadBookingCreatorById,
} from '@/lib/business/email/recipients'
import { getAppUrl } from '@/lib/email/config'
import { isActiveBookingStatus } from '@/lib/business/booking-utils'
import {
  businessDeleteBlockedReason,
  businessStatusChangeBlockedReason,
  quotationTripDeleteBlockedReason,
} from '@/lib/business/booking-guards'
import { moveTripToTrash, planCustomerDelete } from './trash-helpers'
import { expandToWholeBusinessTrips } from '@/lib/business/trips/delete-server'
import { format } from 'date-fns'
import { getBookingTimezone, toBookingTz, startOfBookingDayUtc, bookingDaysAgoUtc } from '@/lib/utils/timezone'
import { legLabel, tripAssignmentLabel, tripTypeLabel } from '@/lib/trips/display'
import type { AdminTripGroup } from '@/lib/trips/admin-types'
import { vendorAssignBlockedReason } from '@/lib/bookings/unpaid-expiry'
import { customerPaymentBlockedReason, customerStatusBlockedReason, customerTripPaidBlockedReason } from '@/lib/bookings/admin-booking-rules'
import { resolveCustomerDisplayName } from '@/lib/bookings/customer-display-name'
import { syncGroupAfterCancellation } from '@/app/account/lib/cancellation'
import { getSuspendedVendorIds, isVendorSuspended, SUSPENDED_VENDOR_ADMIN_MESSAGE } from '@/lib/vendor/suspension'
import { googleMapsUrl } from '@/lib/maps/google-maps-link'

export interface BookingFilters {
  search?: string
  status?: 'all' | 'pending' | 'confirmed' | 'completed' | 'cancelled'
  /** Pickup date window. Independent of booking_status. */
  timeframe?: 'all' | 'upcoming' | 'past'
  paymentStatus?: 'all' | 'pending' | 'processing' | 'completed' | 'failed' | 'refunded'
  bookingType?: 'all' | 'customer' | 'business'
  /** Round trip, multi-city and hourly live on customer bookings only. */
  tripType?: 'all' | 'one_way' | 'round_trip' | 'multi_city' | 'hourly'
  /** Inclusive Dubai calendar day (`yyyy-MM-dd`) the pickup must fall on or after. */
  dateFrom?: string
  /** Inclusive Dubai calendar day (`yyyy-MM-dd`) the pickup must fall on or before. */
  dateTo?: string
  /** Customer email, matched partially and case-insensitively. */
  customerId?: string
  /** One row per round trip / multi-city order. Only the list page sets it; CSV export keeps journeys. */
  groupTrips?: boolean
  page?: number
  limit?: number
}

export interface BookingWithCustomer {
  id: string
  booking_number: string
  trip_number: string
  bookingType?: 'customer' | 'business' // Added for unified booking assignment
  /** Null for a guest booking, or one whose customer was deleted. */
  customer_id: string | null
  /** Set on a guest checkout booking (no account). */
  guest_email?: string | null
  /** Customer bookings: set when the unpaid-expiry job closed the booking. */
  payment_expired_at?: string | null
  vehicle_type_id: string
  pickup_datetime: string
  pickup_address: string
  dropoff_address: string
  passenger_count: number
  base_price: number
  amenities_price: number
  total_price: number
  booking_status: string
  payment_status: string
  customer_notes: string | null
  cancellation_reason: string | null
  cancelled_at: string | null
  created_at: string
  updated_at: string
  stripe_payment_intent_id: string | null
  paid_at: string | null
  from_location_id?: string
  to_location_id?: string
  from_zone_id?: string
  to_zone_id?: string
  /** Trip columns (customer bookings). Absent on business rows, which are one way. */
  trip_type?: string | null
  hourly_package?: string | null
  duration_hours?: number | null
  included_km?: number | null
  leg_index?: number | null
  booking_group_id?: string | null
  discount_amount?: number | null
  refund_due?: number | null
  booking_group?: { group_number: string; leg_count: number } | null
  /** Set on the list's grouped row only: the trip's journeys that matched the filters, in travel order. */
  trip_legs?: BookingWithCustomer[]
  // Nested related data
  customer?: {
    id: string
    email: string
    full_name: string | null
    phone: string | null
    avatar_url: string | null
    role: string
    status: string
  } | null
  vehicle_type?: {
    id: string
    name: string
    passenger_capacity: number | null
    luggage_capacity: number | null
    description: string | null
    image_url: string | null
    price_multiplier?: number
  } | null
  from_location?: {
    id: string
    name: string
    type?: string
  } | null
  to_location?: {
    id: string
    name: string
    type?: string
  } | null
  from_zone?: {
    id: string
    name: string
    description?: string | null
  } | null
  to_zone?: {
    id: string
    name: string
    description?: string | null
  } | null
  // Vendor assignment data (array but will have max 1 item due to unique constraint)
  booking_assignments?: Array<{
    id: string
    vendor_id: string
    driver_id: string | null
    vehicle_id: string | null
    status: string
    assigned_at: string
    accepted_at: string | null
    /** Set when the database job closed this trip because nobody marked it completed. */
    auto_completed_at?: string | null
    notes: string | null
    vendor: {
      id: string
      business_name: string
      business_phone: string | null
      business_email: string | null
    } | null
    driver?: {
      id: string
      first_name: string
      last_name: string
      phone: string
    } | null
    vehicle?: {
      id: string
      make: string
      model: string
      registration_number: string
    } | null
  }>
}

/**
 * Get all bookings (customer + business) with filters
 * Uses unified service to query both booking types
 */
export async function getBookings(filters: BookingFilters = {}) {
  const {
    search = '',
    status = 'all',
    timeframe = 'all',
    bookingType = 'all',
    tripType = 'all',
    paymentStatus = 'all',
    dateFrom,
    dateTo,
    customerId,
    groupTrips = false,
    page = 1,
    limit = 10
  } = filters

  // Use unified service to get both customer and business bookings
  const { bookings, totalCount } = await getUnifiedBookingsList({
    search,
    status: status !== 'all' ? status : undefined,
    paymentStatus: paymentStatus !== 'all' ? paymentStatus : undefined,
    timeframe: timeframe !== 'all' ? timeframe : undefined,
    bookingType: bookingType !== 'all' ? bookingType as 'customer' | 'business' : undefined,
    tripType: tripType !== 'all' ? tripType : undefined,
    fromDate: dateFrom,
    toDate: dateTo,
    customerEmail: customerId,
    groupTrips,
    limit,
    offset: (page - 1) * limit,
  })

  return {
    bookings: bookings as any[], // Type compatibility with existing BookingWithCustomer
    total: totalCount,
    page,
    totalPages: Math.ceil(totalCount / limit)
  }
}

/**
 * Get booking details with type detection (works for both customer and business bookings)
 * @param bookingId - ID of the booking
 * @param bookingType - Type of booking ('customer' or 'business')
 */
/**
 * Google Maps links to the exact pickup and drop-off pins, so admin sees the same
 * point the vendor and driver get. Null when a location has no coordinates or the
 * trip has no destination (hourly hire). Never throws: a failed lookup only hides the links.
 */
async function locationMapUrls(
  adminClient: ReturnType<typeof createAdminClient>,
  fromLocationId: string | null,
  toLocationId: string | null
): Promise<{ pickup_map_url: string | null; dropoff_map_url: string | null }> {
  const ids = [fromLocationId, toLocationId].filter((id): id is string => Boolean(id))
  if (ids.length === 0) return { pickup_map_url: null, dropoff_map_url: null }
  const { data, error } = await adminClient
    .from('locations')
    .select('id, latitude, longitude, google_place_id')
    .in('id', ids)
  if (error) {
    console.error('Failed to load location pins for booking detail:', error)
    return { pickup_map_url: null, dropoff_map_url: null }
  }
  const byId = new Map((data ?? []).map((row) => [row.id, row]))
  return {
    pickup_map_url: fromLocationId ? googleMapsUrl(byId.get(fromLocationId)) : null,
    dropoff_map_url: toLocationId ? googleMapsUrl(byId.get(toLocationId)) : null,
  }
}

export async function getBookingDetailsByType(bookingId: string, bookingType: BookingType) {
  return getUnifiedBookingDetails(
    bookingType === 'customer' ? bookingId : undefined,
    bookingType === 'business' ? bookingId : undefined
  )
}

/**
 * Get booking details with automatic type detection (works for both customer and business bookings)
 * Tries customer bookings first, then business bookings if not found
 */
export async function getBookingDetails(bookingId: string) {
  const adminClient = createAdminClient()

  // Try customer booking first
  const { data: customerBooking, error: customerError } = await adminClient
    .from('bookings')
    .select(`
      *,
      customer:profiles!bookings_customer_id_fkey(
        id,
        email,
        full_name,
        phone,
        avatar_url,
        role,
        status
      ),
      vehicle_type:vehicle_types(
        id,
        name,
        passenger_capacity,
        luggage_capacity,
        description,
        image_url,
        price_multiplier
      ),
      booking_assignments!left(
        id,
        vendor_id,
        driver_id,
        vehicle_id,
        status,
        assigned_at,
        accepted_at,
        completed_at,
        auto_completed_at,
        cancelled_at,
        cancellation_reason,
        notes,
        vendor:vendor_applications!left(
          id,
          business_name,
          business_phone,
          business_email
        ),
        driver:vendor_drivers!left(
          id,
          first_name,
          last_name,
          phone,
          license_number
        ),
        vehicle:vehicles!left(
          id,
          make,
          model,
          year,
          registration_number
        )
      )
    `)
    .eq('id', bookingId)
    .single()

  // If customer booking found, process and return it
  if (customerBooking && !customerError) {
    // Get passengers separately
    const { data: passengers } = await adminClient
      .from('booking_passengers')
      .select('*')
      .eq('booking_id', bookingId)
      .order('is_primary', { ascending: false })

    // Get amenities separately with addon details
    const { data: amenities } = await adminClient
      .from('booking_amenities')
      .select(`
        *,
        addon:addons (
          id,
          name,
          icon
        )
      `)
      .eq('booking_id', bookingId)

    // Handle booking_assignments - could be null, single object, or array
    let assignments = customerBooking?.booking_assignments;
    if (!assignments) {
      assignments = [];
    } else if (!Array.isArray(assignments)) {
      assignments = [assignments];
    }

    const activeStatuses = ['pending', 'accepted', 'completed']
    assignments.sort((a: any, b: any) => {
      const aActive = activeStatuses.includes(a.status) ? 0 : 1
      const bActive = activeStatuses.includes(b.status) ? 0 : 1
      if (aActive !== bActive) return aActive - bActive
      return new Date(b.assigned_at).getTime() - new Date(a.assigned_at).getTime()
    })

    // Round trip / multi-city: the group this journey belongs to, and its other journeys.
    let tripGroup: AdminTripGroup | null = null
    if (customerBooking.booking_group_id) {
      const [{ data: group }, { data: legs }] = await Promise.all([
        adminClient
          .from('booking_groups')
          .select('id, group_number, trip_type, leg_count, subtotal, discount_percent, discount_amount, total_price, payment_status, booking_status, paid_at, stripe_payment_intent_id, payment_expired_at')
          .eq('id', customerBooking.booking_group_id)
          .single(),
        adminClient
          .from('bookings')
          .select('id, booking_number, trip_number, leg_index, pickup_address, dropoff_address, pickup_datetime, booking_status, payment_status, total_price, discount_amount, refund_due, booking_assignments(status, vendor:vendor_applications(business_name))')
          .eq('booking_group_id', customerBooking.booking_group_id)
          .order('leg_index', { ascending: true }),
      ])
      if (group) {
        tripGroup = {
          ...group,
          legs: (legs || []).map((leg) => {
            const active = (leg.booking_assignments || []).find((a) =>
              ['pending', 'accepted', 'completed'].includes(a.status)
            )
            return {
              id: leg.id,
              booking_number: leg.booking_number,
              trip_number: leg.trip_number,
              leg_index: leg.leg_index ?? 0,
              pickup_address: leg.pickup_address,
              dropoff_address: leg.dropoff_address,
              pickup_datetime: leg.pickup_datetime,
              booking_status: leg.booking_status,
              payment_status: leg.payment_status,
              total_price: Number(leg.total_price),
              discount_amount: Number(leg.discount_amount ?? 0),
              refund_due: leg.refund_due != null ? Number(leg.refund_due) : null,
              assignment_status: active?.status ?? null,
              vendor_name: (active?.vendor as { business_name: string } | null)?.business_name ?? null,
            }
          }),
        }
      }
    }

    const customerMaps = await locationMapUrls(
      adminClient,
      customerBooking.from_location_id,
      customerBooking.to_location_id
    )

    return {
      ...customerBooking,
      ...customerMaps,
      bookingType: 'customer' as const,
      booking_assignments: assignments,
      booking_passengers: passengers || [],
      booking_amenities: amenities || [],
      trip_group: tripGroup,
    }
  }

  // Try business booking
  const { data: businessBooking, error: businessError } = await adminClient
    .from('business_bookings')
    .select(`
      *,
      business_account:business_accounts!business_bookings_business_account_id_fkey(
        id,
        business_name,
        business_email,
        business_phone,
        address,
        city,
        country_code
      ),
      vehicle_type:vehicle_types(
        id,
        name,
        passenger_capacity,
        luggage_capacity,
        description,
        image_url,
        price_multiplier
      )
    `)
    .eq('id', bookingId)
    .single()

  // Separately fetch booking assignments for business bookings
  let businessAssignments: any[] = []
  if (businessBooking) {
    const { data: assignments } = await adminClient
      .from('booking_assignments')
      .select(`
        id,
        vendor_id,
        driver_id,
        vehicle_id,
        status,
        assigned_at,
        accepted_at,
        completed_at,
        auto_completed_at,
        cancelled_at,
        cancellation_reason,
        notes,
        vendor:vendor_applications!left(
          id,
          business_name,
          business_phone,
          business_email
        ),
        driver:vendor_drivers!left(
          id,
          first_name,
          last_name,
          phone,
          license_number
        ),
        vehicle:vehicles!left(
          id,
          make,
          model,
          year,
          registration_number
        )
      `)
      .eq('business_booking_id', bookingId)
      .order('assigned_at', { ascending: false })

    businessAssignments = assignments || []
    const activeStatuses = ['pending', 'accepted', 'completed']
    businessAssignments.sort((a: any, b: any) => {
      const aActive = activeStatuses.includes(a.status) ? 0 : 1
      const bActive = activeStatuses.includes(b.status) ? 0 : 1
      if (aActive !== bActive) return aActive - bActive
      return new Date(b.assigned_at).getTime() - new Date(a.assigned_at).getTime()
    })
  }

  // Fetch business booking addons
  let businessAddons: any[] = []
  if (businessBooking) {
    const { data: addons } = await adminClient
      .from('business_booking_addons')
      .select(`
        id,
        quantity,
        unit_price,
        total_price,
        child_ages,
        addon:addon_id(id, name, category, icon, description)
      `)
      .eq('business_booking_id', bookingId)

    businessAddons = addons || []
  }

  if (businessError || !businessBooking) {
    console.error('Booking not found in either customer or business bookings:', { customerError, businessError })
    throw new Error(`Failed to fetch booking details: Booking not found`)
  }

  // Business round trip / multi-city: same shape as the customer trip group above, read from
  // business_booking_groups. Paid once from the business wallet, so there is no Stripe intent.
  let businessTripGroup: AdminTripGroup | null = null
  if (businessBooking.booking_group_id) {
    const [{ data: group }, { data: legs }] = await Promise.all([
      adminClient
        .from('business_booking_groups')
        .select('id, group_number, trip_type, leg_count, subtotal, discount_percent, discount_amount, total_price, payment_status, booking_status, paid_at')
        .eq('id', businessBooking.booking_group_id)
        .single(),
      adminClient
        .from('business_bookings')
        .select('id, booking_number, trip_number, leg_index, pickup_address, dropoff_address, pickup_datetime, booking_status, payment_status, total_price, discount_amount, refund_due, booking_assignments!booking_assignments_business_booking_id_fkey(status, vendor:vendor_applications(business_name))')
        .eq('booking_group_id', businessBooking.booking_group_id)
        .order('leg_index', { ascending: true }),
    ])
    if (group) {
      businessTripGroup = {
        ...group,
        leg_count: Number(group.leg_count),
        subtotal: Number(group.subtotal),
        discount_percent: Number(group.discount_percent),
        discount_amount: Number(group.discount_amount),
        total_price: Number(group.total_price),
        stripe_payment_intent_id: null,
        payment_source: 'wallet',
        legs: (legs || []).map((leg) => {
          const active = (leg.booking_assignments || []).find((a) =>
            ['pending', 'accepted', 'completed'].includes(a.status)
          )
          return {
            id: leg.id,
            booking_number: leg.booking_number,
            trip_number: leg.trip_number,
            leg_index: leg.leg_index ?? 0,
            pickup_address: leg.pickup_address,
            dropoff_address: leg.dropoff_address,
            pickup_datetime: leg.pickup_datetime,
            booking_status: leg.booking_status,
            payment_status: leg.payment_status,
            total_price: Number(leg.total_price),
            discount_amount: Number(leg.discount_amount ?? 0),
            refund_due: leg.refund_due != null ? Number(leg.refund_due) : null,
            assignment_status: active?.status ?? null,
            vendor_name: (active?.vendor as { business_name: string } | null)?.business_name ?? null,
          }
        }),
      }
    }
  }

  const businessMaps = await locationMapUrls(
    adminClient,
    businessBooking.from_location_id,
    businessBooking.to_location_id
  )

  return {
    ...businessBooking,
    ...businessMaps,
    bookingType: 'business' as const,
    trip_group: businessTripGroup,
    booking_assignments: businessAssignments,
    booking_passengers: [], // Business bookings don't have passengers table
    // Business addons are reshaped into the customer-side booking_amenities shape so one admin UI
    // renders both. child_ages must be carried across too, or B2B child seats would show without
    // their ages while B2C ones show with them.
    booking_amenities: businessAddons.map(addon => ({
      id: addon.id,
      amenity_type: 'addon',
      quantity: addon.quantity,
      price: addon.total_price,
      child_ages: addon.child_ages,
      addon: addon.addon,
    })),
    // Map business_account to customer field for compatibility
    customer: businessBooking.business_account ? {
      id: businessBooking.business_account.id,
      email: businessBooking.business_account.business_email,
      full_name: businessBooking.business_account.business_name,
      phone: businessBooking.business_account.business_phone,
      avatar_url: null,
      role: 'business',
      status: 'active'
    } : null
  }
}

export async function updateBookingStatus(
  bookingId: string,
  status: 'pending' | 'confirmed' | 'completed' | 'cancelled',
  bookingType: 'customer' | 'business',
  cancellationReason?: string
) {
  // These actions write with the service role, so the admin check cannot be left to the
  // /admin route gate alone: a Server Action is reachable by its id from any signed-in session.
  const auth = await requireAdminAction()
  if ('error' in auth) return { error: auth.error }

  const adminClient = createAdminClient()

  const updateData: any = {
    booking_status: status,
    updated_at: new Date().toISOString()
  }

  if (status === 'cancelled') {
    updateData.cancelled_at = new Date().toISOString()
    if (cancellationReason) {
      updateData.cancellation_reason = cancellationReason
    }
  }

  // Select correct table based on booking type
  const tableName = bookingType === 'customer' ? 'bookings' : 'business_bookings'

  // Read the status before overwriting it. The notification emails report the change as
  // "from X to Y", and X used to be the literal string 'pending' regardless of reality,
  // so a booking going from confirmed to completed told the recipient it had been pending.
  const { data: beforeUpdate } = await adminClient
    .from(tableName)
    .select('booking_status')
    .eq('id', bookingId)
    .maybeSingle()

  const previousStatus = (beforeUpdate as { booking_status?: string } | null)?.booking_status ?? 'pending'

  // A status change to the status it already has is not a change. Without this the
  // row is rewritten and the whole notification set goes out again, so re-cancelling
  // an already-cancelled booking sent the passenger a second "your transfer has been
  // cancelled" for something they were told about days ago.
  if (beforeUpdate && previousStatus === status) {
    return { success: true, unchanged: true }
  }

  // Customer bookings: only the changes the admin panel offers (lib/bookings/admin-booking-rules).
  if (bookingType === 'customer') {
    if (status === 'pending') return { error: 'A booking cannot be moved back to pending.' }
    const { data: customerRow } = await adminClient
      .from('bookings')
      .select('booking_status, payment_status, payment_expired_at, booking_group_id')
      .eq('id', bookingId)
      .maybeSingle()
    if (!customerRow) return { error: 'Booking not found' }
    const blocked = customerStatusBlockedReason(customerRow, status)
    if (blocked) return { error: blocked }

    // A round trip or multi-city trip is confirmed as one, so the trip and its journeys agree.
    if (status === 'confirmed' && customerRow.booking_group_id) {
      return confirmCustomerTrip(customerRow.booking_group_id, bookingId)
    }
  }

  // A business booking's cancellation is final (its wallet may already have been refunded),
  // and a completed trip cannot be cancelled. Customer bookings keep their existing rules.
  if (bookingType === 'business' && beforeUpdate) {
    const blocked = businessStatusChangeBlockedReason(previousStatus, status)
    if (blocked) return { error: blocked }
  }

  // For a business booking the guard is repeated in the write itself, so a cancellation that
  // lands between the read above and this update (the portal, or another admin) cannot be undone.
  let statusUpdate = adminClient.from(tableName).update(updateData).eq('id', bookingId)
  if (bookingType === 'business') {
    statusUpdate = statusUpdate.neq('booking_status', 'cancelled')
    if (status === 'cancelled') statusUpdate = statusUpdate.neq('booking_status', 'completed')
  }
  const { data: changedRows, error } = await statusUpdate.select('id')

  if (error) {
    console.error('Error updating booking status:', error)
    throw new Error('Failed to update booking status')
  }

  if (bookingType === 'business' && (changedRows ?? []).length === 0) {
    return { error: 'This booking changed while you were editing it. Reload and try again.' }
  }

  // Close the assignment and free vehicle and driver when the booking is completed or
  // cancelled. Handled by the shared helper so cancelling writes the assignment status too,
  // and so a booking with more than one assignment row (any booking that was reassigned) is
  // still cleaned up. The `.single()` this replaces returned null for those and silently
  // left the driver and vehicle blocked.
  if (status === 'completed' || status === 'cancelled') {
    const { closed } = await closeActiveAssignments({
      bookingId: bookingType === 'customer' ? bookingId : undefined,
      businessBookingId: bookingType === 'business' ? bookingId : undefined,
      outcome: status,
      reason: cancellationReason || 'Cancelled by admin',
    })

    for (const assignment of closed) {
      // Notify driver of booking cancellation (non-blocking)
      if (status === 'cancelled' && assignment.driver_id) {
        try {
          const { data: driver } = await adminClient
            .from('vendor_drivers')
            .select('first_name, last_name, email')
            .eq('id', assignment.driver_id)
            .single()

          if (driver?.email) {
            const { data: vendorForDriver } = await adminClient
              .from('vendor_applications')
              .select('business_name')
              .eq('id', assignment.vendor_id)
              .single()

            const cancelBookingDetails = await getBookingDetailsForEmail(bookingId, bookingType)
            if (cancelBookingDetails) {
              await sendDriverBookingUnassignmentEmail({
                driverName: `${driver.first_name} ${driver.last_name}`,
                driverEmail: driver.email,
                bookingReference: cancelBookingDetails.bookingNumber,
                tripNumber: cancelBookingDetails.tripNumber || undefined,
                customerName: cancelBookingDetails.customerName,
                pickupLocation: cancelBookingDetails.pickupAddress,
                pickupDate: cancelBookingDetails.pickupDate,
                pickupTime: cancelBookingDetails.pickupTime,
                reason: cancellationReason || 'Booking cancelled',
                vendorName: vendorForDriver?.business_name || 'Your Company',
              })
            }
          }
        } catch (driverCancelEmailError) {
          console.error('Failed to send driver cancellation email (non-critical):', driverCancelEmailError)
        }
      }
    }
  }

  // Customer trip: once every journey is cancelled, the trip itself reads cancelled
  // (the same rule the customer's own cancellation applies).
  if (bookingType === 'customer' && status === 'cancelled') {
    const { data: cancelledRow } = await adminClient
      .from('bookings')
      .select('booking_group_id')
      .eq('id', bookingId)
      .maybeSingle()
    if (cancelledRow?.booking_group_id) {
      await syncGroupAfterCancellation(adminClient, cancelledRow.booking_group_id)
    }
  }

  // Send email notifications for business bookings
  if (bookingType === 'business') {
    // after() runs this once the response has been flushed, so the admin never waits on
    // mail. The sends are awaited in there because after() keeps the invocation alive only
    // while the promise its callback returns is pending: a callback that merely starts them
    // returns on the first tick, and on a serverless host the instance then freezes on top
    // of the send and its delivery-log row.
    after(async () => {
    const sends: Promise<unknown>[] = []
    try {
      const emailDetails = await getBusinessBookingEmailDetails(bookingId)
      if (emailDetails) {
        if (status === 'cancelled') {
          // Send customer cancellation email
          if (emailDetails.customerEmail) {
            sends.push(sendBusinessCustomerBookingCancelledEmail({
              businessAccountId: emailDetails.businessAccountId,
              customerName: emailDetails.customerName,
              customerEmail: emailDetails.customerEmail,
              businessName: emailDetails.businessName,
              bookingNumber: emailDetails.bookingNumber,
              tripNumber: emailDetails.tripNumber,
              pickupLocation: emailDetails.pickupLocation,
              dropoffLocation: emailDetails.dropoffLocation,
              pickupDateTime: emailDetails.pickupDateTime,
              cancellationReason,
            }).catch((err: unknown) => console.error('Failed to send customer cancel email:', err)))
          }

          // To the owner and to the staff member who created it. No actor is passed:
          // an admin is not a business member, so nobody's own action is being echoed.
          sends.push(notifyBusinessBookingCancelled(
            buildBusinessSideRecipients({
              ownerEmail: emailDetails.businessEmail || null,
              ownerName: emailDetails.businessName,
              creator: await loadBookingCreatorById(emailDetails.createdByUserId),
            }),
            {
              businessAccountId: emailDetails.businessAccountId,
              businessName: emailDetails.businessName,
              bookingNumber: emailDetails.bookingNumber,
              tripNumber: emailDetails.tripNumber,
              customerName: emailDetails.customerName,
              pickupLocation: emailDetails.pickupLocation,
              dropoffLocation: emailDetails.dropoffLocation,
              pickupDateTime: emailDetails.pickupDateTime,
              cancellationReason,
              // No refund path exists in this file, so nothing moved. The balance is the
              // real one rather than the 0 this used to claim.
              refundAmount: 0,
              newBalance: emailDetails.walletBalance,
              currency: emailDetails.currency,
              walletUrl: `${getAppUrl()}/business/wallet`,
            }
          ).catch((err: unknown) => console.error('Failed to send business cancel email:', err)))
        } else {
          // Two audiences, two templates. The passenger gets one written in the
          // business's voice to its customer; the owner gets the internal one that opens
          // "Hi {businessName}". Sending the owner template to the passenger, as this did,
          // greeted a customer of Acme Hotel as "Hi Acme Hotel,".
          if (emailDetails.customerEmail) {
            sends.push(sendBusinessCustomerBookingStatusUpdateEmail({
              businessAccountId: emailDetails.businessAccountId,
              email: emailDetails.customerEmail,
              businessName: emailDetails.businessName,
              bookingNumber: emailDetails.bookingNumber,
              tripNumber: emailDetails.tripNumber,
              customerName: emailDetails.customerName,
              pickupLocation: emailDetails.pickupLocation,
              dropoffLocation: emailDetails.dropoffLocation,
              pickupDateTime: emailDetails.pickupDateTime,
              previousStatus,
              newStatus: status,
            }).catch((err: unknown) => console.error('Failed to send customer status email:', err)))
          }

          // The creator copy is gated to 'confirmed' inside the notify layer: this
          // sender carries every status, and staff were scoped to the one that changes
          // what they tell the guest.
          sends.push(notifyBusinessBookingStatus(
            buildBusinessSideRecipients({
              ownerEmail: emailDetails.businessEmail || null,
              ownerName: emailDetails.businessName,
              creator: await loadBookingCreatorById(emailDetails.createdByUserId),
            }),
            {
              businessAccountId: emailDetails.businessAccountId,
              businessName: emailDetails.businessName,
              bookingNumber: emailDetails.bookingNumber,
              tripNumber: emailDetails.tripNumber,
              customerName: emailDetails.customerName,
              pickupLocation: emailDetails.pickupLocation,
              dropoffLocation: emailDetails.dropoffLocation,
              pickupDateTime: emailDetails.pickupDateTime,
              previousStatus,
              newStatus: status,
            }
          ).catch((err: unknown) => console.error('Failed to send business status email:', err)))
        }
      }
    } catch (emailError) {
      console.error('Failed to send status update emails:', emailError)
    }

    // Outside the catch: a send already handed over must still be drained even if the
    // lookup above threw partway through.
    await Promise.allSettled(sends)
    })
  }

  revalidatePath('/admin/bookings')
  revalidatePath(`/admin/bookings/${bookingId}`)

  return { success: true }
}

/**
 * Manual "Paid" for a customer round trip or multi-city trip: the trip and every journey
 * become paid and confirmed together, the same result as a card payment (finalize-group).
 * Every journey must still be pending; one cancelled journey blocks it.
 */
async function markCustomerTripPaid(groupId: string, bookingId: string): Promise<{ success?: boolean; error?: string }> {
  const adminClient = createAdminClient()
  const now = new Date().toISOString()

  const { data: legs, error: legsReadError } = await adminClient
    .from('bookings')
    .select('booking_status')
    .eq('booking_group_id', groupId)
  if (legsReadError) {
    console.error('Error reading trip journeys:', legsReadError)
    return { error: 'Failed to update payment status' }
  }
  const blocked = customerTripPaidBlockedReason(legs ?? [])
  if (blocked) return { error: blocked }

  const { data: group, error: groupError } = await adminClient
    .from('booking_groups')
    .update({ payment_status: 'completed', paid_at: now, booking_status: 'confirmed' })
    .eq('id', groupId)
    .eq('booking_status', 'pending')
    .in('payment_status', ['pending', 'processing'])
    .is('payment_expired_at', null)
    .select('id')
  if (groupError) {
    console.error('Error marking trip paid:', groupError)
    return { error: 'Failed to update payment status' }
  }
  if (!group || group.length === 0) {
    return { error: 'Only a trip waiting for payment can be marked paid.' }
  }

  const { error: legsError } = await adminClient
    .from('bookings')
    .update({ payment_status: 'completed', paid_at: now, booking_status: 'confirmed', updated_at: now })
    .eq('booking_group_id', groupId)
    .eq('booking_status', 'pending')
    .in('payment_status', ['pending', 'processing'])
  if (legsError) {
    console.error('Error marking trip journeys paid:', legsError)
    return { error: 'Failed to update payment status' }
  }

  revalidatePath('/admin/bookings')
  revalidatePath(`/admin/bookings/${bookingId}`)
  return { success: true }
}

/** Admin Confirm on a journey of a paid customer trip: the trip and its paid pending journeys. */
async function confirmCustomerTrip(groupId: string, bookingId: string): Promise<{ success?: boolean; error?: string }> {
  const adminClient = createAdminClient()
  const now = new Date().toISOString()

  const { error: legsError } = await adminClient
    .from('bookings')
    .update({ booking_status: 'confirmed', updated_at: now })
    .eq('booking_group_id', groupId)
    .eq('booking_status', 'pending')
    .eq('payment_status', 'completed')
  if (legsError) {
    console.error('Error confirming trip journeys:', legsError)
    throw new Error('Failed to update booking status')
  }

  const { error: groupError } = await adminClient
    .from('booking_groups')
    .update({ booking_status: 'confirmed' })
    .eq('id', groupId)
    .eq('booking_status', 'pending')
  if (groupError) {
    console.error('Error confirming trip:', groupError)
    throw new Error('Failed to update booking status')
  }

  revalidatePath('/admin/bookings')
  revalidatePath(`/admin/bookings/${bookingId}`)
  return { success: true }
}

export async function updatePaymentStatus(
  bookingId: string,
  status: 'pending' | 'processing' | 'completed' | 'failed' | 'refunded',
  bookingType: 'customer' | 'business',
  paymentError?: string
): Promise<{ success?: boolean; error?: string }> {
  const auth = await requireAdminAction()
  if ('error' in auth) return { error: auth.error }

  const adminClient = createAdminClient()

  // Same rule as updateBookingStatus above: the id alone does not say which table
  // the booking lives in. This used to be hardcoded to `bookings`, so every business
  // booking updated zero rows, which PostgREST does not report as an error, and the
  // caller showed a success toast for a write that never happened.
  const tableName = bookingType === 'customer' ? 'bookings' : 'business_bookings'

  // A business booking is paid from its wallet, so marking it refunded without moving money
  // would tell everyone a refund happened that did not. That goes through refundBusinessBooking.
  if (bookingType === 'business' && status === 'refunded') {
    return { error: 'Refund a business booking with Refund to wallet.' }
  }

  // And the reverse: a refunded business booking had its money returned to the wallet, so
  // relabelling it paid (or failed) would misstate a charge that no longer exists.
  if (bookingType === 'business') {
    const { data: current } = await adminClient
      .from('business_bookings')
      .select('payment_status')
      .eq('id', bookingId)
      .maybeSingle()
    if (current?.payment_status === 'refunded') {
      return { error: "A refunded business booking's payment status cannot be changed." }
    }
  }

  // Customer bookings: only the changes the admin panel offers (lib/bookings/admin-booking-rules).
  if (bookingType === 'customer') {
    if (status === 'pending' || status === 'processing') {
      return { error: 'A payment cannot be moved back to waiting.' }
    }
    const { data: customerRow } = await adminClient
      .from('bookings')
      .select('booking_status, payment_status, payment_expired_at, booking_group_id')
      .eq('id', bookingId)
      .maybeSingle()
    if (!customerRow) return { error: 'Booking not found' }
    const blocked = customerPaymentBlockedReason(customerRow, status)
    if (blocked) return { error: blocked }

    // A round trip or multi-city trip is paid as one: mark the trip and every journey.
    if (status === 'completed' && customerRow.booking_group_id) {
      return markCustomerTripPaid(customerRow.booking_group_id, bookingId)
    }
  }

  const updateData: any = {
    payment_status: status,
    updated_at: new Date().toISOString()
  }

  // `business_bookings` carries neither of these columns, only payment_status.
  if (tableName === 'bookings') {
    if (status === 'completed') {
      updateData.paid_at = new Date().toISOString()
      // A payment taken outside the website confirms the booking, the same as a card payment.
      updateData.booking_status = 'confirmed'
    }

    if (status === 'failed' && paymentError) {
      updateData.payment_error = paymentError
    }
  }

  // Select the touched row back so a no-match is an error instead of a silent success.
  let paymentUpdate = adminClient.from(tableName).update(updateData).eq('id', bookingId)
  // Customer "Paid" also confirms, so it may only land on a booking still waiting for payment.
  if (bookingType === 'customer' && status === 'completed') {
    paymentUpdate = paymentUpdate
      .eq('booking_status', 'pending')
      .in('payment_status', ['pending', 'processing'])
      .is('payment_expired_at', null)
  }
  const { data: updated, error } = await paymentUpdate.select('id')

  if (error) {
    console.error('Error updating payment status:', error)
    throw new Error('Failed to update payment status')
  }

  if (!updated || updated.length === 0) {
    console.error(`Error updating payment status: no ${tableName} row for id ${bookingId}`)
    throw new Error('Failed to update payment status')
  }

  revalidatePath('/admin/bookings')
  revalidatePath(`/admin/bookings/${bookingId}`)

  return { success: true }
}

const TEST_BOOKING_PATTERN = 'TEST-%'

type CountResult = { count: number | null; error: { message: string } | null }
type RevenueResult = { data: { total_price: number | string | null }[] | null; error: { message: string } | null }

function sumCounts(label: string, customer: CountResult, business: CountResult): number {
  if (customer.error) {
    console.error(`Error counting ${label} customer bookings:`, customer.error)
  }
  if (business.error) {
    console.error(`Error counting ${label} business bookings:`, business.error)
  }

  return (customer.count ?? 0) + (business.count ?? 0)
}

function sumRevenue(result: RevenueResult): number {
  if (result.error) {
    console.error('Error fetching revenue data:', result.error)
    return 0
  }

  return (result.data ?? []).reduce((sum, row) => sum + (Number(row.total_price) || 0), 0)
}

type AdminClient = ReturnType<typeof createAdminClient>

/**
 * Upcoming trips, counted the way the grouped bookings list shows them: each
 * single booking once, and each round trip or multi-city group once however many
 * of its journeys are still ahead. Two head counts, so nothing is downloaded.
 */
async function countUpcomingTrips(
  client: AdminClient,
  source: 'customer' | 'business',
  nowIso: string
): Promise<CountResult> {
  const singlesQuery =
    source === 'customer'
      ? client.from('bookings').select('*', { count: 'exact', head: true })
      : client.from('business_bookings').select('*', { count: 'exact', head: true })

  const groupsQuery =
    source === 'customer'
      ? client
          .from('booking_groups')
          .select('id, bookings!inner(id)', { count: 'exact', head: true })
          .gte('bookings.pickup_datetime', nowIso)
          .not('bookings.booking_number', 'like', TEST_BOOKING_PATTERN)
      : client
          .from('business_booking_groups')
          .select('id, business_bookings!inner(id)', { count: 'exact', head: true })
          .gte('business_bookings.pickup_datetime', nowIso)
          .not('business_bookings.booking_number', 'like', TEST_BOOKING_PATTERN)

  const [singles, groups] = await Promise.all([
    singlesQuery
      .is('booking_group_id', null)
      .gte('pickup_datetime', nowIso)
      .not('booking_number', 'like', TEST_BOOKING_PATTERN),
    groupsQuery,
  ])

  if (singles.error) {
    console.error(`Error counting upcoming ${source} single bookings:`, singles.error)
  }
  if (groups.error) {
    console.error(`Error counting upcoming ${source} trip groups:`, groups.error)
  }

  return { count: (singles.count ?? 0) + (groups.count ?? 0), error: null }
}

export async function getBookingStats() {
  const adminClient = createAdminClient()

  // "Upcoming" compares against a real instant, which needs no timezone.
  const now = new Date()

  // "Today" is a Dubai calendar day. Built from local getters this counted a
  // UTC day on the server, so the tile disagreed with the booking list beside
  // it, which already resolves Dubai midnights.
  const todayStart = startOfBookingDayUtc()
  const todayEnd = bookingDaysAgoUtc(-1)

  // Stats cover both booking sources, matching the unified list query.
  const countCustomer = () =>
    adminClient
      .from('bookings')
      .select('*', { count: 'exact', head: true })
      .not('booking_number', 'like', TEST_BOOKING_PATTERN)

  const countBusiness = () =>
    adminClient
      .from('business_bookings')
      .select('*', { count: 'exact', head: true })
      .not('booking_number', 'like', TEST_BOOKING_PATTERN)

  const [
    customerTotal,
    businessTotal,
    customerToday,
    businessToday,
    customerUpcoming,
    businessUpcoming,
    customerCompleted,
    businessCompleted,
    customerCancelled,
    businessCancelled,
    customerRevenue,
    businessRevenue,
  ] = await Promise.all([
    countCustomer(),
    countBusiness(),

    countCustomer()
      .gte('created_at', todayStart.toISOString())
      .lt('created_at', todayEnd.toISOString()),
    countBusiness()
      .gte('created_at', todayStart.toISOString())
      .lt('created_at', todayEnd.toISOString()),

    // Upcoming is a date fact, not a status. Matches the list's timeframe=upcoming filter,
    // which shows one row per trip: a round trip or multi-city order counts once.
    countUpcomingTrips(adminClient, 'customer', now.toISOString()),
    countUpcomingTrips(adminClient, 'business', now.toISOString()),

    countCustomer().eq('booking_status', 'completed'),
    countBusiness().eq('booking_status', 'completed'),

    // Checkouts closed unpaid by the expiry job were never bookings, so not cancellations.
    countCustomer().eq('booking_status', 'cancelled').is('payment_expired_at', null),
    countBusiness().eq('booking_status', 'cancelled'),

    adminClient
      .from('bookings')
      .select('total_price')
      .not('booking_number', 'like', TEST_BOOKING_PATTERN)
      .eq('payment_status', 'completed'),
    adminClient
      .from('business_bookings')
      .select('total_price')
      .not('booking_number', 'like', TEST_BOOKING_PATTERN)
      .eq('payment_status', 'completed'),
  ])

  return {
    total: sumCounts('total', customerTotal, businessTotal),
    today: sumCounts('today', customerToday, businessToday),
    upcoming: sumCounts('upcoming', customerUpcoming, businessUpcoming),
    completed: sumCounts('completed', customerCompleted, businessCompleted),
    cancelled: sumCounts('cancelled', customerCancelled, businessCancelled),
    revenue: sumRevenue(customerRevenue) + sumRevenue(businessRevenue),
  }
}

export async function exportBookingsToCSV(bookingIds: string[]) {
  const { bookings } = await getBookings({ limit: 10000 })

  // Filter to only selected bookings
  const selectedBookings = bookings.filter((b: any) => bookingIds.includes(b.id))

  const headers = [
    'Booking Number',
    'Booking Type',
    'Trip Type',
    'Trip Group',
    'Journey',
    'Hourly Duration (h)',
    'Customer Name',
    'Customer Email',
    'Customer Phone',
    'Pickup Date',
    'Pickup Time',
    'Pickup Address',
    'Dropoff Address',
    'Vehicle Type',
    'Passengers',
    'Base Price',
    'Amenities Price',
    'Total Price',
    'Trip Discount',
    'Refund Due',
    'Booking Status',
    'Payment Status',
    'Vendor',
    'Created At'
  ]

  const rows = selectedBookings.map((booking: any) => {
    const pickupDate = new Date(booking.pickup_datetime)
    const assignment = booking.booking_assignments?.[0]
    return [
      booking.booking_number,
      booking.bookingType || 'customer',
      tripTypeLabel(booking),
      booking.booking_group?.group_number || '',
      legLabel(booking, booking.booking_group?.leg_count) || '',
      booking.duration_hours ?? '',
      booking.customer_name || '',
      booking.customer_email || '',
      booking.customer_phone || '',
      pickupDate.toLocaleDateString('en-US', { timeZone: getBookingTimezone() }),
      pickupDate.toLocaleTimeString('en-US', { timeZone: getBookingTimezone() }),
      booking.pickup_address,
      booking.dropoff_address,
      booking.vehicle_types?.name || '',
      booking.passenger_count,
      booking.base_price,
      booking.amenities_price || 0,
      booking.total_price,
      booking.discount_amount || 0,
      booking.refund_due ?? '',
      booking.booking_status,
      booking.payment_status || '',
      assignment?.vendor?.business_name || '',
      new Date(booking.created_at).toLocaleString(undefined, { timeZone: getBookingTimezone() })
    ]
  })

  const csv = [
    headers.join(','),
    ...rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
  ].join('\n')

  return csv
}

/**
 * Which business bookings deleting `bookingId` removes, or why it may not.
 *
 * A journey takes its whole trip with it, as in the business portal, so a round trip is never
 * left with only its return. Every booking removed must be cancelled, completed or past
 * (deleting never refunds, so a live paid booking has to be cancelled first), and none may
 * belong to a quotation trip.
 */
async function planBusinessDelete(
  adminClient: ReturnType<typeof createAdminClient>,
  bookingId: string
): Promise<{ ids: string[] } | { error: string }> {
  const { data: booking, error } = await adminClient
    .from('business_bookings')
    .select('business_account_id')
    .eq('id', bookingId)
    .maybeSingle()
  if (error) return { error: 'Failed to load the booking' }
  if (!booking) return { error: 'Booking not found or already deleted' }

  const expanded = await expandToWholeBusinessTrips(adminClient, [bookingId], booking.business_account_id)
  if (expanded.error) return { error: 'Failed to load the rest of this trip' }

  const { data: rows, error: rowsError } = await adminClient
    .from('business_bookings')
    .select('id, booking_number, booking_status, pickup_datetime')
    .in('id', expanded.ids)
  if (rowsError) return { error: 'Failed to load the rest of this trip' }

  for (const row of rows ?? []) {
    const blocked = businessDeleteBlockedReason(row)
    if (blocked) {
      return { error: expanded.ids.length > 1 ? `${row.booking_number}: ${blocked}` : blocked }
    }
  }

  // A quotation stamps only a trip's first journey (converted_booking_id) and the trip itself
  // (converted_group_id), so both are checked; the later journeys carry no link of their own.
  const quotationChecks = [
    adminClient.from('business_quotation_items').select('id').in('converted_booking_id', expanded.ids).limit(1),
    ...(expanded.groupIds.length > 0
      ? [adminClient.from('business_quotation_items').select('id').in('converted_group_id', expanded.groupIds).limit(1)]
      : []),
  ]
  for (const { data: linked, error: linkError } of await Promise.all(quotationChecks)) {
    if (linkError) return { error: 'Failed to check whether this booking came from a quotation' }
    if ((linked ?? []).length > 0) {
      // The trash keeps the quotation line locked, so a quotation trip may go once it is fully
      // cancelled. A trip that ran stays: it is the history the quotation points to.
      const blocked = quotationTripDeleteBlockedReason(rows ?? [])
      if (blocked) return { error: blocked }
      break
    }
  }

  return { ids: expanded.ids }
}

export async function deleteBooking(
  bookingId: string,
  bookingType: 'customer' | 'business'
): Promise<{ success?: boolean; error?: string; deletedIds?: string[] }> {
  const auth = await requireAdminAction()
  if ('error' in auth) return { error: auth.error }

  const adminClient = createAdminClient()

  try {
    const plan = bookingType === 'customer'
      ? await planCustomerDelete(adminClient, bookingId)
      : await planBusinessDelete(adminClient, bookingId)
    if ('error' in plan) return { error: plan.error }

    // Read the notification details while the rows still exist. Everything the emails need
    // lives on the booking, and after the delete there is nothing left to read.
    const emailDetailsList = bookingType === 'business'
      ? await Promise.all(plan.ids.map((id) => getBusinessBookingEmailDetails(id)))
      : []

    const trashed = await moveTripToTrash(adminClient, { ids: plan.ids, source: bookingType, actorId: auth.userId })
    if ('error' in trashed) return { error: trashed.error }

    for (const emailDetails of emailDetailsList) {
      if (emailDetails) queueAdminDeleteEmails(emailDetails)
    }

    revalidatePath('/admin/bookings')
    return { success: true, deletedIds: plan.ids }
  } catch (err) {
    console.error('Error deleting booking:', err)
    return { error: 'Failed to delete booking' }
  }
}

type BusinessBookingEmailDetails = NonNullable<Awaited<ReturnType<typeof getBusinessBookingEmailDetails>>>

function queueAdminDeleteEmails(emailDetails: BusinessBookingEmailDetails): void {
  after(async () => {
    try {
      // Only when the trip was still ahead of them. Deleting a booking the
      // passenger already had a cancellation notice for sent them a second one,
      // which is exactly what the tidy-up of an old cancelled row looks like.
      // The business-side email below is NOT gated the same way: an admin
      // deleting a tenant's booking is an outside action with no in-app bell
      // behind it, so the owner has to hear about it either way.
      if (emailDetails.wasActive && emailDetails.customerEmail) {
        await sendBusinessCustomerBookingCancelledEmail({
          businessAccountId: emailDetails.businessAccountId,
          customerName: emailDetails.customerName,
          customerEmail: emailDetails.customerEmail,
          businessName: emailDetails.businessName,
          bookingNumber: emailDetails.bookingNumber,
          tripNumber: emailDetails.tripNumber,
          pickupLocation: emailDetails.pickupLocation,
          dropoffLocation: emailDetails.dropoffLocation,
          pickupDateTime: emailDetails.pickupDateTime,
          cancellationReason: 'Booking removed by administrator',
        })
      }

      await notifyBusinessBookingCancelled(
        buildBusinessSideRecipients({
          ownerEmail: emailDetails.businessEmail || null,
          ownerName: emailDetails.businessName,
          creator: await loadBookingCreatorById(emailDetails.createdByUserId),
        }),
        {
          businessAccountId: emailDetails.businessAccountId,
          businessName: emailDetails.businessName,
          bookingNumber: emailDetails.bookingNumber,
          tripNumber: emailDetails.tripNumber,
          customerName: emailDetails.customerName,
          pickupLocation: emailDetails.pickupLocation,
          dropoffLocation: emailDetails.dropoffLocation,
          pickupDateTime: emailDetails.pickupDateTime,
          cancellationReason: 'Booking removed by administrator',
          refundAmount: 0,
          newBalance: emailDetails.walletBalance,
          currency: emailDetails.currency,
          walletUrl: `${getAppUrl()}/business/wallet`,
        }
      )
    } catch (deleteEmailError) {
      console.error('Failed to send booking deletion emails:', deleteEmailError)
    }
  })
}

// Not exported: files with 'use server' may only export async functions.
interface BulkDeleteBookingsResult {
  success?: boolean
  deletedCount?: number
  failed?: { id: string; reason: string }[]
  error?: string
}

export async function bulkDeleteBookings(
  bookingIds: string[]
): Promise<BulkDeleteBookingsResult> {
  const auth = await requireAdminAction()
  if ('error' in auth) return { error: auth.error }

  const adminClient = createAdminClient()

  try {
    const deleted: string[] = []
    const failed: { id: string; reason: string }[] = []

    // Deleting a journey removes its whole trip, so the other journeys may already be gone.
    const alreadyDeleted = new Set<string>()

    for (const bookingId of bookingIds) {
      if (alreadyDeleted.has(bookingId)) continue
      // Try customer booking first
      const { data: customerBooking } = await adminClient
        .from('bookings')
        .select('id')
        .eq('id', bookingId)
        .maybeSingle()

      const bookingType: 'customer' | 'business' = customerBooking ? 'customer' : 'business'
      const result = await deleteBooking(bookingId, bookingType)
      for (const id of result.deletedIds ?? []) alreadyDeleted.add(id)

      if (result.error) {
        console.error(`Failed to delete booking ${bookingId}:`, result.error)
        failed.push({ id: bookingId, reason: result.error })
        // Journeys removed before a trip delete stopped are still gone.
        deleted.push(...(result.deletedIds ?? []))
      } else {
        deleted.push(...(result.deletedIds ?? [bookingId]))
      }
    }

    revalidatePath('/admin/bookings')

    if (deleted.length === 0) {
      return { error: failed[0]?.reason ?? 'No bookings were deleted' }
    }

    return { success: true, deletedCount: deleted.length, failed }
  } catch (err) {
    console.error('Error bulk deleting bookings:', err)
    return { error: 'Failed to delete some bookings' }
  }
}

export async function getAvailableVendors(vehicleTypeId?: string) {
  const adminClient = createAdminClient()

  const { data: vendors, error } = await adminClient
    .from('vendor_applications')
    .select(`
      id,
      business_name,
      business_email,
      business_phone,
      business_city
    `)
    .eq('status', 'approved')
    .order('business_name')

  if (error) {
    console.error('Error fetching vendors:', error)
    throw new Error('Failed to fetch vendors')
  }

  if (!vendors?.length) return []

  // Suspended vendors stay listed (so the admin sees why) but cannot be picked.
  const suspendedIds = await getSuspendedVendorIds(vendors.map(v => v.id))
  const withSuspension = vendors.map(v => ({ ...v, suspended: suspendedIds.has(v.id) }))

  if (!vehicleTypeId) {
    return withSuspension.map(v => ({ ...v, hasMatchingVehicle: false }))
  }

  let matchingBusinessIds = new Set<string>()
  try {
    const { data: matchingVehicles } = await adminClient
      .from('vehicles')
      .select('business_id')
      .eq('vehicle_type_id', vehicleTypeId)

    if (matchingVehicles) {
      matchingBusinessIds = new Set(matchingVehicles.map(v => v.business_id))
    }
  } catch (err) {
    console.error('Error fetching matching vehicles:', err)
  }

  const annotated = withSuspension.map(v => ({
    ...v,
    hasMatchingVehicle: matchingBusinessIds.has(v.id),
  }))

  return annotated.sort((a, b) => {
    if (a.hasMatchingVehicle && !b.hasMatchingVehicle) return -1
    if (!a.hasMatchingVehicle && b.hasMatchingVehicle) return 1
    return a.business_name.localeCompare(b.business_name)
  })
}

/**
 * Assign (or reassign) booking to vendor (works for both customer and business bookings)
 * On reassignment: cancels old assignment, cleans up resources, notifies previous vendor.
 */
export async function assignBookingToVendor(
  bookingId: string,
  bookingType: BookingType,
  vendorId: string,
  notes?: string,
  reassignmentReason?: string
): Promise<AdminActionResult<{ success: true }>> {
  return runAdminAction('assignBookingToVendor', 'Could not assign this booking. Please try again.', async () => {
    // Every other mutating action here checks for an admin; this one only checked for a session.
    const auth = await requireAdminAction()
    if ('error' in auth) {
      throw new AdminActionError(auth.error)
    }

    const supabase = await createClient()

    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      throw new AdminActionError('Your session has expired. Sign in again to continue.')
    }

    // Customer bookings go to a vendor only once paid (the UI hides the button too).
    if (bookingType === 'customer') {
      const { data: paymentRow, error: paymentError } = await createAdminClient()
        .from('bookings')
        .select('payment_status')
        .eq('id', bookingId)
        .maybeSingle()
      if (paymentError || !paymentRow) {
        throw new AdminActionError('This booking no longer exists.')
      }
      const blocked = vendorAssignBlockedReason('customer', paymentRow.payment_status)
      if (blocked) {
        throw new AdminActionError(blocked)
      }
    }

    // A suspended vendor takes no new work. The booking_assignments guard refuses it
    // too; checking first avoids cancelling the current assignment for nothing.
    if (await isVendorSuspended(vendorId)) {
      throw new AdminActionError(SUSPENDED_VENDOR_ADMIN_MESSAGE)
    }

    // Create assignment (automatically cancels any existing active assignment)
    const { cancelledAssignment, error } = await createBookingAssignment({
      bookingId: bookingType === 'customer' ? bookingId : undefined,
      businessBookingId: bookingType === 'business' ? bookingId : undefined,
      vendorId,
      assignedBy: user.id,
      cancellationReason: reassignmentReason,
      notes,
    })

    if (error) {
      console.error('Error creating booking assignment:', error)
      throw new AdminActionError('Could not assign this booking. Please try again.')
    }

    // If reassignment: clean up old resources and notify previous vendor
    if (cancelledAssignment) {
      // Free driver/vehicle schedules if old assignment was accepted
      if (cancelledAssignment.status === 'accepted') {
        try {
          const { AvailabilityService } = await import('@/lib/availability/service')
          await AvailabilityService.removeSchedule(cancelledAssignment.id)
        } catch (cleanupError) {
          console.error('Failed to clean up old assignment resources:', cleanupError)
        }
      }

      // Notify previous vendor (non-blocking)
      try {
        const adminClient = createAdminClient()
        const { data: oldVendor } = await adminClient
          .from('vendor_applications')
          .select('business_name, business_email')
          .eq('id', cancelledAssignment.vendor_id)
          .single()

        if (oldVendor?.business_email) {
          const bookingDetails = await getBookingDetailsForEmail(bookingId, bookingType)
          if (bookingDetails) {
            await sendBookingUnassignmentEmail({
              vendorName: oldVendor.business_name,
              vendorEmail: oldVendor.business_email,
              bookingReference: bookingDetails.bookingNumber,
              tripNumber: bookingDetails.tripNumber || undefined,
              customerName: bookingDetails.customerName,
              pickupLocation: bookingDetails.pickupAddress,
              pickupDate: bookingDetails.pickupDate,
              pickupTime: bookingDetails.pickupTime,
              reassignmentReason,
              bookingUrl: `${getAppUrl()}/vendor/bookings`,
            })
          }
        }
      } catch (emailError) {
        console.error('Failed to send unassignment email to previous vendor:', emailError)
      }

      // Notify previous driver if one was assigned (non-blocking)
      if (cancelledAssignment.driver_id) {
        try {
          const driverAdminClient = createAdminClient()
          const { data: oldDriver } = await driverAdminClient
            .from('vendor_drivers')
            .select('first_name, last_name, email')
            .eq('id', cancelledAssignment.driver_id)
            .single()

          if (oldDriver?.email) {
            const { data: oldVendorForDriver } = await driverAdminClient
              .from('vendor_applications')
              .select('business_name')
              .eq('id', cancelledAssignment.vendor_id)
              .single()

            const driverBookingDetails = await getBookingDetailsForEmail(bookingId, bookingType)
            if (driverBookingDetails) {
              await sendDriverBookingUnassignmentEmail({
                driverName: `${oldDriver.first_name} ${oldDriver.last_name}`,
                driverEmail: oldDriver.email,
                bookingReference: driverBookingDetails.bookingNumber,
                tripNumber: driverBookingDetails.tripNumber || undefined,
                customerName: driverBookingDetails.customerName,
                pickupLocation: driverBookingDetails.pickupAddress,
                pickupDate: driverBookingDetails.pickupDate,
                pickupTime: driverBookingDetails.pickupTime,
                reason: reassignmentReason,
                vendorName: oldVendorForDriver?.business_name || 'Your Company',
              })
            }
          }
        } catch (driverEmailError) {
          console.error('Failed to send driver unassignment email (non-critical):', driverEmailError)
        }
      }
    }

    // Send assignment email to new vendor (non-blocking)
    try {
      const bookingDetails = await getBookingDetailsForEmail(bookingId, bookingType)
      if (bookingDetails) {
        const adminClient = createAdminClient()
        const { data: vendor } = await adminClient
          .from('vendor_applications')
          .select('business_name, business_email')
          .eq('id', vendorId)
          .single()

        if (vendor?.business_email) {
          await sendBookingAssignmentEmail({
            bookingId,
            vendorName: vendor.business_name,
            vendorEmail: vendor.business_email,
            bookingReference: bookingDetails.bookingNumber,
            tripNumber: bookingDetails.tripNumber || undefined,
            customerName: bookingDetails.customerName,
            vehicleCategory: bookingDetails.vehicleCategory,
            vehicleType: bookingDetails.vehicleType,
            pickupLocation: bookingDetails.pickupAddress,
            dropoffLocation: bookingDetails.dropoffAddress,
            pickupDate: bookingDetails.pickupDate,
            pickupTime: bookingDetails.pickupTime,
            bookingUrl: `${getAppUrl()}/vendor/bookings`,
            tripLabel: bookingDetails.tripLabel ?? undefined,
            pickupMapUrl: bookingDetails.pickupMapUrl,
            dropoffMapUrl: bookingDetails.dropoffMapUrl,
            flightNumber: bookingDetails.flightNumber,
          })
        }
      }
    } catch (emailError) {
      console.error('Failed to send booking assignment email:', emailError)
    }

    // Tell the business its booking now has transport behind it.
    //
    // This path notified the incoming vendor, the outgoing vendor and the driver, and said
    // nothing to the business whose booking it is. Owner only: which supplier is fulfilling
    // the trip is not the passenger's concern.
    if (bookingType === 'business') {
      try {
        const details = await getBusinessBookingEmailDetails(bookingId)

        if (details?.businessEmail) {
          await sendBusinessVendorAssignedEmail({
            businessAccountId: details.businessAccountId,
            email: details.businessEmail,
            businessName: details.businessName,
            bookingId,
            bookingNumber: details.bookingNumber,
            tripNumber: details.tripNumber,
            customerName: details.customerName,
            pickupLocation: details.pickupLocation,
            dropoffLocation: details.dropoffLocation,
            pickupDateTime: details.pickupDateTime,
          })
        }
      } catch (ownerEmailError) {
        console.error('Failed to send vendor-assigned email to business:', ownerEmailError)
      }
    }

    revalidatePath('/admin/bookings')
    revalidatePath(`/admin/bookings/${bookingId}`)

    return { success: true as const }
  })
}

/**
 * Helper: fetch booking details needed for email notifications
 */
async function getBookingDetailsForEmail(bookingId: string, bookingType: BookingType) {
  const adminClient = createAdminClient()

  let bookingNumber = ''
  let tripNumber = ''
  let pickupAddress = 'TBD'
  let dropoffAddress = 'TBD'
  let pickupDatetimeStr = ''
  let vehicleTypeId = ''
  let customerName = 'Customer'
  let tripLabel: string | null = null
  let pickupMapUrl: string | null = null
  let dropoffMapUrl: string | null = null
  let flightNumber: string | null = null

  if (bookingType === 'business') {
    const { data: booking } = await adminClient
      .from('business_bookings')
      .select('booking_number, trip_number, pickup_address, dropoff_address, pickup_datetime, vehicle_type_id, customer_name, trip_type, hourly_package, duration_hours, included_km, leg_index, booking_group:booking_group_id(leg_count), from_location:locations!from_location_id(latitude, longitude, google_place_id), to_location:locations!to_location_id(latitude, longitude, google_place_id)')
      .eq('id', bookingId)
      .single()
    if (!booking) return null
    bookingNumber = booking.booking_number
    tripNumber = booking.trip_number || ''
    pickupAddress = booking.pickup_address || 'TBD'
    dropoffAddress = booking.dropoff_address || 'TBD'
    pickupDatetimeStr = booking.pickup_datetime
    vehicleTypeId = booking.vehicle_type_id
    customerName = booking.customer_name || 'Customer'
    // Business rows carry the same trip columns, so the vendor sees the same label either way.
    tripLabel = tripAssignmentLabel(booking, booking.booking_group?.leg_count ?? null)
    pickupMapUrl = googleMapsUrl(booking.from_location)
    dropoffMapUrl = googleMapsUrl(booking.to_location)
  } else {
    const { data: booking } = await adminClient
      .from('bookings')
      .select('booking_number, trip_number, pickup_address, dropoff_address, pickup_datetime, vehicle_type_id, customer_id, trip_type, hourly_package, duration_hours, included_km, leg_index, flight_number, booking_group:booking_group_id(leg_count), from_location:locations!from_location_id(latitude, longitude, google_place_id), to_location:locations!to_location_id(latitude, longitude, google_place_id)')
      .eq('id', bookingId)
      .single()
    if (!booking) return null
    tripLabel = tripAssignmentLabel(booking, booking.booking_group?.leg_count ?? null)
    pickupMapUrl = googleMapsUrl(booking.from_location)
    dropoffMapUrl = googleMapsUrl(booking.to_location)
    flightNumber = booking.flight_number ?? null
    bookingNumber = booking.booking_number
    tripNumber = booking.trip_number || ''
    pickupAddress = booking.pickup_address || 'TBD'
    dropoffAddress = booking.dropoff_address || 'TBD'
    pickupDatetimeStr = booking.pickup_datetime
    vehicleTypeId = booking.vehicle_type_id
    // Guest checkout leaves customer_id NULL, so the primary passenger is the only
    // name a guest booking has. Every leg of a trip gets its own passenger row.
    const { data: passenger } = await adminClient
      .from('booking_passengers')
      .select('first_name, last_name')
      .eq('booking_id', bookingId)
      .eq('is_primary', true)
      .maybeSingle()
    let profileName: string | null = null
    if (booking.customer_id) {
      const { data: profile } = await adminClient
        .from('profiles')
        .select('full_name')
        .eq('id', booking.customer_id)
        .single()
      profileName = profile?.full_name ?? null
    }
    customerName = resolveCustomerDisplayName(passenger, profileName)
  }

  const { data: vehicleType } = await adminClient
    .from('vehicle_types')
    .select('name, vehicle_categories(name)')
    .eq('id', vehicleTypeId)
    .single()

  const pickupDatetime = toBookingTz(pickupDatetimeStr)
  const categoryName = (vehicleType as any)?.vehicle_categories?.name || 'Vehicle'

  return {
    bookingNumber,
    tripNumber,
    customerName,
    vehicleCategory: categoryName,
    vehicleType: vehicleType?.name || 'Vehicle',
    pickupAddress,
    dropoffAddress,
    pickupDate: format(pickupDatetime, 'MMMM d, yyyy'),
    pickupTime: format(pickupDatetime, 'h:mm a'),
    tripLabel,
    pickupMapUrl,
    dropoffMapUrl,
    flightNumber,
  }
}

/**
 * Helper: fetch business booking details needed for email notifications
 */
async function getBusinessBookingEmailDetails(bookingId: string) {
  const adminClient = createAdminClient()

  const { data: booking } = await adminClient
    .from('business_bookings')
    .select(`
      booking_number, trip_number, customer_name, customer_email,
      booking_status, pickup_address, dropoff_address, pickup_datetime,
      business_account_id, created_by_user_id,
      from_location:from_location_id(name),
      to_location:to_location_id(name)
    `)
    .eq('id', bookingId)
    .single()

  if (!booking) return null

  const { data: account } = await adminClient
    .from('business_accounts')
    .select('business_name, business_email, currency, wallet_balance')
    .eq('id', booking.business_account_id)
    .single()

  const pickupLocation = (booking.from_location as any)?.name
    ? `${(booking.from_location as any).name}${booking.pickup_address ? ` - ${booking.pickup_address}` : ''}`
    : booking.pickup_address || 'N/A'

  const dropoffLocation = (booking.to_location as any)?.name
    ? `${(booking.to_location as any).name}${booking.dropoff_address ? ` - ${booking.dropoff_address}` : ''}`
    : booking.dropoff_address || 'N/A'

  const pickupDateTime = new Date(booking.pickup_datetime).toLocaleString('en-US', { timeZone: getBookingTimezone(),
    dateStyle: 'full',
    timeStyle: 'short',
  })

  return {
    // Already selected above; returned so that every business email sent from an admin
    // session can be routed through the tenant's own SMTP credentials and brand rather
    // than silently falling back to the platform's.
    businessAccountId: booking.business_account_id as string,
    bookingNumber: booking.booking_number,
    tripNumber: booking.trip_number || undefined,
    customerName: booking.customer_name || 'Customer',
    customerEmail: booking.customer_email,
    /** Whether the passenger still had a trip ahead of them when this was read. */
    wasActive: isActiveBookingStatus(booking.booking_status as string | null),
    businessName: account?.business_name || 'Business',
    businessEmail: account?.business_email || '',
    currency: account?.currency || 'AED',
    /** business_users.id of whoever created the booking, for the staff copy. */
    createdByUserId: (booking.created_by_user_id as string) || null,
    /**
     * The tenant's balance as it stands. Cancelling from admin moves no money - there is
     * no refund path in this file - so this is the unchanged figure, and the emails used
     * to hardcode it to 0 and tell owners their wallet was empty.
     */
    walletBalance: Number(account?.wallet_balance ?? 0),
    pickupLocation,
    dropoffLocation,
    pickupDateTime,
  }
}

export async function getBookingAssignment(bookingId: string) {
  const adminClient = createAdminClient()
  
  const { data: assignment, error } = await adminClient
    .from('booking_assignments')
    .select(`
      *,
      vendor:vendor_applications(
        id,
        business_name,
        business_email,
        business_phone
      ),
      driver:vendor_drivers(
        id,
        first_name,
        last_name,
        phone
      ),
      vehicle:vehicles(
        id,
        make,
        model,
        registration_number
      )
    `)
    .eq('booking_id', bookingId)
    .single()
  
  if (error && error.code !== 'PGRST116') { // PGRST116 is "no rows returned"
    console.error('Error fetching booking assignment:', error)
    throw new Error('Failed to fetch booking assignment')
  }
  
  return assignment
}
