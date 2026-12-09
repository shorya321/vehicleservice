/**
 * Reading the wallet refusals deduct_from_wallet raises when a business booking is paid.
 *
 * The raised text is written for logs, not people: it carries balances and limits, and
 * arrives wrapped as "Failed to deduct from wallet: ...". Routes match it here and answer
 * with a fixed sentence, and anything not recognised gets BOOKING_CREATE_FAILED, never
 * the database text. One helper, so the one-way and trip routes cannot drift apart.
 * SCOPE: Business module ONLY.
 */

export type WalletRefusal =
  | 'insufficient_balance'
  | 'spending_limit_exceeded'
  | 'transaction_limit_exceeded'
  | 'wallet_frozen'
  | 'account_not_active';

export interface RefusalResponse {
  error: string;
  status: number;
}

export const BOOKING_CREATE_FAILED =
  'We could not create this booking. Please try again, and contact support if it keeps happening.';

/** For the wallet.payment_rejected activity row: no amounts, written for the owner. */
export const WALLET_REFUSAL_PUBLIC: Record<WalletRefusal, string> = {
  insufficient_balance: 'The wallet balance was not enough to cover this booking',
  spending_limit_exceeded: 'A spending limit set on this wallet was reached',
  transaction_limit_exceeded: 'The booking was above the per-booking limit set on this wallet',
  wallet_frozen: 'The wallet is frozen',
  account_not_active: 'The business account is not active',
};

export function walletRefusal(message: string): WalletRefusal | null {
  if (message.includes('Insufficient wallet balance')) return 'insufficient_balance';
  if (message.includes('spending limit exceeded')) return 'spending_limit_exceeded';
  if (message.includes('exceeds maximum allowed')) return 'transaction_limit_exceeded';
  if (message.includes('Wallet is frozen')) return 'wallet_frozen';
  if (message.includes('not active')) return 'account_not_active';
  return null;
}

export function walletRefusalResponse(reason: WalletRefusal, message: string): RefusalResponse {
  switch (reason) {
    case 'insufficient_balance':
      return { error: 'Insufficient wallet balance. Please add credits.', status: 402 };
    case 'spending_limit_exceeded':
      return {
        error: `${message.includes('Daily') ? 'Daily' : 'Monthly'} spending limit exceeded. Contact administrator.`,
        status: 402,
      };
    case 'transaction_limit_exceeded':
      return {
        error: 'This booking is above the per-booking limit set on your wallet. Contact your administrator.',
        status: 402,
      };
    case 'wallet_frozen':
      return { error: 'Your wallet is frozen. Contact support.', status: 403 };
    case 'account_not_active':
      return { error: 'Business account is not active. Contact support.', status: 403 };
  }
}
