/**
 * When an offline (direct) booking may be marked Completed (vendor audit 2026-12-04,
 * follow-up #1).
 *
 * From the pickup time onward, the same rule as assigned bookings (#6). Earlier than that
 * the trip has not happened: Completed releases the vehicle and driver (the overlap rules
 * ignore completed rows), so the slot could be sold twice, and the customer is emailed
 * that a trip still ahead of them is "Completed".
 *
 * Only Completed is gated. In Progress before pickup is normal (the driver is on the way)
 * and still holds the vehicle and driver.
 */

import { pickupTimeReached } from '@/lib/vendor/bookings/completion'

export const EARLY_COMPLETION_MESSAGE =
  "This trip's pickup time has not arrived yet, so it cannot be marked Completed. Keep it Confirmed or In Progress until then."

/** `pickupIso` is the stored pickup instant; `now` is epoch milliseconds. */
export function directCompletionAllowed(status: string, pickupIso: string, now: number): boolean {
  return status !== 'completed' || pickupTimeReached(pickupIso, now)
}
