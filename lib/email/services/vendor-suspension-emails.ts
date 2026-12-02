import { sendEmail } from '../utils/send-email';
import type { EmailResult } from '../types';
import VendorAccountSuspendedEmail from '../templates/vendor/account-suspended';
import VendorAccountReinstatedEmail from '../templates/vendor/account-reinstated';

/** Platform voice, like every other vendor mail (see vendor-emails.ts). */

export interface VendorSuspendedEmailData {
  email: string;
  name: string;
  reason: string;
  profileUrl: string;
}

export interface VendorReinstatedEmailData {
  email: string;
  name: string;
  note?: string | null;
  dashboardUrl: string;
}

export async function sendVendorSuspendedEmail(data: VendorSuspendedEmailData): Promise<EmailResult> {
  return sendEmail({
    businessAccountId: null,
    to: data.email,
    subject: 'Your vendor account is suspended - Infinia Transfers',
    template: VendorAccountSuspendedEmail,
    templateProps: { name: data.name, reason: data.reason, profileUrl: data.profileUrl },
  });
}

export async function sendVendorReinstatedEmail(data: VendorReinstatedEmailData): Promise<EmailResult> {
  return sendEmail({
    businessAccountId: null,
    to: data.email,
    subject: 'Your vendor account is active again - Infinia Transfers',
    template: VendorAccountReinstatedEmail,
    templateProps: { name: data.name, note: data.note ?? null, dashboardUrl: data.dashboardUrl },
  });
}
