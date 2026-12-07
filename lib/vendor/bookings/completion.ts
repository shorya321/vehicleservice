/**
 * When a vendor may mark an accepted trip completed (vendor audit 2026-12-04, #6).
 *
 * From the pickup time onward. Earlier than that the trip has not happened: completing it
 * frees the driver and vehicle for other bookings and takes away the customer's and the
 * business's cancel option. Pickup plus trip length was considered and rejected, because
 * it would make vendors wait hours to close a short airport transfer.
 *
 * Elapsed time only, so no timezone is involved: both sides are instants.
 */
export function pickupTimeReached(pickupDatetime: string | null | undefined, now: number): boolean {
  if (!pickupDatetime) return true
  const pickup = Date.parse(pickupDatetime)
  // A missing or unreadable time must not lock a vendor out of closing a finished trip.
  if (Number.isNaN(pickup)) return true
  return pickup <= now
}

/**
 * Shown when a vendor tries to accept an offer after its pickup time (vendor audit #8). The
 * same `pickupTimeReached` rule decides it, so an offer is open exactly until Mark Completed
 * becomes possible.
 */
export const OFFER_EXPIRED_MESSAGE =
  "This trip's pickup time has passed, so it can no longer be accepted. You can reject it, or contact the admin team."

/** Booking states a vendor must never overwrite with completed. Refund needs `cancelled`. */
export const BOOKING_STATUSES_CLOSED_TO_COMPLETION = ['cancelled', 'refunded'] as const

/**
 * How a completed trip is labelled. `auto_completed_at` is stamped by the database job
 * `auto_complete_finished_trips`, which closes a trip nobody marked completed 24 hours after
 * it ended, so vendor and admin can tell it apart from one the vendor confirmed.
 */
export function completedLabel(autoCompletedAt: string | null | undefined): string {
  return autoCompletedAt ? 'Completed automatically' : 'Completed'
}
