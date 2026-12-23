/**
 * Transaction Invoice PDF Download API
 * GET: Generate and download transaction invoice as PDF
 */

import { NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { requireBusinessOwner, apiError } from '@/lib/business/api-utils';
import { TransactionInvoicePDF } from '@/lib/pdf/generators/transaction-invoice';
import { generatePDFBuffer, getPDFDownloadHeaders } from '@/lib/pdf/utils/pdf-generator';
import { businessPdfColor } from '@/lib/business/pdf-brand-color';
import { customDomainPdfBrand } from '@/lib/business/custom-domain-pdf-brand';
import { transactionDirection } from '@/lib/business/wallet/transaction-direction';
import { formatBookingDateTime } from '@/lib/business/utils/timezone';
import { jsx } from 'react/jsx-runtime';

/**
 * GET: Generate and download transaction invoice PDF
 */
export const GET = requireBusinessOwner(async (
  request: NextRequest,
  user,
  context: { params: Promise<{ id: string }> }
) => {
  try {
    const { id } = await context.params;
    const supabase = await createClient();

    // Get business account. The address column is `address`, not
    // `business_address` - selecting the latter made this route always 404.
    const { data: businessAccount, error: businessError } = await supabase
      .from('business_accounts')
      .select('id, business_name, business_email, business_phone, address, theme_config')
      .eq('id', user.businessAccountId)
      .single();

    if (businessError || !businessAccount) {
      return apiError('Business account not found', 404);
    }

    // Get transaction details
    const { data: transaction, error: transactionError } = await supabase
      .from('wallet_transactions')
      .select('*')
      .eq('id', id)
      .eq('business_account_id', businessAccount.id)
      .single();

    if (transactionError || !transaction) {
      return apiError('Transaction not found', 404);
    }

    // Get balance before this transaction
    const { data: previousTransactions, error: previousError } = await supabase
      .from('wallet_transactions')
      .select('balance_after')
      .eq('business_account_id', businessAccount.id)
      .lt('created_at', transaction.created_at)
      .order('created_at', { ascending: false })
      .limit(1);

    if (previousError) {
      console.error('Error fetching previous balance:', previousError);
      return apiError('Failed to fetch previous balance', 500);
    }

    const previousBalance = previousTransactions[0]?.balance_after || 0;

    // Prepare PDF data
    const pdfData = {
      // Business Information
      businessName: businessAccount.business_name,
      businessEmail: businessAccount.business_email,
      businessPhone: businessAccount.business_phone,
      businessAddress: businessAccount.address,

      // Transaction Details
      transactionId: transaction.id,
      transactionType: transactionDirection(transaction.amount),
      amount: Math.abs(transaction.amount),
      currency: transaction.currency,
      description: transaction.description || 'Wallet transaction',
      previousBalance,
      newBalance: transaction.balance_after,
      transactionDate: formatBookingDateTime(transaction.created_at, 'PPp'),
      // No payment_method column exists; a Stripe-funded transaction carries its PaymentIntent id.
      paymentMethod: transaction.stripe_payment_intent_id ? 'Card' : 'N/A',
      referenceId: transaction.reference_id,

      // Metadata
      generatedDate: formatBookingDateTime(new Date(), 'PPp'),
      accentColor: businessPdfColor(businessAccount.theme_config),
      ...(await customDomainPdfBrand(request, user.businessAccountId)),
    };

    // Generate PDF
    const pdfBuffer = await generatePDFBuffer(jsx(TransactionInvoicePDF, pdfData));

    // Return PDF with download headers
    const fileName = `invoice-${transaction.id.substring(0, 8)}`;
    const headers = getPDFDownloadHeaders(fileName);

    return new Response(pdfBuffer as unknown as BodyInit, {
      headers,
    });
  } catch (error) {
    console.error('Error generating transaction invoice:', error);
    return apiError('Failed to generate transaction invoice', 500);
  }
});
