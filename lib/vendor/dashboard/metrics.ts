/**
 * Pure helpers behind the vendor dashboard numbers (vendor audit 2026-12-04, #8).
 * No clock and no database here: callers pass `now` and the rows, so every rule is tested
 * directly in tests/vendor/dashboard-metrics.test.ts.
 */

import { pickupTimeReached } from '@/lib/vendor/bookings/completion'

export interface BookingPipeline {
  /** Offers still open to accept: pickup is in the future. */
  pending: number
  /** Offers nobody accepted before pickup. They can only be rejected now. */
  expired: number
  upcoming: number
  completed: number
  cancelled: number
}

export interface PipelineRow {
  status: string
  pickupDatetime: string | null
}

/**
 * Counts the vendor's assignments by status. A pending offer whose pickup has passed is
 * `expired`, not `pending`: acceptAndAssignResources refuses it, so it is not "need action".
 * The same rule as Mark Completed (`pickupTimeReached`), so both sides of pickup agree.
 */
export function buildBookingPipeline(rows: readonly PipelineRow[], now: number): BookingPipeline {
  return rows.reduce<BookingPipeline>(
    (acc, row) => {
      switch (row.status) {
        case 'pending':
          return pickupTimeReached(row.pickupDatetime, now)
            ? { ...acc, expired: acc.expired + 1 }
            : { ...acc, pending: acc.pending + 1 }
        case 'accepted':
          return { ...acc, upcoming: acc.upcoming + 1 }
        case 'completed':
          return { ...acc, completed: acc.completed + 1 }
        case 'cancelled':
        case 'rejected':
          return { ...acc, cancelled: acc.cancelled + 1 }
        default:
          return acc
      }
    },
    { pending: 0, expired: 0, upcoming: 0, completed: 0, cancelled: 0 }
  )
}

/** Statuses of a trip that is not over yet, so it says nothing about the driver. */
const IN_FLIGHT_STATUSES = new Set(['pending', 'accepted'])

/**
 * Share of a driver's finished trips that were completed, 0 to 100. Upcoming accepted
 * trips are left out: counting them made a busy driver look unreliable.
 */
export function driverCompletionRate(statuses: readonly string[]): number {
  const finished = statuses.filter((s) => !IN_FLIGHT_STATUSES.has(s))
  if (finished.length === 0) return 0
  const completed = finished.filter((s) => s === 'completed').length
  return (completed / finished.length) * 100
}

export type ActivityType = 'update' | 'booking' | 'team' | 'security' | 'vehicle' | 'driver' | 'milestone'

/** A readable badge for a notification row, never its raw code such as `booking_status_changed`. */
export function activityTypeForNotification(type: string | null | undefined): ActivityType {
  if (type && (type.startsWith('booking_') || type.startsWith('assignment_'))) return 'booking'
  return 'update'
}

/** A copy of `items` ordered newest first by their ISO `at` time. */
export function newestFirst<T extends { at: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}
