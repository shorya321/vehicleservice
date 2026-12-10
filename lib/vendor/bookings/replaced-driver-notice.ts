import type { SupabaseClient } from '@supabase/supabase-js'
import { format } from 'date-fns'
import { sendDriverBookingUnassignmentEmail } from '@/lib/email/services/driver-emails'
import { toBookingTz } from '@/lib/utils/timezone'

/** The trip details the "Trip Removed" email shows. */
export interface ReplacedDriverTrip {
  bookingNumber: string
  tripNumber?: string | null
  customerName: string
  pickupAddress?: string | null
  pickupDatetime: string
}

interface ReplacedDriverNotice {
  vendorId: string
  driverId: string
  trip: ReplacedDriverTrip
}

/**
 * Emails the driver that Change Assignment took off an accepted trip (vendor audit
 * 2026-12-10, gap 6). Before this, only the new driver heard anything and the old one could
 * still turn up.
 *
 * Call it only after the change is saved. It never throws: the change already stands, so a
 * missing driver, a driver without an email address or a failed send is logged and skipped.
 * The driver is read scoped to the vendor, so an id from another vendor reads nothing.
 */
export async function notifyReplacedDriver(
  admin: SupabaseClient,
  { vendorId, driverId, trip }: ReplacedDriverNotice
): Promise<void> {
  try {
    const { data: driver, error } = await admin
      .from('vendor_drivers')
      .select('first_name, last_name, email')
      .eq('id', driverId)
      .eq('vendor_id', vendorId)
      .maybeSingle()

    if (error) {
      console.error('Could not load the removed driver for the trip-removed email:', error.message)
      return
    }
    if (!driver?.email) return

    const { data: vendor } = await admin
      .from('vendor_applications')
      .select('business_name')
      .eq('id', vendorId)
      .maybeSingle()
    const vendorName = vendor?.business_name || 'Your Company'
    const pickup = toBookingTz(trip.pickupDatetime)

    const result = await sendDriverBookingUnassignmentEmail({
      driverName: `${driver.first_name} ${driver.last_name}`,
      driverEmail: driver.email,
      bookingReference: trip.bookingNumber,
      tripNumber: trip.tripNumber || undefined,
      customerName: trip.customerName,
      pickupLocation: trip.pickupAddress || 'TBD',
      pickupDate: format(pickup, 'MMMM d, yyyy'),
      pickupTime: format(pickup, 'h:mm a'),
      reason: `Moved to another driver by ${vendorName}`,
      vendorName,
    })

    if (!result?.success) {
      console.error('Trip-removed email to the removed driver was not sent:', result?.error ?? 'unknown error')
    }
  } catch (sendError: unknown) {
    console.error('Failed to email the removed driver (non-critical):', sendError)
  }
}
