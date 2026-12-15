/**
 * Whether a wallet transaction put money in or took it out.
 *
 * Decided by the sign of the amount, never by transaction_type: an admin_adjustment can go
 * either way.
 *
 * SCOPE: Business module ONLY
 */
export function transactionDirection(amount: number): 'credit' | 'debit' {
  return amount < 0 ? 'debit' : 'credit';
}
