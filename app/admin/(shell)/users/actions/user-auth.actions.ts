"use server"

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"
import { logUserActivity } from "./user-activity.actions"
import { createAdminClient } from "@/lib/supabase/admin"
import crypto from "crypto"
import { sendVerificationEmail as sendVerificationEmailMessage } from "@/lib/email/services/auth-emails"
import { getAppUrl } from "@/lib/email/config"
import { isUuid, parseIdList } from "@/lib/admin/delete-guard"
import { requireAdminAction } from "@/lib/auth/admin-action"
import { deliverPasswordReset } from "../password-reset-delivery"

const ALREADY_VERIFIED = 'User is already verified'
const VERIFICATION_SEND_FAILED = 'Could not send the verification email. Please try again.'

export async function sendPasswordResetEmail(
  email: string
): Promise<{ success?: true; error?: string }> {
  const auth = await requireAdminAction()
  if ('error' in auth) {
    return { error: auth.error }
  }
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+$/.test(email)) {
    return { error: 'Invalid email address' }
  }

  try {
    const admin = createAdminClient()
    const { data: user, error: userError } = await admin
      .from('profiles')
      .select('id, email, full_name')
      .eq('email', email)
      .maybeSingle()

    if (userError) {
      console.error('Password reset user lookup failed:', userError)
      return { error: 'Failed to send password reset email' }
    }
    if (!user) {
      return { error: 'User not found' }
    }

    const delivered = await deliverPasswordReset(admin, user)
    if (delivered.error) {
      return { error: delivered.error }
    }

    await logUserActivity(user.id, 'password_reset', { sent_by: auth.userId })
    return { success: true }
  } catch (error) {
    console.error('Send password reset error:', error)
    return { error: 'An unexpected error occurred' }
  }
}

