/**
 * Transaction Statistics API
 * Comprehensive statistics for wallet transactions
 */

import { NextRequest } from 'next/server';
import { requireBusinessOwner, apiSuccess, apiError } from '@/lib/business/api-utils';
import { INVALID_DATE_MESSAGE, readDateRange } from '../../_lib/transaction-query';

/**
 * GET /api/business/wallet/transactions/stats
 * Get comprehensive transaction statistics with optional filtering
 */
export const GET = requireBusinessOwner(async (request: NextRequest, user) => {
  try {
    const { createClient } = await import('@/lib/supabase/server');
    const supabase = await createClient();

    const { searchParams } = new URL(request.url);

    // Filters
    const startDate = searchParams.get('start_date');
    const endDate = searchParams.get('end_date');
    const transactionTypes = searchParams.get('transaction_types'); // Comma-separated
    const minAmount = searchParams.get('min_amount');
    const maxAmount = searchParams.get('max_amount');
    const currency = searchParams.get('currency');

    const dateRange = readDateRange(searchParams);
    if (!dateRange) return apiError(INVALID_DATE_MESSAGE, 400);

    // Call get_transaction_statistics function
    const { data: statistics, error } = await supabase.rpc('get_transaction_statistics', {
      p_business_account_id: user.businessAccountId,
      p_start_date: dateRange.from,
      p_end_date: dateRange.to,
      p_transaction_types: transactionTypes ? transactionTypes.split(',') : undefined,
      p_min_amount: minAmount ? parseFloat(minAmount) : undefined,
      p_max_amount: maxAmount ? parseFloat(maxAmount) : undefined,
      p_currency: currency || undefined,
    });

    if (error) {
      console.error('Error fetching transaction statistics:', error);
      return apiError('Failed to fetch statistics', 500);
    }

    return apiSuccess({
      statistics: statistics || {},
      filters: {
        startDate,
        endDate,
        transactionTypes: transactionTypes ? transactionTypes.split(',') : null,
        minAmount: minAmount ? parseFloat(minAmount) : null,
        maxAmount: maxAmount ? parseFloat(maxAmount) : null,
        currency,
      },
    });
  } catch (error) {
    console.error('Transaction statistics error:', error);
    return apiError('Internal server error', 500);
  }
});
