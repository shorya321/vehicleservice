/**
 * Shared booking-payment finalizer.
 *
 * Single idempotent code path used by BOTH:
 *  - the client-initiated confirm route (`app/api/payment/confirm/route.ts`), and
 *  - the Stripe webhook backstop (`app/api/payment/webhook/route.ts`).
 *
 * Guarantees:
 *  - HMAC price-integrity re-verification (skipTtl) when signature fields exist.
 *  - Stripe charged-amount must equal DB `total_price`.
 *  - Booking is marked completed/confirmed only once (idempotent): a booking
 *    already in `payment_status === 'completed'` is a no-op (no duplicate emails).
 */

import { retrievePaymentIntent } from '@/lib/stripe/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendBookingConfirmationEmail } from '@/lib/email/services/booking-emails'
import { sendNewBookingNotificationEmail } from '@/lib/email/services/admin-emails'
import { getAdminEmail, getAppUrl } from '@/lib/email/config'
import { verifyBookingSignature, verifyPaymentAmount } from '@/lib/security/booking-hmac'
import { signatureSubject } from '@/lib/security/guest-checkout'
import { convertAmount } from '@/lib/currency/format'
import { getBookingTimezone } from '@/lib/utils/timezone'
import type { ExchangeRatesMap } from '@/lib/currency/types'
import { groupEmailTrip, hourlyEmailTrip } from '@/lib/trips/email-trip'
import type { Database } from '@/lib/supabase/types'

type AdminClient = ReturnType<typeof createAdminClient>
type BookingRow = Database['public']['Tables']['bookings']['Row']

export interface FinalizeBookingParams {
  paymentIntentId: string
  bookingId: string
  /** When set (client-confirm path), booking access is scoped to this customer. Omitted for webhook. */
  expectedCustomerId?: string
  /** Display currency for the confirmation email (from cookie); defaults to AED (webhook backstop). */
  userCurrency?: string
  /** Fallback email (authenticated user) when the primary passenger has none. */
  userEmail?: string
}

export interface FinalizeBookingResult {
  ok: boolean
  status: number
  error?: string
  booking?: unknown
  /** True when the booking was already completed and this call was a no-op. */
  alreadyCompleted?: boolean
}

/**
 * Finalize a booking after a successful Stripe PaymentIntent.
 * Returns a structured result with an HTTP-style status the callers map to a response.
 */
