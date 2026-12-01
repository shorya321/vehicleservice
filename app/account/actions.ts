"use server"

import { createClient as createIsolatedClient } from "@supabase/supabase-js"
import { createClient } from "@/lib/supabase/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { revalidatePath } from "next/cache"
import { toStoredPhone } from "@/lib/validation/phone"
import { passwordChangeSchema, personalInfoSchema } from "./schemas"
import type { PersonalInfoFormData, NotificationPreferencesFormData } from "./schemas"

// ============================================================================
// Profile Actions
// ============================================================================

export async function updateProfile(
  userId: string,
  data: PersonalInfoFormData
): Promise<{ error?: string }> {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.id !== userId) {
    return { error: "Unauthorized" }
  }

  // Same schema as the form. Without it a bad phone reached toStoredPhone and
  // was written as null, silently erasing the customer's number.
  const parsed = personalInfoSchema.safeParse(data)
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message ?? "Invalid profile details" }
  }
  const values = parsed.data

  const { error } = await supabase
    .from("profiles")
    .update({
      full_name: values.full_name,
      phone: toStoredPhone(values.phone),
      date_of_birth: values.date_of_birth || null,
      address_street: values.address_street || null,
      address_city: values.address_city || null,
      address_country: values.address_country || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", userId)

  if (error) {
    console.error("Profile update error:", error)
    return { error: "Failed to update profile" }
  }

  revalidatePath("/account")
  return {}
}

export async function uploadAvatar(
  userId: string,
  formData: FormData
): Promise<{ error?: string; url?: string }> {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.id !== userId) {
    return { error: "Unauthorized" }
  }

  const file = formData.get("file") as File
  if (!file) {
    return { error: "No file provided" }
  }

  // Delete old avatar
  const { data: profile } = await supabase
    .from("profiles")
    .select("avatar_url")
    .eq("id", userId)
    .single()

  if (profile?.avatar_url) {
    const url = new URL(profile.avatar_url)
    const pathParts = url.pathname.split("/")
    const bucketIndex = pathParts.indexOf("user-uploads")
    if (bucketIndex !== -1 && bucketIndex < pathParts.length - 1) {
      const filePath = pathParts.slice(bucketIndex + 1).join("/")
      await supabase.storage.from("user-uploads").remove([filePath])
    }
  }

  // Upload new avatar
  const fileExt = file.name.split(".").pop()
  const fileName = `${userId}-${Date.now()}.${fileExt}`
  const filePath = `avatars/${fileName}`

  const { error: uploadError } = await supabase.storage
    .from("user-uploads")
    .upload(filePath, file, { cacheControl: "3600", upsert: false })

  if (uploadError) {
    console.error("Upload error:", uploadError)
    return { error: "Failed to upload file" }
  }

  const { data: { publicUrl } } = supabase.storage
    .from("user-uploads")
    .getPublicUrl(filePath)

  const { error: updateError } = await supabase
    .from("profiles")
    .update({ avatar_url: publicUrl, updated_at: new Date().toISOString() })
    .eq("id", userId)

  if (updateError) {
    await supabase.storage.from("user-uploads").remove([filePath])
    return { error: "Failed to update profile" }
  }

  revalidatePath("/account")
  return { url: publicUrl }
}

// ============================================================================
// Security Actions
// ============================================================================

export async function updatePassword(
  currentPassword: string,
  newPassword: string
): Promise<{ error?: string }> {
  // The browser form validates too, but a server action can be called directly,
  // so the same password rules are enforced here.
  if (typeof currentPassword !== "string" || currentPassword.length === 0) {
    return { error: "Current password is required" }
  }
  const newPasswordCheck = passwordChangeSchema
    .innerType()
    .shape.new_password.safeParse(newPassword)
  if (!newPasswordCheck.success) {
    return { error: newPasswordCheck.error.issues[0]?.message ?? "Invalid new password" }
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

export async function requestAccountDeletion(
  userId: string,
  reason: string
): Promise<{ error?: string }> {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.id !== userId) {
    return { error: "Unauthorized" }
  }

  // Check for existing pending request
  const { data: existing } = await supabase
    .from("account_deletion_requests")
    .select("id")
    .eq("user_id", userId)
    .eq("status", "pending")
    .single()

  if (existing) {
    return { error: "You already have a pending deletion request" }
  }

  const { error } = await supabase
    .from("account_deletion_requests")
    .insert({ user_id: userId, reason })

  if (error) {
    console.error("Deletion request error:", error)
    return { error: "Failed to submit deletion request" }
  }

  return {}
}

export async function cancelDeletionRequest(
  requestId: string
): Promise<{ error?: string }> {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { error: "Unauthorized" }
  }

  const { error } = await supabase
    .from("account_deletion_requests")
    .update({ status: "cancelled" })
    .eq("id", requestId)
    .eq("user_id", user.id)
    .eq("status", "pending")

  if (error) {
    console.error("Cancel deletion request error:", error)
    return { error: "Failed to cancel deletion request" }
  }

  revalidatePath("/account")
  return {}
}

// ============================================================================
// Notification Preferences Actions
// ============================================================================

/**
 * The RPC is SECURITY DEFINER, so it bypasses RLS and will happily read, or create, the row for
 * whatever user id it is handed. This is a server action, so `userId` arrives from the caller and
 * has to be checked against the session rather than trusted. updateNotificationPreferences below
 * already did exactly this; the getter was simply missed.
 */
export async function getNotificationPreferences(userId: string) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.id !== userId) {
    return null
  }

  const { data } = await supabase.rpc("get_or_create_notification_preferences", { p_user_id: userId })
  return data
}

export async function updateNotificationPreferences(
  userId: string,
  prefs: Partial<NotificationPreferencesFormData>
): Promise<{ error?: string }> {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.id !== userId) {
    return { error: "Unauthorized" }
  }

  await supabase.rpc("get_or_create_notification_preferences", { p_user_id: userId })

  const { error } = await supabase
    .from("notification_preferences")
    .update({ ...prefs, updated_at: new Date().toISOString() })
    .eq("user_id", userId)

  if (error) {
    console.error("Update notification preferences error:", error)
    return { error: "Failed to update preferences" }
  }

  return {}
}
