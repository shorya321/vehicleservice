/**
 * Vendor dashboard numbers (vendor audit 2026-12-04, #8).
 *
 * - An offer whose pickup has passed can no longer be accepted, so it is counted as
 *   expired instead of "need action".
 * - A driver's rate counts only trips that are over: upcoming accepted trips are not
 *   failures.
 * - Recent activities are ordered newest first and carry a readable type, never a raw
 *   notification code.
 */

import {
  buildBookingPipeline,
  driverCompletionRate,
  activityTypeForNotification,
  newestFirst,
} from '@/lib/vendor/dashboard/metrics'

const NOW = Date.parse('2026-12-07T12:00:00Z')
const HOUR = 3600_000
const iso = (ms: number) => new Date(ms).toISOString()

describe('buildBookingPipeline', () => {
  it('splits pending offers into actionable and expired by pickup time', () => {
    const pipeline = buildBookingPipeline(
      [
        { status: 'pending', pickupDatetime: iso(NOW + 3 * 24 * HOUR) },
        { status: 'pending', pickupDatetime: iso(NOW - 19 * 24 * HOUR) },
        { status: 'pending', pickupDatetime: iso(NOW) },
        { status: 'accepted', pickupDatetime: iso(NOW + HOUR) },
        { status: 'completed', pickupDatetime: iso(NOW - 30 * 24 * HOUR) },
        { status: 'cancelled', pickupDatetime: iso(NOW - HOUR) },
        { status: 'rejected', pickupDatetime: iso(NOW + HOUR) },
      ],
      NOW
    )

    expect(pipeline).toEqual({ pending: 1, expired: 2, upcoming: 1, completed: 1, cancelled: 2 })
  })

  it('keeps an accepted trip as upcoming even after its pickup (auto-complete closes it)', () => {
    const pipeline = buildBookingPipeline([{ status: 'accepted', pickupDatetime: iso(NOW - HOUR) }], NOW)
    expect(pipeline.upcoming).toBe(1)
  })

  it('returns all zeros for no assignments', () => {
    expect(buildBookingPipeline([], NOW)).toEqual({
      pending: 0,
      expired: 0,
      upcoming: 0,
      completed: 0,
      cancelled: 0,
    })
  })

  it('ignores a status it does not know', () => {
    expect(buildBookingPipeline([{ status: 'weird', pickupDatetime: iso(NOW) }], NOW)).toEqual({
      pending: 0,
      expired: 0,
      upcoming: 0,
      completed: 0,
      cancelled: 0,
    })
  })
})

describe('driverCompletionRate', () => {
  it('does not count upcoming accepted trips against the driver', () => {
    expect(driverCompletionRate(['completed', 'accepted', 'accepted', 'accepted'])).toBe(100)
  })

  it('counts cancelled trips as not completed', () => {
    expect(driverCompletionRate(['completed', 'cancelled'])).toBe(50)
  })

  it('is 0 when the driver has no finished trip', () => {
    expect(driverCompletionRate(['accepted'])).toBe(0)
    expect(driverCompletionRate([])).toBe(0)
  })
})

describe('activityTypeForNotification', () => {
  it('maps booking and assignment notices to booking', () => {
    expect(activityTypeForNotification('booking_status_changed')).toBe('booking')
    expect(activityTypeForNotification('booking_assigned')).toBe('booking')
    expect(activityTypeForNotification('assignment_cancelled')).toBe('booking')
  })

  it('maps anything else, including null, to update', () => {
    expect(activityTypeForNotification('payment_received')).toBe('update')
    expect(activityTypeForNotification(null)).toBe('update')
  })
})

describe('newestFirst', () => {
  it('orders by time, newest first, without changing the input', () => {
    const input = [
      { id: 'old', at: iso(NOW - 21 * 24 * HOUR) },
      { id: 'new', at: iso(NOW - 60_000) },
      { id: 'mid', at: iso(NOW - 2 * 24 * HOUR) },
    ]
    const copy = [...input]

    expect(newestFirst(input).map((a) => a.id)).toEqual(['new', 'mid', 'old'])
    expect(input).toEqual(copy)
  })
})