export async function finalizeBookingPayment(
  params: FinalizeBookingParams
): Promise<FinalizeBookingResult> {
  const { paymentIntentId, bookingId, expectedCustomerId, userCurrency = 'AED', userEmail } = params
  const adminClient = createAdminClient()

  // Fetch booking (scoped to customer when called from the authenticated confirm path)
  let query = adminClient.from('bookings').select('*').eq('id', bookingId)
  if (expectedCustomerId) {
    query = query.eq('customer_id', expectedCustomerId)
  }
  const { data: booking, error: fetchError } = await query.single()

  // No such row (PGRST116) or not one of our ids (22P02) is "not found" below. Anything else
  // is the database failing, which a retry can fix.
  if (fetchError && !['PGRST116', '22P02'].includes(fetchError.code)) {
    console.error('Failed to read booking for payment finalization:', fetchError)
    return { ok: false, status: 500, error: 'Failed to load booking' }
  }

  if (fetchError || !booking) {
    return { ok: false, status: 404, error: 'Booking not found' }
  }

  // A journey of a round trip or multi-city trip is paid through its group, never alone.
  if (booking.booking_group_id) {
    return { ok: false, status: 409, error: 'This journey is paid as part of its trip' }
  }

  // Idempotency guard: already finalized → no-op (no re-update, no duplicate emails)
  if (booking.payment_status === 'completed') {
    return { ok: true, status: 200, booking, alreadyCompleted: true }
  }

  // Stripe can deliver an old event again long after the money went back.
  if (booking.payment_status === 'refunded') {
    return { ok: false, status: 409, error: 'This booking has been refunded' }
  }

  // Re-verify HMAC signature to ensure booking wasn't tampered
  if (booking.price_signature && booking.price_signature_timestamp && booking.price_signature_nonce) {
    // The account id, or `guest:<email>` for a guest booking (see signatureSubject).
    const subject = signatureSubject(booking)
    if (!subject) {
      console.error('SECURITY ALERT: booking has no customer and no guest email at payment finalization', { bookingId })
      return { ok: false, status: 403, error: 'Booking integrity verification failed' }
    }
    const hmacResult = verifyBookingSignature(
      {
        bookingId: booking.id,
        totalPrice: booking.total_price,
        customerId: subject,
        vehicleTypeId: booking.vehicle_type_id,
        signature: booking.price_signature,
        timestamp: Number(booking.price_signature_timestamp),
        nonce: booking.price_signature_nonce,
      },
      { skipTtl: true }
    )

    if (!hmacResult.valid) {
      console.error('SECURITY ALERT: HMAC re-verification failed at payment finalization', {
        bookingId,
        reason: hmacResult.reason,
      })
      return { ok: false, status: 403, error: 'Booking integrity verification failed' }
    }
  }

  // Retrieve payment intent from Stripe and require success
  const paymentIntent = await retrievePaymentIntent(paymentIntentId)

  if (paymentIntent.status !== 'succeeded') {
    return { ok: false, status: 400, error: 'Payment not completed' }
  }

  // The intent must be this booking's own: a paid intent for another booking of the same
  // price must not confirm this one. Every intent is created with `metadata.bookingId`.
  if (paymentIntent.metadata?.bookingId !== bookingId) {
    console.error('SECURITY ALERT: PaymentIntent does not belong to this booking', { bookingId, paymentIntentId })
    return { ok: false, status: 403, error: 'Payment amount verification failed' }
  }

  // Verify Stripe amount matches DB total_price
  const amountCheck = verifyPaymentAmount(paymentIntent.amount, booking.total_price)
  if (!amountCheck.valid) {
    console.error('SECURITY ALERT: Payment amount mismatch', {
      bookingId,
      reason: amountCheck.reason,
      stripeAmount: paymentIntent.amount,
      dbTotalPrice: booking.total_price,
    })
    return { ok: false, status: 403, error: 'Payment amount verification failed' }
  }

  // Mark booking paid/confirmed. This is also the claim: the confirm route and the webhook
  // can both get here, and only the one that flips the status sends the emails.
  let updateQuery = adminClient
    .from('bookings')
    .update({
      payment_status: 'completed',
      booking_status: 'confirmed',
      stripe_charge_id: paymentIntent.latest_charge as string,
      paid_at: new Date().toISOString(),
      payment_method_details: {
        type: paymentIntent.payment_method_types[0],
        amount: paymentIntent.amount / 100, // Convert from cents
        currency: paymentIntent.currency,
      },
      updated_at: new Date().toISOString(),
      // A payment that lands after the unpaid-expiry job closed the booking still
      // wins: the card was charged and no vehicle was held. Undo only that expiry;
      // a customer or admin cancel is left exactly as before.
      ...(booking.payment_expired_at
        ? { payment_expired_at: null, cancelled_at: null, cancellation_reason: null }
        : {}),
    })
    .eq('id', bookingId)
  // Not `.or(...)`: PostgREST applies that to the updated row too and returns nothing.
  updateQuery = booking.payment_status === null
    ? updateQuery.is('payment_status', null)
    : updateQuery.not('payment_status', 'in', '(completed,refunded)')
  if (expectedCustomerId) {
    updateQuery = updateQuery.eq('customer_id', expectedCustomerId)
  }

  const { data: updatedBooking, error: updateError } = await updateQuery.select().maybeSingle()

  if (updateError) {
    console.error('Failed to update booking:', updateError)
    return { ok: false, status: 500, error: 'Failed to update booking status' }
  }
  if (!updatedBooking) {
    return { ok: true, status: 200, booking, alreadyCompleted: true }
  }

  // Fire-and-forget confirmation + admin notification emails
  await sendBookingEmails(adminClient, updatedBooking, userCurrency, userEmail)

  return { ok: true, status: 200, booking: updatedBooking }
}

/**
 * Sends the customer confirmation email (currency-converted) and the admin
 * notification email. Errors are swallowed/logged. Email failure must never
 * fail a paid booking.
 */
/**
 * A paid round trip or multi-city trip, described once. `updatedBooking` is then
 * its first journey, and the totals, extras and reference come from here.
 */
