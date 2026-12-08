"use server"

import { createClient as createIsolatedClient } from "@supabase/supabase-js"
import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"
import { phoneField, toStoredPhone } from "@/lib/validation/phone"
import * as z from "zod"
import {
  AVATAR_BUCKET,
  AVATAR_EXTENSIONS,
  AVATAR_SIZE_ERROR,
  AVATAR_TYPE_ERROR,
  MAX_AVATAR_BYTES,
  newAvatarPath,
  ownAvatarPath,
} from "@/lib/storage/avatar"

// Matches passwordFormSchema in account-form.tsx. Not exported: a "use server"
// file may only export async functions.
const MIN_PASSWORD_LENGTH = 6

interface NotificationPreferences {
  email_booking_updates: boolean
  email_payment_alerts: boolean
  email_security_alerts: boolean
  email_system_updates: boolean
}

const profileSchema = z.object({
  full_name: z.string().min(2),
  email: z.string().email(),
  phone: phoneField,
})

export async function updateProfile(
  userId: string,
  values: z.infer<typeof profileSchema>
): Promise<{ error?: string }> {
  const supabase = await createClient()

  try {
    const parsed = profileSchema.safeParse(values)
    if (!parsed.success) {
      return { error: parsed.error.errors[0]?.message || "Invalid profile details" }
    }

    // Verify the user is updating their own profile
    const { data: { user } } = await supabase.auth.getUser()
    if (!user || user.id !== userId) {
      return { error: "Unauthorized" }
    }

    // Update profile
    const { error } = await supabase
      .from('profiles')
      .update({
        full_name: parsed.data.full_name,
        phone: toStoredPhone(parsed.data.phone),
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId)

    if (error) {
      console.error('Profile update error:', error)
      return { error: "Failed to update profile" }
    }

    revalidatePath('/vendor/account')
    return {}
  } catch (error) {
    console.error('Update profile error:', error)
    return { error: "An unexpected error occurred" }
  }
}

/**
 * Replaces the signed-in vendor's avatar (vendor audit 2026-12-04, #10). The new photo is
 * uploaded and the profile pointed at it before the old one is deleted, so a refused
 * upload never leaves the profile pointing at a file that is gone. Only the vendor's own
 * avatar file is ever deleted.
 */
export async function uploadAvatar(
  userId: string,
  formData: FormData
): Promise<{ error?: string }> {
  const supabase = await createClient()

  try {
    // Verify the user is updating their own profile
    const { data: { user } } = await supabase.auth.getUser()
    if (!user || user.id !== userId) {
      return { error: "Unauthorized" }
    }

    const file = formData.get('file')
    if (!(file instanceof File)) {
      return { error: 'No file provided' }
    }

    const extension = AVATAR_EXTENSIONS[file.type]
    if (!extension) {
      return { error: AVATAR_TYPE_ERROR }
    }
    if (file.size > MAX_AVATAR_BYTES) {
      return { error: AVATAR_SIZE_ERROR }
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('avatar_url')
      .eq('id', user.id)
      .single()
    const oldPath = ownAvatarPath(profile?.avatar_url, user.id)

    const filePath = newAvatarPath(user.id, extension)
    const { error: uploadError } = await supabase.storage
      .from(AVATAR_BUCKET)
      .upload(filePath, file, {
        cacheControl: '3600',
        contentType: file.type,
        upsert: false
      })

    if (uploadError) {
      console.error('Upload error:', uploadError)
      return { error: 'Failed to upload file' }
    }

    const { data: { publicUrl } } = supabase.storage
      .from(AVATAR_BUCKET)
      .getPublicUrl(filePath)

    const { error: updateError } = await supabase
      .from('profiles')
      .update({
        avatar_url: publicUrl,
        updated_at: new Date().toISOString()
      })
      .eq('id', user.id)

    if (updateError) {
      console.error('Avatar profile update error:', updateError)
      // The profile still points at the old photo; drop only the new upload.
      await supabase.storage.from(AVATAR_BUCKET).remove([filePath])
      return { error: 'Failed to update profile' }
    }

    // Best-effort: the profile already shows the new photo.
    if (oldPath && oldPath !== filePath) {
      const { error: removeError } = await supabase.storage.from(AVATAR_BUCKET).remove([oldPath])
      if (removeError) console.error('Old avatar not removed:', removeError)
    }

    revalidatePath('/vendor/account')
    return {}
  } catch (error) {
    console.error('Upload avatar error:', error)
    return { error: 'An unexpected error occurred' }
  }
}

export async function updatePassword(
  currentPassword: string,
  newPassword: string
): Promise<{ error?: string }> {
  // The form validates too, but a server action can be called directly, so the
  // form's rules (account-form.tsx passwordFormSchema) are enforced here as well.
  if (typeof currentPassword !== "string" || currentPassword.length === 0) {
    return { error: "Current password is required" }
  }
  if (typeof newPassword !== "string" || newPassword.length < MIN_PASSWORD_LENGTH) {
    return { error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` }
  }

  try {
    const supabase = await createClient()

    const { data: { user } } = await supabase.auth.getUser()
    if (!user?.email) {
      return { error: "Unauthorized" }
    }

    // Verify the CURRENT password before changing anything. Without this, anyone
    // holding a logged-in session could change the password and lock the owner out.
    // signInWithPassword is Supabase's only re-authentication primitive. It runs on
    // a throwaway client so it cannot rotate or overwrite the caller's own session
    // cookies (lib/supabase/server.ts writes cookies on sign-in).
    const verifier = createIsolatedClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } }
    )
    const { error: verifyError } = await verifier.auth.signInWithPassword({
      email: user.email,
      password: currentPassword,
    })
    if (verifyError) {
      // Never log the error object here: it can echo credential material.
      console.error("updatePassword: current password verification failed", {
        userId: user.id,
      })
      return { error: "Current password is incorrect" }
    }

    // Apply on the cookie-bound session client. updateUser takes no user id, so it
    // can only ever change the caller's own password.
    const { error } = await supabase.auth.updateUser({ password: newPassword })
    if (error) {
      console.error("updatePassword: update failed", { userId: user.id, message: error.message })
      return { error: "Failed to update password" }
    }

    return {}
  } catch (error) {
    console.error("updatePassword: unexpected error", error instanceof Error ? error.message : error)
    return { error: "An unexpected error occurred" }
  }
}

/**
 * The RPC is SECURITY DEFINER, so it bypasses RLS and will happily read, or create, the row for
 * whatever user id it is handed. This is a server action, so `userId` arrives from the caller and
 * has to be checked against the session rather than trusted. updateNotificationPreferences below
 * already did exactly this; the getter was simply missed.
 */
export async function getNotificationPreferences(
  userId: string
): Promise<NotificationPreferences | null> {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.id !== userId) {
    return null
  }

  try {
    // Get or create notification preferences
    const { data, error } = await supabase
      .rpc('get_or_create_notification_preferences', { p_user_id: userId })
    
    if (error) {
      console.error('Get notification preferences error:', error)
      return null
    }

    // Type-only: the row's booleans are nullable and each form applies its own
    // default for null, so the row is passed through unchanged.
    return data as NotificationPreferences | null
  } catch (error) {
    console.error('Get notification preferences error:', error)
    return null
  }
}

export async function updateNotificationPreferences(
  userId: string,
  preferences: Partial<NotificationPreferences>
): Promise<{ error?: string }> {
  const supabase = await createClient()
  
  try {
    // Verify the user is updating their own preferences
    const { data: { user } } = await supabase.auth.getUser()
    if (!user || user.id !== userId) {
      return { error: "Unauthorized" }
    }

    // First, ensure preferences exist by calling get_or_create
    await supabase.rpc('get_or_create_notification_preferences', { p_user_id: userId })

    // Update preferences
    const { error } = await supabase
      .from('notification_preferences')
      .update({
        ...preferences,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId)

    if (error) {
      console.error('Update notification preferences error:', error)
      return { error: "Failed to update notification preferences" }
    }

    return {}
  } catch (error) {
    console.error('Update notification preferences error:', error)
    return { error: "An unexpected error occurred" }
  }
}