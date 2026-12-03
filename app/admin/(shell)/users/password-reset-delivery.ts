/**
 * Admin-triggered password reset: the same email and link as the public
 * "Forgot password" (app/api/auth/forgot-password), so /reset-password and
 * /api/auth/reset-password handle both. Not Supabase's own recovery email:
 * its link lands on /reset-password without our ?token= and fails as expired.
 *
 * Server-only: imported by a 'use server' file, which may export async
 * functions only.
 */
import crypto from 'crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAppUrl } from '@/lib/email/config'
import { sendPasswordResetEmail as sendPasswordResetMessage } from '@/lib/email/services/auth-emails'

export const RESET_SEND_FAILED = 'Could not send the password reset email. Please try again.'

/** Same lifetime as the public flow, and what the email promises ("1 hour"). */
const RESET_LINK_TTL_MS = 60 * 60 * 1000

type AdminClient = ReturnType<typeof createAdminClient>

function appHost(appUrl: string): string {
  try {
    return new URL(appUrl).host
  } catch {
    return appUrl
  }
}

/** Stores a one-hour token and emails the link. On a failed send the token is removed. */
export async function deliverPasswordReset(
  admin: AdminClient,
  user: { email: string; full_name: string | null }
): Promise<{ error?: string }> {
  const appUrl = getAppUrl()
  const token = crypto.randomBytes(32).toString('hex')

  const { data: stored, error: tokenError } = await admin
    .from('password_reset_tokens')
    .insert({
      // Matched exactly against the auth user's email by /api/auth/reset-password.
      email: user.email,
      token,
      domain: appHost(appUrl),
      expires_at: new Date(Date.now() + RESET_LINK_TTL_MS).toISOString(),
    })
    .select('id')
    .single()

  if (tokenError || !stored) {
    console.error('Password reset token creation failed:', tokenError)
    return { error: RESET_SEND_FAILED }
  }

  const sent = await sendPasswordResetMessage({
    email: user.email,
    name: user.full_name || 'there',
    resetUrl: `${appUrl}/reset-password?token=${token}`,
  })

  if (!sent.success) {
    console.error('Password reset email send failed:', sent.error)
    const { error: cleanupError } = await admin.from('password_reset_tokens').delete().eq('id', stored.id)
    if (cleanupError) console.error('Unsent password reset token cleanup failed:', cleanupError)
    return { error: RESET_SEND_FAILED }
  }

  return {}
}
