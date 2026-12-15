/**
 * Business Wallet Page
 * View wallet balance and transaction history
 *
 * Design System: Premium Indigo - Stripe/Linear inspired
 */

import { bookingToday, startOfBookingMonthUtc } from '@/lib/business/utils/timezone';
import { statementMonths } from '@/lib/business/wallet/statement-months';
import { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getExchangeRates } from '@/lib/currency/server';
import { WalletPageContent } from './components/wallet-page-content';
import type { CurrencyCode } from '@/lib/utils/currency-converter';

export const metadata: Metadata = {
  title: 'Wallet | Business Portal',
  description: 'Manage your business wallet and view transaction history',
};

export default async function BusinessWalletPage() {
  const supabase = await createClient();

  // Get authenticated user
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/business/login');
  }

  // Get business account with payment settings
  const { data: businessUser } = await supabase
    .from('business_users')
    .select(
      `
      id,
      business_account_id,
      role,
      business_accounts (
        id,
        business_name,
        wallet_balance,
        preferred_currency,
        payment_element_enabled
      )
    `
    )
    .eq('auth_user_id', user.id)
    .single();

  if (!businessUser) {
    redirect('/business/login');
  }

  // The wallet is the business's finances - owner only.
  if (businessUser.role !== 'owner') {
    redirect('/business/dashboard');
  }

  const businessAccount = businessUser.business_accounts;
  const businessAccountId = businessUser.business_account_id;
  // Stored balance is always AED. displayCurrency only changes how it is rendered.
  const walletBalance = Number(businessAccount.wallet_balance) || 0;
  const displayCurrency = (businessAccount.preferred_currency as CurrencyCode) || 'AED';
  const exchangeRates = await getExchangeRates();
  const paymentElementEnabled = businessAccount.payment_element_enabled ?? true;

  // Get transaction history (8 most recent + total count)
  const { data: transactions, count: totalTransactions } = await supabase
    .from('wallet_transactions')
    .select('*', { count: 'exact' })
    .eq('business_account_id', businessAccountId)
    .order('created_at', { ascending: false })
    .limit(8);

  // Fetch quick stats data
  // 1. Payment methods count
  const { count: paymentMethodsCount } = await supabase
    .from('payment_methods')
    .select('*', { count: 'exact', head: true })
    .eq('business_account_id', businessAccountId)
    .eq('is_active', true);

  // 2. Monthly transaction count (current Dubai month, not the server's)
  const startOfMonth = startOfBookingMonthUtc();

  const { count: monthlyTransactionCount } = await supabase
    .from('wallet_transactions')
    .select('*', { count: 'exact', head: true })
    .eq('business_account_id', businessAccountId)
    .gte('created_at', startOfMonth.toISOString());

  // 3. First transaction, so statements are offered only for months that can have one
  const { data: firstTransaction } = await supabase
    .from('wallet_transactions')
    .select('created_at')
    .eq('business_account_id', businessAccountId)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  const quickStats = {
    paymentMethodsCount: paymentMethodsCount || 0,
    monthlyTransactionCount: monthlyTransactionCount || 0,
  };

  return (
    <WalletPageContent
      walletBalance={walletBalance}
      businessAccountId={businessAccountId}
      displayCurrency={displayCurrency}
      exchangeRates={exchangeRates}
      paymentElementEnabled={paymentElementEnabled}
      transactions={transactions || []}
      totalTransactions={totalTransactions}
      quickStats={quickStats}
      statementMonths={statementMonths(firstTransaction?.created_at, bookingToday())}
      canTopUp={businessUser.role === 'owner'}
    />
  );
}