export async function toggleUser2FA(
  userId: string, 
  enable: boolean
): Promise<{ error?: string }> {
  const supabase = await createClient()
  
  try {
    // Check if user is admin
    const { data: currentUser } = await supabase.auth.getUser()
    if (!currentUser?.user) {
      return { error: 'Unauthorized' }
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', currentUser.user.id)
      .single()

    if (profile?.role !== 'admin') {
      return { error: 'Only admins can manage 2FA settings' }
    }

    // Update 2FA status
    const { error } = await supabase
      .from('profiles')
      .update({ 
        two_factor_enabled: enable,
        updated_at: new Date().toISOString()
      })
      .eq('id', userId)

    if (error) {
      return { error: 'Failed to update 2FA status' }
    }

    // Log activity
    await logUserActivity(
      userId, 
      enable ? 'two_factor_enabled' : 'two_factor_disabled', 
      { changed_by: currentUser.user.id }
    )

    revalidatePath('/admin/users')
    revalidatePath(`/admin/users/${userId}`)
    
    return {}
  } catch (error) {
    console.error('Toggle 2FA error:', error)
    return { error: 'An unexpected error occurred' }
  }
}

export async function bulkDisable2FA(
  userIds: string[]
): Promise<{ error?: string }> {
  const supabase = await createClient()
  
  try {
    // Check if user is admin
    const { data: currentUser } = await supabase.auth.getUser()
    if (!currentUser?.user) {
      return { error: 'Unauthorized' }
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', currentUser.user.id)
      .single()

    if (profile?.role !== 'admin') {
      return { error: 'Only admins can manage 2FA settings' }
    }

    // Update multiple users
    const { error } = await supabase
      .from('profiles')
      .update({ 
        two_factor_enabled: false,
        updated_at: new Date().toISOString()
      })
      .in('id', userIds)

    if (error) throw error

    // Log activity for each user
    for (const userId of userIds) {
      await logUserActivity(
        userId, 
        'two_factor_disabled_bulk', 
        { changed_by: currentUser.user.id }
      )
    }

    revalidatePath('/admin/users')
    return {}
  } catch (error) {
    console.error('Bulk disable 2FA error:', error)
    return { error: 'Failed to disable 2FA for users' }
  }
}

export async function bulkSendPasswordReset(
  userIds: string[]
): Promise<{ error?: string; sent?: number; failed?: number }> {
  const parsed = parseIdList(userIds, { singular: 'user', plural: 'users' })
  if ('error' in parsed) {
    return { error: parsed.error }
  }
  const supabase = await createClient()
  
  try {
    // Check if user is admin
    const { data: currentUser } = await supabase.auth.getUser()
    if (!currentUser?.user) {
      return { error: 'Unauthorized' }
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', currentUser.user.id)
      .single()

    if (profile?.role !== 'admin') {
      return { error: 'Only admins can send password resets' }
    }

    const admin = createAdminClient()
    const { data: users, error: fetchError } = await admin
      .from('profiles')
      .select('id, email, full_name')
      .in('id', parsed.ids)

    if (fetchError || !users) {
      return { error: 'Failed to fetch user emails' }
    }

    // One at a time: each user gets their own token and email.
    let sent = 0
    const failures: string[] = []
    for (const user of users) {
      const delivered = await deliverPasswordReset(admin, user)
      if (delivered.error) {
        failures.push(delivered.error)
      } else {
        sent++
        await logUserActivity(
          user.id, 
          'password_reset_sent_bulk', 
          { sent_by: currentUser.user.id }
        )
      }
    }

    if (failures.length > 0 && sent === 0) {
      return {
        error: `Could not send password reset emails (${failures.length} failed): ${failures[0]}`,
        sent,
        failed: failures.length,
      }
    }

    return { sent, failed: failures.length }
  } catch (error) {
    console.error('Bulk send password reset error:', error)
    return { error: 'Failed to send password resets' }
  }
}

export async function sendVerificationEmail(
  userId: string
): Promise<{ error?: string }> {
  if (!isUuid(userId)) {
    return { error: 'Invalid user' }
  }
  const supabase = await createClient()
  const adminSupabase = await createAdminClient()
  
  try {
    // Check if user is admin
    const { data: currentUser } = await supabase.auth.getUser()
    if (!currentUser?.user) {
      return { error: 'Unauthorized' }
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', currentUser.user.id)
      .single()

    if (profile?.role !== 'admin') {
      return { error: 'Only admins can send verification emails' }
    }

    // Get user details
    const { data: user, error: userError } = await adminSupabase
      .from('profiles')
      .select('email, full_name, email_verified')
      .eq('id', userId)
      .single()

    if (userError || !user) {
      return { error: 'User not found' }
    }

    if (user.email_verified) {
      return { error: ALREADY_VERIFIED }
    }

    // Generate verification token
    const token = crypto.randomBytes(32).toString('hex')
    const expiresAt = new Date()
    expiresAt.setHours(expiresAt.getHours() + 24) // 24 hour expiry

    // Store token in database
    const { data: storedToken, error: tokenError } = await adminSupabase
      .from('email_verification_tokens')
      .insert({
        user_id: userId,
        token,
        expires_at: expiresAt.toISOString()
      })
      .select('id')
      .single()

    if (tokenError || !storedToken) {
      console.error('Token creation error:', tokenError)
      return { error: 'Failed to create verification token' }
    }

    // Same link shape as registration, so /verify-email handles both.
    const sent = await sendVerificationEmailMessage({
      email: user.email,
      name: user.full_name || 'there',
      verificationUrl: `${getAppUrl()}/verify-email?token=${token}`,
    })

    if (!sent.success) {
      console.error('Verification email send failed:', sent.error)
      // The link never reached the user; any earlier link stays valid.
      const { error: cleanupError } = await adminSupabase
        .from('email_verification_tokens')
        .delete()
        .eq('id', storedToken.id)
      if (cleanupError) {
        console.error('Unsent verification token cleanup failed:', cleanupError)
      }
      return { error: VERIFICATION_SEND_FAILED }
    }

    // Only the newest link works: expire the user's earlier unused links.
    const { error: expireError } = await adminSupabase
      .from('email_verification_tokens')
      .update({ expires_at: new Date().toISOString() })
      .eq('user_id', userId)
      .is('used_at', null)
      .neq('id', storedToken.id)

    if (expireError) {
      // Not fatal: the email went out, older links simply expire on their own.
      console.error('Expiring earlier verification tokens failed:', expireError)
    }

    // Log activity
    await logUserActivity(
      userId,
      'verification_email_sent',
      { 
        sent_to: user.email,
        sent_by: currentUser.user.id
      }
    )

    revalidatePath('/admin/users')
    revalidatePath(`/admin/users/${userId}`)
    return {}
  } catch (error) {
    console.error('Send verification email error:', error)
    return { error: 'Failed to send verification email' }
  }
}

export async function bulkSendVerificationEmails(
  userIds: string[]
): Promise<{ error?: string; sent?: number; skipped?: number; failed?: number }> {
  const parsed = parseIdList(userIds, { singular: 'user', plural: 'users' })
  if ('error' in parsed) {
    return { error: parsed.error }
  }
  const supabase = await createClient()
  
  try {
    // Check if user is admin
    const { data: currentUser } = await supabase.auth.getUser()
    if (!currentUser?.user) {
      return { error: 'Unauthorized' }
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', currentUser.user.id)
      .single()

    if (profile?.role !== 'admin') {
      return { error: 'Only admins can send verification emails' }
    }

    // One at a time: each send stores, emails and expires its own links.
    let sent = 0
    let skipped = 0
    const failures: string[] = []

    for (const userId of parsed.ids) {
      const result = await sendVerificationEmail(userId)
      if (!result.error) {
        sent++
      } else if (result.error === ALREADY_VERIFIED) {
        skipped++
      } else {
        failures.push(result.error)
      }
    }

    revalidatePath('/admin/users')

    if (failures.length > 0 && sent === 0) {
      return {
        error: `Could not send verification emails (${failures.length} failed): ${failures[0]}`,
        sent,
        skipped,
        failed: failures.length,
      }
    }

    return { sent, skipped, failed: failures.length }
  } catch (error) {
    console.error('Bulk send verification emails error:', error)
    return { error: 'Failed to send verification emails' }
  }
}
