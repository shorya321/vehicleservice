import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { z } from 'zod';
import crypto from 'crypto';
import { sendPasswordResetEmail } from '@/lib/email/services/auth-emails';
import { sendCustomDomainResetEmail } from '@/lib/business/auth/custom-domain-reset-email';
import { logBusinessActivity } from '@/lib/business/activity/log';
import { maskEmail } from '@/lib/business/activity/mask';

/**
 * Business Forgot Password API
 *
 * Handles password reset requests with domain ownership validation.
 * CRITICAL SECURITY: Prevents cross-business password reset attacks.
 *
 * Flow:
 * 1. Validate domain ownership (email must belong to business owning domain)
 * 2. Generate secure token
 * 3. Store token with domain context
 * 4. Send email with reset link (domain-specific)
 */

const forgotPasswordSchema = z.object({
  email: z.string().email('Invalid email address'),
});

// Every address gets this same answer, registered or not, active or not, right domain or
// not. A different answer would tell a stranger which emails have an account. The reason
// for a refusal goes to the server log by business id; the email is never logged.
function genericAnswer(): NextResponse {
  return NextResponse.json(
    { message: 'If this email is registered, you will receive a password reset link.' },
    { status: 200 }
  );
}

export async function POST(request: NextRequest) {
  try {
    // Parse request body. A body that is not JSON is the caller's mistake: 400, not 500.
    const body: unknown = await request.json().catch(() => null);
    const validation = forgotPasswordSchema.safeParse(body ?? {});

    if (!validation.success) {
      return NextResponse.json(
        { error: validation.error.errors[0].message },
        { status: 400 }
      );
    }

    const { email } = validation.data;

    // Get hostname from request headers
    const hostname = request.headers.get('host') || '';
    const platformDomain = new URL(process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3001').hostname;

    // Initialize Supabase client
    const supabase = createAdminClient();

    // STEP 1: Query which business this email belongs to using database function
    const { data: emailUserResult, error: emailError } = await supabase
      .rpc('get_business_user_by_email', { p_email: email });

    if (emailError) {
      console.error('[FORGOT-PW] Business user lookup failed:', emailError.message);
    }

    if (emailError || !emailUserResult || emailUserResult.length === 0) {
      return genericAnswer();
    }

    // Extract user data from RPC result
    const emailUser = {
      business_account_id: emailUserResult[0].business_account_id,
      business_accounts: {
        subdomain: emailUserResult[0].subdomain,
        custom_domain: emailUserResult[0].custom_domain,
        status: emailUserResult[0].status,
      }
    };

    // Verify business account is active
    if (emailUser.business_accounts?.status !== 'active') {
      console.warn('[FORGOT-PW] Refused, business account not active:', {
        businessAccountId: emailUser.business_account_id,
        status: emailUser.business_accounts?.status,
      });
      return genericAnswer();
    }

    const userBusinessId = emailUser.business_account_id;
    const userSubdomain = emailUser.business_accounts?.subdomain;

    // STEP 2: Validate domain ownership (CRITICAL SECURITY CHECK)
    const hostnameWithoutPort = hostname.split(':')[0];
    let domainAllowed = false;

    if (hostname === platformDomain || hostname.startsWith(`${platformDomain}:`)) {
      // Main platform domain: ALWAYS allowed (admin access)
      domainAllowed = true;
    } else {
      // Custom domain: Verify ownership via database
      const { data: domainOwner, error: domainError } = await supabase.rpc(
        'get_business_by_custom_domain',
        { p_domain: hostname }
      );

      if (!domainError && domainOwner && domainOwner.length > 0) {
        // CRITICAL: Verify domain business matches email business
        if (domainOwner[0].id === userBusinessId) {
          domainAllowed = true;
        }
      }
      // Subdomain: Verify subdomain matches
      else if (hostnameWithoutPort.endsWith(`.${platformDomain}`)) {
        const subdomain = hostnameWithoutPort.split('.')[0];

        // CRITICAL: Verify subdomain matches email business
        if (subdomain === userSubdomain) {
          domainAllowed = true;
        }
      }
    }

    if (!domainAllowed) {
      console.warn('[FORGOT-PW] Refused, requested on a domain of another business:', {
        businessAccountId: userBusinessId,
      });
      return genericAnswer();
    }

    // STEP 3: Generate secure token
    const token = crypto.randomBytes(32).toString('hex'); // 64-char hex string
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour from now

    // STEP 4: Store token in database
    const { error: tokenError } = await supabase
      .from('password_reset_tokens')
      .insert({
        email,
        business_account_id: userBusinessId,
        token,
        domain: hostname,
        expires_at: expiresAt.toISOString(),
      });

    if (tokenError) {
      console.error('Error storing reset token:', tokenError);
      return NextResponse.json(
        { error: 'Failed to process password reset request. Please try again.' },
        { status: 500 }
      );
    }

    // One of the highest value security rows an owner can see: "a reset was
    // requested for this address, from this IP". The token itself is never
    // recorded - it is the credential.
    await logBusinessActivity({
      businessAccountId: userBusinessId,
      action: 'security.password_reset_requested',
      actor: { type: 'business_user', name: 'Unknown' },
      request,
      metadata: { email_masked: maskEmail(email), requested_via: hostname },
    });

    // STEP 5: Build reset link with domain context
    const protocol = hostname.includes('localhost') ? 'http' : 'https';
    const resetLink = `${protocol}://${hostname}/business/reset-password?token=${token}`;

    // STEP 6: Send password reset email
    // On the business's own custom domain the email wears its brand. Anywhere else, or if
    // that email cannot be sent, the platform's email goes out with the same link.
    const brandedSent = await sendCustomDomainResetEmail({
      host: hostname,
      businessAccountId: userBusinessId,
      authUserId: emailUserResult[0].auth_user_id,
      email,
      resetUrl: resetLink,
    });

    const emailResult = brandedSent ?? await sendPasswordResetEmail({
      email,
      name: 'Business User', // Generic name since we don't have user name in this context
      resetUrl: resetLink,
    });

    if (!emailResult.success) {
      console.error('[FORGOT-PW] Failed to send email:', emailResult.error);
      // Still return success to user for security (don't reveal email sending status)
    } else {
      console.log('[FORGOT-PW] Email sent successfully, emailId:', emailResult.emailId);
    }

    return genericAnswer();

  } catch (error) {
    console.error('Forgot password API error:', error);
    console.error('Error details:', JSON.stringify(error, Object.getOwnPropertyNames(error)));
    return NextResponse.json(
      { error: 'An unexpected error occurred. Please try again.' },
      { status: 500 }
    );
  }
}
