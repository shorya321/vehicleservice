/**
 * Which assigned bookings the "Today's Pickups" card counts (vendor audit 2026-12-04, #13 A).
 *
 * "Today" is the operating-timezone day. The card used to compare `toDateString()` on the
 * server, whose clock is UTC, so a pickup between 00:00 and 04:00 Dubai counted on the
 * wrong day. A trip the vendor rejected, or that was cancelled or refunded, is not
 * scheduled, so it is not counted either.
 */

import { bookingDayKey } from '@/lib/utils/timezone'
import { BOOKING_STATUSES_CLOSED_TO_COMPLETION } from '@/lib/vendor/bookings/completion'

const CLOSED_ASSIGNMENT_STATUSES: readonly string[] = ['rejected', 'cancelled']

export interface TodaysPickupRow {
  status: string
  booking?: { pickup_datetime?: string | null; booking_status?: string | null } | null
}

/** `today` is the operating-timezone day as `yyyy-MM-dd` (`bookingToday()`). */
export function isTodaysPickup(row: TodaysPickupRow, today: string): boolean {
  const pickup = row.booking?.pickup_datetime
  if (!pickup || Number.isNaN(new Date(pickup).getTime())) return false
  if (CLOSED_ASSIGNMENT_STATUSES.includes(row.status)) return false
  if ((BOOKING_STATUSES_CLOSED_TO_COMPLETION as readonly string[]).includes(row.booking?.booking_status ?? '')) {
    return false
  }
  return bookingDayKey(pickup) === today
}
