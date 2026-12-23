/**
 * The branded password reset email, for requests made on a business's own custom domain.
 */

import { createAdminClient } from '@/lib/supabase/admin';
import { findCustomDomainBrand } from '@/lib/business/custom-domain-brand';
import { sendBusinessPasswordResetEmail } from '@/lib/business/email/services/business-emails';
import type { EmailResult } from '@/lib/business/email/brand';

interface CustomDomainResetEmail {
  host: string;
  businessAccountId: string;
  authUserId: string;
  email: string;
  resetUrl: string;
}

/** Only used in the greeting, so any failure just means a greeting without a name. */
async function readFullName(authUserId: string): Promise<string | null> {
  try {
    const { data, error } = await createAdminClient()
      .from('business_users')
      .select('full_name')
      .eq('auth_user_id', authUserId)
      .maybeSingle();
    if (error) console.error('[custom-domain-reset-email] Name lookup failed:', error.message);
    return data?.full_name?.trim() || null;
  } catch (error) {
    console.error('[custom-domain-reset-email] Name lookup failed:', error);
    return null;
  }
}

/**
 * Null means "not sent, use the platform's email": the host is not this business's custom
 * domain, or the branded send failed. Never throws, because a branding problem must not
 * lock someone out of their account.
 */
export async function sendCustomDomainResetEmail(request: CustomDomainResetEmail): Promise<EmailResult | null> {
  try {
    const brand = await findCustomDomainBrand(request.host);
    if (brand?.businessId !== request.businessAccountId) return null;

    const result = await sendBusinessPasswordResetEmail({
      businessAccountId: request.businessAccountId,
      email: request.email,
      name: await readFullName(request.authUserId),
      brandName: brand.name,
      resetUrl: request.resetUrl,
    });
    if (result.success) return result;

    console.error('[custom-domain-reset-email] Branded email failed, using the platform email:', result.error);
    return null;
  } catch (error) {
    console.error('[custom-domain-reset-email] Branded email failed, using the platform email:', error);
    return null;
  }
}
