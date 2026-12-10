/**
 * "Change Assignment" on a trip the vendor already accepted (vendor audit 2026-12-04,
 * follow-up #2).
 *
 * The dialog used to open empty at the default 3 hours whatever the trip held, so re-saving
 * it cut a longer hold short and released the vehicle and driver while the trip still ran.
 * These rules decide what it opens on and which saves are worth telling people about.
 */

import {
  MAX_TRIP_DURATION_HOURS,
  MIN_TRIP_DURATION_HOURS,
  defaultHoldHours,
  minimumHoldHours,
} from '@/lib/vendor/bookings/duration'

interface AssignmentHold {
  status: string
  estimated_duration_hours: number | null
}

interface AssignmentResources {
  status: string
  driver_id: string | null
  vehicle_id: string | null
}

export interface AssignmentSelection {
  driverId: string
  vehicleId: string
}

function isUsableHold(hours: number | null): hours is number {
  return (
    hours !== null &&
    Number.isInteger(hours) &&
    hours >= MIN_TRIP_DURATION_HOURS &&
    hours <= MAX_TRIP_DURATION_HOURS
  )
}

/**
 * Hours the dialog opens on. An accepted trip keeps the hold it already has (never below
 * the paid hours of an hourly hire); a new offer, or a saved value that is not a whole hour
 * in range, gets the usual default.
 */
export function openingHoldHours(assignment: AssignmentHold, bookedHours?: number | null): number {
  const saved = assignment.status === 'accepted' ? assignment.estimated_duration_hours : null
  if (!isUsableHold(saved)) return defaultHoldHours(bookedHours)
  return Math.max(saved, minimumHoldHours(bookedHours))
}

/** The driver and vehicle an accepted trip holds, for the dialog to pre-select. */
export function currentAssignmentSelection(assignment: AssignmentResources): AssignmentSelection | null {
  if (assignment.status !== 'accepted' || !assignment.driver_id || !assignment.vehicle_id) return null
  return { driverId: assignment.driver_id, vehicleId: assignment.vehicle_id }
}

/**
 * Whether a save emails the driver, the customer and (for business trips) the business.
 * The notices carry the driver's name and phone and nothing about the vehicle, so they go
 * on the first accept or a driver change. A vehicle or duration change alone would resend
 * the same details.
 */
export function sendsAssignmentNotices(
  previous: { status: string; driver_id: string | null },
  nextDriverId: string
): boolean {
  return previous.status === 'pending' || previous.driver_id !== nextDriverId
}

/**
 * The driver a save takes off an accepted trip, who must be told they are no longer on it.
 * Null on a first accept (nobody was on the trip), when the same driver is saved again, and
 * when the trip had no driver left (a deleted driver's id is cleared by the database).
 */
export function replacedDriverId(
  previous: { status: string; driver_id: string | null },
  nextDriverId: string
): string | null {
  if (previous.status !== 'accepted' || !previous.driver_id) return null
  return previous.driver_id === nextDriverId ? null : previous.driver_id
}