export interface GroupEmailSummary {
  groupNumber: string
  tripType: 'round_trip' | 'multi_city'
  legs: BookingRow[]
  subtotal: number
  discount: number
  total: number
}

export async function sendBookingEmails(
  adminClient: AdminClient,
  updatedBooking: BookingRow,
  userCurrency: string,
  userEmail?: string,
  group?: GroupEmailSummary
): Promise<void> {
  try {
    const bookingId = updatedBooking.id

    const { data: passenger } = await adminClient
      .from('booking_passengers')
      .select('first_name, last_name, email, phone')
      .eq('booking_id', bookingId)
      .eq('is_primary', true)
      .single()

    const { data: vehicleType } = await adminClient
      .from('vehicle_types')
      .select('name, passenger_capacity, luggage_capacity, category:vehicle_categories!category_id(name)')
      .eq('id', updatedBooking.vehicle_type_id)
      .single()

    const [{ data: pickupLocation }, { data: dropoffLocation }] = await Promise.all([
      updatedBooking.from_location_id
        ? adminClient.from('locations').select('name').eq('id', updatedBooking.from_location_id).single()
        : Promise.resolve({ data: null }),
      updatedBooking.to_location_id
        ? adminClient.from('locations').select('name').eq('id', updatedBooking.to_location_id).single()
        : Promise.resolve({ data: null }),
    ])

    const customerName = passenger
      ? `${passenger.first_name} ${passenger.last_name}`
      : 'Customer'
    const customerEmail = passenger?.email || userEmail || updatedBooking.guest_email || ''

    // Admin needs a number to call. The passenger row is the better source because it
    // describes whoever is actually travelling, but the field is optional at checkout,
    // so fall back to the account holder. The extra read only fires when it is empty.
    let customerPhone = passenger?.phone || ''
    if (!customerPhone && updatedBooking.customer_id) {
      const { data: profile } = await adminClient
        .from('profiles')
        .select('phone')
        .eq('id', updatedBooking.customer_id)
        .single()
      customerPhone = profile?.phone || ''
    }

    const pickupDatetime = new Date(updatedBooking.pickup_datetime)
    const pickupDate = pickupDatetime.toLocaleDateString('en-US', {
      timeZone: getBookingTimezone(),
      weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
    })
    const pickupTime = pickupDatetime.toLocaleTimeString('en-US', {
      timeZone: getBookingTimezone(),
      hour: '2-digit', minute: '2-digit',
    })

    // A group is charged once for every journey; its first journey carries the details.
    const legCount = group ? group.legs.length : 1
    const aedAmount = group ? group.total : updatedBooking.total_price
    let emailTotalAmount = aedAmount
    let emailCurrency = 'AED'
    let emailOriginalAmount: number | undefined
    let emailOriginalCurrency: string | undefined
    let exchangeRates: ExchangeRatesMap | null = null

    if (userCurrency !== 'AED') {
      const { data: rateRows } = await adminClient
        .from('exchange_rates')
        .select('target_currency, rate')
        .eq('base_currency', 'AED')

      if (rateRows && rateRows.length > 0) {
        const rates: ExchangeRatesMap = { AED: 1.0 }
        for (const row of rateRows) {
          rates[row.target_currency] = parseFloat(String(row.rate))
        }
        exchangeRates = rates

        emailTotalAmount = convertAmount(aedAmount, 'AED', userCurrency, rates)
        emailCurrency = userCurrency
        emailOriginalAmount = aedAmount
        emailOriginalCurrency = 'AED'
      }
    }

    const { data: amenities } = await adminClient
      .from('booking_amenities')
      .select('amenity_type, quantity, price, child_ages, addon:addons(name)')
      .eq('booking_id', bookingId)

    const amenityLabels: Record<string, string> = {
      child_seat_infant: 'Infant Seat',
      child_seat_booster: 'Booster Seat',
      extra_luggage: 'Extra Luggage',
    }

    const emailExtras = (amenities || []).map((a) => {
      const addonData = a.addon as unknown as { name: string } | null
      const label = a.amenity_type === 'addon' && addonData
        ? addonData.name
        : amenityLabels[a.amenity_type] || a.amenity_type
      return {
        label: legCount > 1 ? `${label} (${legCount} journeys)` : label,
        quantity: a.quantity || 1,
        price: a.price * legCount,
        // Undefined rather than null for non-child add-ons: the email template treats it as absent.
        // Survives the currency conversion below, which spreads each entry.
        childAges: a.child_ages ?? undefined,
      }
    })

    // For a group the fare line is every journey after the round-trip saving, so the lines
    // still add up to the total charged.
    const aedAmenitiesPrice = group
      ? group.legs.reduce((sum, leg) => sum + Number(leg.amenities_price ?? 0), 0)
      : updatedBooking.amenities_price ?? 0
    const aedBasePrice = group
      ? Math.round((group.total - aedAmenitiesPrice) * 100) / 100
      : updatedBooking.base_price
    let emailBasePrice = aedBasePrice
    let emailAmenitiesPrice = aedAmenitiesPrice
    let convertedExtras = emailExtras

    if (emailCurrency !== 'AED' && exchangeRates) {
      emailBasePrice = convertAmount(aedBasePrice, 'AED', emailCurrency, exchangeRates)
      emailAmenitiesPrice = convertAmount(aedAmenitiesPrice, 'AED', emailCurrency, exchangeRates)
      convertedExtras = emailExtras.map((e) => ({
        ...e,
        price: convertAmount(e.price, 'AED', emailCurrency, exchangeRates!),
      }))
    }

    const convertForEmail = (aed: number): number =>
      emailCurrency !== 'AED' && exchangeRates ? convertAmount(aed, 'AED', emailCurrency, exchangeRates) : aed
    const customerTrip = group ? groupEmailTrip(group, convertForEmail) : hourlyEmailTrip(updatedBooking, convertForEmail)
    const adminTrip = group ? groupEmailTrip(group) : hourlyEmailTrip(updatedBooking)
    const reference = group?.groupNumber ?? updatedBooking.booking_number

    if (customerEmail) {
      sendBookingConfirmationEmail({
        bookingId: updatedBooking.id,
        customerName,
        customerEmail,
        vehicleCategory: (vehicleType?.category as { name: string } | null)?.name || 'Vehicle',
        vehicleType: vehicleType?.name || undefined,
        passengerCapacity: vehicleType?.passenger_capacity ?? undefined,
        luggageCapacity: vehicleType?.luggage_capacity ?? undefined,
        pickupLocation: pickupLocation?.name || updatedBooking.pickup_address,
        dropoffLocation: dropoffLocation?.name || updatedBooking.dropoff_address,
        pickupDate,
        pickupTime,
        totalAmount: emailTotalAmount,
        currency: emailCurrency,
        bookingReference: reference,
        tripNumber: group ? group.groupNumber : updatedBooking.trip_number,
        originalAmount: emailOriginalAmount,
        originalCurrency: emailOriginalCurrency,
        passengerCount: updatedBooking.passenger_count,
        adults: updatedBooking.adults,
        children: updatedBooking.children,
        infants: updatedBooking.infants,
        basePrice: emailBasePrice,
        amenitiesPrice: emailAmenitiesPrice,
        extras: convertedExtras,
        customerNotes: updatedBooking.customer_notes ?? undefined,
        invoiceUrl: `${getAppUrl()}/api/booking/${reference}/invoice?currency=${emailCurrency}`,
        trip: customerTrip,
      }).catch((err) => console.error('Failed to send customer confirmation email:', err))
    }

    const appUrl = getAppUrl()
    sendNewBookingNotificationEmail({
      adminEmail: getAdminEmail(),
      bookingId: updatedBooking.id,
      bookingReference: reference,
      tripNumber: group ? group.groupNumber : updatedBooking.trip_number,
      customerName,
      customerEmail,
      customerPhone: customerPhone || 'Not provided',
      vehicleCategory: (vehicleType?.category as { name: string } | null)?.name || 'Vehicle',
      vehicleType: vehicleType?.name || undefined,
      pickupLocation: pickupLocation?.name || updatedBooking.pickup_address,
      dropoffLocation: dropoffLocation?.name || updatedBooking.dropoff_address,
      pickupDate,
      pickupTime,
      totalAmount: aedAmount,
      currency: 'AED',
      bookingDetailsUrl: `${appUrl}/admin/bookings`,
      trip: adminTrip,
    }).catch((err) => console.error('Failed to send admin booking notification email:', err))
  } catch (emailError) {
    console.error('Error preparing booking emails:', emailError)
  }
}
