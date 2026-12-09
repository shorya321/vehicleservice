/**
 * Wallet Email Service
 * Handles sending all wallet-related notification emails
 *
 * These go to a business's own staff about their own money, so they send on the
 * tenant's SMTP credentials and under the tenant's brand where one is configured.
 */

import { sendEmail } from '../utils/send-email';
import { type EmailResult } from '../types';
// Dubai, not the server's zone: these render on Vercel, which runs in UTC, so a
// bare format() would tell a business its money moved four hours before it did.
import { formatBookingDateTime } from '@/lib/utils/timezone';
import { formatCurrency } from '@/lib/utils/currency-converter';

// Import email templates
import LowBalanceAlertEmail from '../templates/wallet/low-balance-alert';
import TransactionCompletedEmail from '../templates/wallet/transaction-completed';
import MonthlyStatementEmail from '../templates/wallet/monthly-statement';

/**
 * The tenant these wallet notifications belong to.
 *
 * Optional during the rollout so existing callers keep compiling; step 4 makes it
 * required at the call sites that have it, which is all of them - every caller already
 * carries business_account_id in scope.
 */
interface TenantScoped {
  businessAccountId?: string | null;
}

// Type definitions for email data
export interface LowBalanceAlertData extends TenantScoped {
  businessName: string;
  businessEmail: string;
  currentBalance: number;
  threshold: number;
  currency: string;
  walletUrl: string;
}

export interface TransactionCompletedData extends TenantScoped {
  businessName: string;
  businessEmail: string;
  transactionType: 'credit' | 'debit';
  amount: number;
  currency: string;
  description: string;
  previousBalance: number;
  newBalance: number;
  transactionDate: Date;
  transactionId: string;
  walletUrl: string;
}

export interface MonthlyStatementData extends TenantScoped {
  businessName: string;
  businessEmail: string;
  statementMonth: string;
  statementYear: number;
  openingBalance: number;
  closingBalance: number;
  totalCredits: number;
  totalDebits: number;
  transactionCount: number;
  currency: string;
  pdfUrl?: string;
  walletUrl: string;
}

/**
 * Send low balance alert email
 */
export async function sendLowBalanceAlert(data: LowBalanceAlertData): Promise<EmailResult> {
  const { businessAccountId, ...templateProps } = data;

  return sendEmail({
    businessAccountId: businessAccountId ?? null,
    to: data.businessEmail,
    subject: `Low Balance Alert - ${formatCurrency(data.currentBalance, data.currency)} remaining`,
    template: LowBalanceAlertEmail,
    templateProps,
  });
}

/**
 * Send transaction completed email
 */
export async function sendTransactionCompletedEmail(
  data: TransactionCompletedData
): Promise<EmailResult> {
  const { businessAccountId, ...rest } = data;

  const isCredit = data.transactionType === 'credit';

  return sendEmail({
    businessAccountId: businessAccountId ?? null,
    to: data.businessEmail,
    subject: `Transaction ${isCredit ? 'Credit' : 'Debit'} - ${formatCurrency(Math.abs(data.amount), data.currency)}`,
    template: TransactionCompletedEmail,
    templateProps: {
      ...rest,
      transactionDate: formatBookingDateTime(data.transactionDate, 'PPp'),
    },
  });
}

/**
 * Send monthly statement email
 */
export async function sendMonthlyStatementEmail(data: MonthlyStatementData): Promise<EmailResult> {
  const { businessAccountId, ...templateProps } = data;

  return sendEmail({
    businessAccountId: businessAccountId ?? null,
    to: data.businessEmail,
    subject: `Monthly Wallet Statement - ${data.statementMonth} ${data.statementYear}`,
    template: MonthlyStatementEmail,
    templateProps,
  });
}
