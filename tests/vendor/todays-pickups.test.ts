/**
 * "Today's Pickups" on the vendor bookings page (vendor audit 2026-12-04, #13 A).
 * Jest pins TZ=UTC, the production server clock: the old toDateString() check compared
 * UTC days there, so pickups between 00:00 and 04:00 Dubai landed on the wrong day.
 */

import { isTodaysPickup } from '@/lib/vendor/bookings/todays-pickups'

const TODAY = '2026-12-08' // Dubai

function row(pickup: string | null, status = 'accepted', bookingStatus = 'confirmed') {
  return { status, booking: pickup === null ? null : { pickup_datetime: pickup, booking_status: bookingStatus } }
}

describe('isTodaysPickup: the Dubai day', () => {
  it.each([
    ['00:00 Dubai, the first moment', '2026-12-07T20:00:00Z'],
    ['02:00 Dubai, missed by the old UTC check', '2026-12-07T22:00:00Z'],
    ['03:59 Dubai', '2026-12-07T23:59:59Z'],
    ['12:00 Dubai', '2026-12-08T08:00:00Z'],
    ['23:59:59 Dubai, the last moment', '2026-12-08T19:59:59Z'],
  ])('counts %s', (_label, pickup) => {
    expect(isTodaysPickup(row(pickup), TODAY)).toBe(true)
  })

  it.each([
    ['23:59 Dubai yesterday', '2026-12-07T19:59:59Z'],
    ['00:00 Dubai tomorrow', '2026-12-08T20:00:00Z'],
    ['02:00 Dubai tomorrow, counted by the old UTC check', '2026-12-08T22:00:00Z'],
  ])('does not count %s', (_label, pickup) => {
    expect(isTodaysPickup(row(pickup), TODAY)).toBe(false)
  })
})

describe('isTodaysPickup: trips that are not happening', () => {
  const noon = '2026-12-08T08:00:00Z'

  it.each(['pending', 'accepted', 'completed'])('counts a %s assignment', (status) => {
    expect(isTodaysPickup(row(noon, status), TODAY)).toBe(true)
  })

  it.each(['rejected', 'cancelled'])('does not count a %s assignment', (status) => {
    expect(isTodaysPickup(row(noon, status), TODAY)).toBe(false)
  })

  it.each(['cancelled', 'refunded'])('does not count a %s booking', (bookingStatus) => {
    expect(isTodaysPickup(row(noon, 'accepted', bookingStatus), TODAY)).toBe(false)
  })

  it('ignores a row with no booking or no readable pickup', () => {
    expect(isTodaysPickup(row(null), TODAY)).toBe(false)
    expect(isTodaysPickup({ status: 'accepted', booking: { pickup_datetime: '', booking_status: 'confirmed' } }, TODAY)).toBe(false)
    expect(isTodaysPickup({ status: 'accepted', booking: { pickup_datetime: 'nope', booking_status: 'confirmed' } }, TODAY)).toBe(false)
  })
})
