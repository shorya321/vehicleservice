/**
 * The months a wallet statement can be downloaded for, newest first: from the first
 * transaction up to the current month, both in the operating timezone.
 *
 * SCOPE: Business module ONLY
 */

import { bookingDayKey } from '@/lib/business/utils/timezone';

export interface StatementMonth {
  /** Path segment of the statement route, e.g. `2026/12`. */
  value: string;
  label: string;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** Months counted from year 0, so stepping back over a year end is plain arithmetic. */
function monthIndex(day: string): number {
  const [year, month] = day.split('-').map(Number);
  return year * 12 + month - 1;
}

/**
 * @param firstTransactionAt when the first transaction happened, or null when there is none
 * @param today `yyyy-MM-dd` from bookingToday()
 */
export function statementMonths(
  firstTransactionAt: string | null | undefined,
  today: string
): StatementMonth[] {
  if (!firstTransactionAt) return [];

  const current = monthIndex(today);
  const count = current - monthIndex(bookingDayKey(firstTransactionAt)) + 1;

  return Array.from({ length: Math.max(count, 0) }, (_, i) => {
    const index = current - i;
    const year = Math.floor(index / 12);
    const month = index % 12;
    return {
      value: `${year}/${month + 1}`,
      label: `${MONTH_NAMES[month]} ${year}${i === 0 ? ' (so far)' : ''}`,
    };
  });
}
