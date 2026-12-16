/**
 * Enhanced Transactions API
 * Advanced filtering, search, and pagination for wallet transactions
 */

import { NextRequest } from 'next/server';
import { requireBusinessOwner, apiSuccess, apiError } from '@/lib/business/api-utils';
import { INVALID_DATE_MESSAGE, readDateRange, transactionsQuery } from '../_lib/transaction-query';

/**
 * GET /api/business/wallet/transactions
 * Retrieve transactions with advanced filtering and search
 */
export const GET = requireBusinessOwner(async (request: NextRequest, user) => {
  try {
    const { createClient } = await import('@/lib/supabase/server');
    const supabase = await createClient();

    const { searchParams } = new URL(request.url);

    // Pagination
    const page = parseInt(searchParams.get('page') || '1');
    const limit = Math.min(parseInt(searchParams.get('limit') || '50'), 100); // Max 100
    const offset = (page - 1) * limit;

    // Filters
    const transactionType = searchParams.get('transaction_type'); // credit_added, booking_deduction, refund, admin_adjustment
    const startDate = searchParams.get('start_date'); // yyyy-MM-dd
    const endDate = searchParams.get('end_date'); // yyyy-MM-dd
    const minAmount = searchParams.get('min_amount');
    const maxAmount = searchParams.get('max_amount');
    const currency = searchParams.get('currency');
    const searchQuery = searchParams.get('search'); // For description search
    const referenceId = searchParams.get('reference_id'); // For specific booking/reference

    const dateRange = readDateRange(searchParams);
    if (!dateRange) return apiError(INVALID_DATE_MESSAGE, 400);

    const { data: transactions, error, count } = await transactionsQuery(
      supabase,
      user.businessAccountId,
      searchParams,
      dateRange
    ).range(offset, offset + limit - 1);

    if (error) {
      console.error('Error fetching transactions:', error);
      return apiError('Failed to fetch transactions', 500);
    }

    return apiSuccess({
      transactions: transactions || [],
      pagination: {
        page,
        limit,
        total: count || 0,
        totalPages: Math.ceil((count || 0) / limit),
      },
      filters: {
        transactionType,
        startDate,
        endDate,
        minAmount: minAmount ? parseFloat(minAmount) : null,
        maxAmount: maxAmount ? parseFloat(maxAmount) : null,
        currency,
        searchQuery,
        referenceId,
      },
    });
  } catch (error) {
    console.error('Transactions GET error:', error);
    return apiError('Internal server error', 500);
  }
});
