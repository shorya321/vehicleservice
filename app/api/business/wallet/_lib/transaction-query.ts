/**
 * The filters of the wallet Transactions page, read once for the list, the statistics card and
 * the CSV, so the three cannot disagree.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/supabase/types';
import { bookingDaysAgoUtc, bookingWallClockToUtc } from '@/lib/business/utils/timezone';
import { descriptionSearchPatterns } from '@/lib/business/wallet/description-search';

export const INVALID_DATE_MESSAGE = 'Dates must be real dates, written as YYYY-MM-DD';

const isRealDay = (day: string): boolean => {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
  // Where 30 February is read as 2 March, it does not come back the same.
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(day);
};

/**
 * The first and last instant of the chosen days in the operating timezone, or null when a date is
 * not real. Both ends are included: the statistics function in the database compares with `<=`,
 * and a microsecond is the smallest step it stores, so nothing falls between two days.
 */
export function readDateRange(params: URLSearchParams): { from?: string; to?: string } | null {
  const startDay = params.get('start_date');
  const endDay = params.get('end_date');
  if ((startDay && !isRealDay(startDay)) || (endDay && !isRealDay(endDay))) return null;

  const lastMillisecond = endDay ? new Date(bookingDaysAgoUtc(-1, endDay).getTime() - 1) : null;
  return {
    from: startDay ? bookingWallClockToUtc(startDay, '00:00').toISOString() : undefined,
    to: lastMillisecond?.toISOString().replace('Z', '999Z'),
  };
}

/** The account's transactions matching the filters, newest first. The caller picks the rows with `range`. */
export function transactionsQuery(
  supabase: SupabaseClient<Database>,
  businessAccountId: string,
  params: URLSearchParams,
  { from, to }: { from?: string; to?: string }
) {
  // transaction_types is what the export was sent before it shared these filters.
  const transactionType = params.get('transaction_type') || params.get('transaction_types');
  const minAmount = params.get('min_amount');
  const maxAmount = params.get('max_amount');
  const currency = params.get('currency');
  const referenceId = params.get('reference_id');

  let query = supabase
    .from('wallet_transactions')
    .select('*', { count: 'exact' })
    .eq('business_account_id', businessAccountId)
    .order('created_at', { ascending: false })
    // Keeps rows with the same timestamp in one order, so no page repeats or skips one.
    .order('id', { ascending: false });

  if (transactionType) query = query.eq('transaction_type', transactionType);
  if (from) query = query.gte('created_at', from);
  if (to) query = query.lte('created_at', to);
  if (minAmount) query = query.gte('amount', parseFloat(minAmount));
  if (maxAmount) query = query.lte('amount', parseFloat(maxAmount));
  if (currency) query = query.eq('currency', currency);
  if (referenceId) query = query.eq('reference_id', referenceId);

  // Every word has to appear in the description.
  for (const pattern of descriptionSearchPatterns(params.get('search'))) {
    query = query.filter('description', 'imatch', pattern);
  }

  return query;
}
