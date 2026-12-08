/**
 * Date windows for the vendor portal, in the operating timezone (vendor audit 2026-12-04, #12).
 *
 * The server clock is UTC on purpose (see CLAUDE.md, Timezone Policy). Day and month edges
 * built from it, or from the viewer's browser, start and end at the wrong hour for Dubai, so
 * every edge here goes through lib/utils/timezone.ts.
 *
 * Plain module, safe for both server and client code.
 */

import { bookingDayKey, bookingWallClockToUtc, startOfBookingMonthUtc } from '@/lib/utils/timezone'

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/** True when `yyyy-MM-dd` names a real calendar day (rejects 2026-02-30). */
function isRealDay(day: string): boolean {
  const match = DAY_PATTERN.exec(day)
  if (!match) return false
  const [, year, month, date] = match.map(Number)
  const probe = new Date(Date.UTC(year, month - 1, date))
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === date
}

/** `yyyy-MM-dd` shifted by whole days, counted on the calendar, not the clock. */
function shiftDay(day: string, amount: number): string {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, date + amount)).toISOString().slice(0, 10)
}

/**
 * A bookings filter date from the URL, as a Dubai calendar day.
 *
 * The filter now sends a plain `yyyy-MM-dd`. Links made before that carry the instant of the
 * viewer's local midnight; that instant is read as the Dubai day it falls on, which is the day
 * the vendor picked whenever they were in the operating timezone. Anything else is ignored.
 */
export function parseFilterDay(value: string | null | undefined): string | null {
  if (!value) return null
  if (DAY_PATTERN.test(value)) return isRealDay(value) ? value : null

  const instant = new Date(value)
  if (Number.isNaN(instant.getTime())) return null
  return bookingDayKey(instant)
}

export interface FilterDays {
  startDay: string | null
  endDay: string | null
}

/**
 * Whether a pickup falls between two Dubai calendar days, both included.
 *
 * Half-open underneath: from the start day's 00:00 up to, but not including, 00:00 after the
 * end day, so nothing is lost in the day's final second.
 */
export function pickupInFilterDays(pickupIso: string, { startDay, endDay }: FilterDays): boolean {
  const pickup = new Date(pickupIso).getTime()
  if (Number.isNaN(pickup)) return false

  if (startDay && pickup < bookingWallClockToUtc(startDay, '00:00').getTime()) return false
  if (endDay && pickup >= bookingWallClockToUtc(shiftDay(endDay, 1), '00:00').getTime()) return false
  return true
}

/**
 * A filter day as the Date a date picker shows: local midnight of that calendar day.
 * For the picker only; never send it to the server.
 */
export function filterDayToCalendarDate(day: string | null): Date | undefined {
  return calendarDateFromDay(day)
}

/**
 * A date-only column (`yyyy-MM-dd`, such as a driver's license expiry) as local midnight of
 * that calendar day: what a date picker expects and what date-fns `format` shows unchanged.
 *
 * Never `new Date('2027-05-10')`: that is UTC midnight, which a browser west of Greenwich
 * shows as the 9th, and a form that saves it back writes the 9th (vendor audit #12).
 */
export function calendarDateFromDay(value: string | null | undefined): Date | undefined {
  const day = value?.slice(0, 10)
  if (!day || !isRealDay(day)) return undefined
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, month - 1, date)
}

export type ExpiryStatus = 'expired' | 'expiring-soon' | 'valid'

/** Days ahead that count as "expiring soon"; the admin attention queue uses the same 30. */
export const LICENSE_EXPIRY_WINDOW_DAYS = 30

/**
 * A license is valid through its expiry day and expired from the next Dubai day. Compares
 * calendar days, so `today` must be the operating-timezone day (`bookingToday()`).
 */
export function licenseExpiryStatus(
  expiry: string | null | undefined,
  today: string,
  windowDays: number = LICENSE_EXPIRY_WINDOW_DAYS
): ExpiryStatus {
  const day = expiry?.slice(0, 10)
  if (!day || !isRealDay(day)) return 'valid'
  if (day < today) return 'expired'
  return day <= shiftDay(today, windowDays) ? 'expiring-soon' : 'valid'
}

/**
 * The current Dubai month as instants: its first moment and its last millisecond, matching
 * the inclusive end the calendar's own refetch sends (moment `endOf('month')`).
 */
export function bookingMonthWindowUtc(today?: string): { start: Date; end: Date } {
  const start = startOfBookingMonthUtc(today)
  const firstOfMonth = bookingDayKey(start)
  const [year, month] = firstOfMonth.split('-').map(Number)
  const nextFirst = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10)
  const end = new Date(bookingWallClockToUtc(nextFirst, '00:00').getTime() - 1)
  return { start, end }
}
