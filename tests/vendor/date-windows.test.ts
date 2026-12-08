/**
 * Vendor date windows (vendor audit 2026-12-04, #12). Jest pins TZ=UTC, the same clock as
 * the production server, which is what made both bugs invisible on a developer machine.
 */

import {
  bookingMonthWindowUtc,
  filterDayToCalendarDate,
  parseFilterDay,
  pickupInFilterDays,
} from '@/lib/vendor/date-windows'

describe('parseFilterDay', () => {
  it('keeps a plain day', () => {
    expect(parseFilterDay('2026-11-08')).toBe('2026-11-08')
  })

  it("reads an old link's instant as the Dubai day it began", () => {
    // What the filter used to send for 8 Nov from a Dubai browser: Dubai midnight.
    expect(parseFilterDay('2026-11-07T20:00:00.000Z')).toBe('2026-11-08')
  })

  it.each([undefined, '', 'abc', '2026-13-40', '2026-02-30'])('ignores %p', (value) => {
    expect(parseFilterDay(value)).toBeNull()
  })
})

describe('pickupInFilterDays', () => {
  const oneDay = { startDay: '2026-11-08', endDay: '2026-11-08' }

  it('keeps a trip in the afternoon of the chosen day (the bug: it was dropped)', () => {
    expect(pickupInFilterDays('2026-11-08T12:25:00Z', oneDay)).toBe(true)
  })

  it('keeps the first and the last moment of the Dubai day', () => {
    expect(pickupInFilterDays('2026-11-07T20:00:00Z', oneDay)).toBe(true) // 00:00 Dubai
    expect(pickupInFilterDays('2026-11-08T19:59:59.999Z', oneDay)).toBe(true) // 23:59:59.999 Dubai
  })

  it('drops the Dubai day before and after', () => {
    expect(pickupInFilterDays('2026-11-07T19:59:59.999Z', oneDay)).toBe(false) // 23:59 on 7 Nov
    expect(pickupInFilterDays('2026-11-08T20:00:00Z', oneDay)).toBe(false) // 00:00 on 9 Nov
  })

  it('treats a missing side as open', () => {
    expect(pickupInFilterDays('2030-01-01T00:00:00Z', { startDay: '2026-11-08', endDay: null })).toBe(true)
    expect(pickupInFilterDays('2020-01-01T00:00:00Z', { startDay: null, endDay: '2026-11-08' })).toBe(true)
    expect(pickupInFilterDays('2026-11-09T00:00:00Z', { startDay: null, endDay: '2026-11-08' })).toBe(false)
    expect(pickupInFilterDays('2026-11-07T00:00:00Z', { startDay: null, endDay: null })).toBe(true)
  })

  it('crosses a month end', () => {
    const range = { startDay: '2026-11-30', endDay: '2026-12-01' }
    expect(pickupInFilterDays('2026-12-01T19:00:00Z', range)).toBe(true) // 23:00 Dubai, 1 Dec
    expect(pickupInFilterDays('2026-12-01T20:00:00Z', range)).toBe(false) // 00:00 Dubai, 2 Dec
  })

  it('rejects an unreadable pickup', () => {
    expect(pickupInFilterDays('not a date', oneDay)).toBe(false)
  })
})

describe('filterDayToCalendarDate', () => {
  it('gives the picker the same calendar day back', () => {
    const date = filterDayToCalendarDate('2026-11-08')
    expect([date?.getFullYear(), date?.getMonth(), date?.getDate()]).toEqual([2026, 10, 8])
  })

  it('returns undefined for nothing usable', () => {
    expect(filterDayToCalendarDate(null)).toBeUndefined()
  })
})

describe('bookingMonthWindowUtc', () => {
  it('covers the whole Dubai month, the last day included (the bug: it stopped at its start)', () => {
    const { start, end } = bookingMonthWindowUtc('2026-12-08')
    expect(start.toISOString()).toBe('2026-11-30T20:00:00.000Z') // 1 Dec 00:00 Dubai
    expect(end.toISOString()).toBe('2026-12-31T19:59:59.999Z') // 31 Dec 23:59:59.999 Dubai
  })

  it('rolls into the next year', () => {
    const { end } = bookingMonthWindowUtc('2026-12-31')
    expect(end.toISOString()).toBe('2026-12-31T19:59:59.999Z')
  })

  it('handles February', () => {
    const { start, end } = bookingMonthWindowUtc('2027-02-10')
    expect(start.toISOString()).toBe('2027-01-31T20:00:00.000Z')
    expect(end.toISOString()).toBe('2027-02-28T19:59:59.999Z')
  })
})
