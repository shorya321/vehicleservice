/**
 * Reading the refusals raised when a business booking is paid from the wallet.
 *
 * Wallets are prepaid, so the balance is the only spending rule. The raised text is
 * written for logs, not people: it carries the balance, and arrives wrapped as
 * "Failed to deduct from wallet: ...". Routes match it here and answer with a fixed
 * sentence, and anything not recognised gets BOOKING_CREATE_FAILED, never the database
 * text. One helper, so the one-way and trip routes cannot drift apart.
 * SCOPE: Business module ONLY.
 */

export type WalletRefusal = 'insufficient_balance' | 'account_not_active';

export interface RefusalResponse {
  error: string;
  status: number;
}

export const BOOKING_CREATE_FAILED =
  'We could not create this booking. Please try again, and contact support if it keeps happening.';

/** For the wallet.payment_rejected activity row: no amounts, written for the owner. */
export const WALLET_REFUSAL_PUBLIC: Record<WalletRefusal, string> = {
  insufficient_balance: 'The wallet balance was not enough to cover this booking',
  account_not_active: 'The business account is not active',
};

export function walletRefusal(message: string): WalletRefusal | null {
  if (message.includes('Insufficient wallet balance')) return 'insufficient_balance';
  if (message.includes('not active')) return 'account_not_active';
  return null;
}

export function walletRefusalResponse(reason: WalletRefusal, _message: string): RefusalResponse {
  switch (reason) {
    case 'insufficient_balance':
      return { error: 'Insufficient wallet balance. Please add credits.', status: 402 };
    case 'account_not_active':
      return { error: 'Business account is not active. Contact support.', status: 403 };
  }
}
