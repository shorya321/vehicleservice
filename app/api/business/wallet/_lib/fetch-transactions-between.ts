/**
 * Every wallet transaction in [start, end), oldest first.
 *
 * Read in pages because the database API returns at most 1000 rows at a time, and a
 * statement that silently left some out would show wrong totals.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/supabase/types';

type WalletTransaction = Database['public']['Tables']['wallet_transactions']['Row'];

const PAGE_SIZE = 1000;

export async function fetchTransactionsBetween(
  supabase: SupabaseClient<Database>,
  businessAccountId: string,
  start: Date,
  endExclusive: Date
): Promise<WalletTransaction[]> {
  const pages: WalletTransaction[][] = [];

  for (;;) {
    const from = pages.length * PAGE_SIZE;
    const { data, error } = await supabase
      .from('wallet_transactions')
      .select('*')
      .eq('business_account_id', businessAccountId)
      .gte('created_at', start.toISOString())
      .lt('created_at', endExclusive.toISOString())
      .order('created_at', { ascending: true })
      // Keeps rows with the same timestamp in one order, so no page repeats or skips one.
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) throw error;

    pages.push(data);
    if (data.length < PAGE_SIZE) return pages.flat();
  }
}
