/**
 * Transaction Export API
 * Export transactions to CSV with filtering
 */

import { NextRequest, after } from 'next/server';
import { requireBusinessOwner, apiError } from '@/lib/business/api-utils';
import { activityLogger } from '@/lib/business/activity/log';
import { formatBookingDateTime } from '@/lib/business/utils/timezone';
import type { Database } from '@/lib/supabase/types';
import { INVALID_DATE_MESSAGE, readDateRange, transactionsQuery } from '../../_lib/transaction-query';

type WalletTransaction = Database['public']['Tables']['wallet_transactions']['Row'];

const MAX_ROWS = 10000;
const PAGE_SIZE = 1000;

/** What narrows an export, for the activity log. */
const FILTERS = [
  'start_date',
  'end_date',
  'transaction_type',
  'transaction_types',
  'min_amount',
  'max_amount',
  'currency',
  'search',
];

/**
 * GET /api/business/wallet/transactions/export
 * Export transactions to CSV
 */
export const GET = requireBusinessOwner(async (request: NextRequest, user) => {
  try {
    const { createClient } = await import('@/lib/supabase/server');
    const supabase = await createClient();

    const { searchParams } = new URL(request.url);

    // Filters
    const startDate = searchParams.get('start_date');
    const endDate = searchParams.get('end_date');
    const limit = Math.min(parseInt(searchParams.get('limit') || '') || MAX_ROWS, MAX_ROWS);

    const dateRange = readDateRange(searchParams);
    if (!dateRange) return apiError(INVALID_DATE_MESSAGE, 400);

    // In pages, because the database API returns at most 1000 rows at a time and would leave the
    // rest out without an error.
    const pages: WalletTransaction[][] = [];
    for (let start = 0; start < limit; start += PAGE_SIZE) {
      const end = Math.min(start + PAGE_SIZE, limit);
      const { data, error, count } = await transactionsQuery(
        supabase,
        user.businessAccountId,
        searchParams,
        dateRange
      ).range(start, end - 1);

      if (error) {
        console.error('Error exporting transactions:', error);
        return apiError('Failed to export transactions', 500);
      }

      pages.push(data);
      // Also at the total, because a page that starts past the end is an error.
      if (data.length < end - start || end >= (count ?? Infinity)) break;
    }
    const transactions = pages.flat();

    // Generate CSV content
    const csvRows: string[] = [];

    // Headers
    csvRows.push([
      'Transaction ID',
      'Date & Time',
      'Type',
      'Description',
      'Amount',
      'Currency',
      'Balance After',
      'Reference ID',
      'Stripe Payment Intent ID',
      'Created By',
      'Original Amount',
      'Original Currency',
      'Exchange Rate',
      // Last, so the columns of sheets built on earlier files stay where they are.
      'Local Time',
    ].join(','));

    // Data rows
    for (const tx of transactions) {
      const row = [
        tx.id,
        tx.created_at ? new Date(tx.created_at).toISOString() : '',
        tx.transaction_type || '',
        `"${(tx.description || '').replace(/"/g, '""')}"`, // Escape quotes
        tx.amount || '',
        tx.currency || '',
        tx.balance_after || '',
        tx.reference_id || '',
        tx.stripe_payment_intent_id || '',
        tx.created_by || '',
        tx.original_amount || '',
        tx.original_currency || '',
        tx.exchange_rate || '',
        formatBookingDateTime(tx.created_at, 'yyyy-MM-dd HH:mm:ss'),
      ];
      csvRows.push(row.join(','));
    }

    const csvContent = csvRows.join('\n');

    // Generate filename
    // A download filename, not a displayed date, so the UTC day is fine here.
    // eslint-disable-next-line no-restricted-syntax
    const timestamp = new Date().toISOString().split('T')[0];
    let filename = `transactions_${timestamp}`;

    if (startDate) {
      filename += `_from_${startDate.split('T')[0]}`;
    }
    if (endDate) {
      filename += `_to_${endDate.split('T')[0]}`;
    }

    filename += '.csv';

    // after() rather than a bare floating promise: in a serverless function the
    // invocation can be frozen the instant the response returns, silently
    // dropping the write. A CSV of up to 10,000 financial rows leaving the
    // system is worth recording.
    after(
      activityLogger(user, request)('document.transactions_exported', {
        metadata: {
          count: transactions.length,
          period_start: startDate,
          period_end: endDate,
          filters_applied: FILTERS.some((name) => searchParams.get(name)),
        },
      })
    );

    // Return CSV as response
    return new Response(csvContent, {
      headers: {
        'Content-Type': 'text/csv',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (error) {
    console.error('Transaction export error:', error);
    return apiError('Internal server error', 500);
  }
});
