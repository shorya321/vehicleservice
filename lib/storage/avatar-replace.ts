/**
 * Replace a user's avatar safely (vendor audit 2026-12-04, #10b).
 *
 * Order matters: upload the new photo, point the profile at it, and only then delete the
 * old one. Deleting first left the profile pointing at a missing file whenever the upload
 * was refused (an iPhone HEIC photo passes a browser `image/*` check; the bucket refuses
 * it). Only the target user's own avatar file is ever deleted.
 *
 * Server-only plain module: action files call it after their own auth checks, with the
 * client whose permissions apply (the user's own, or an admin's for another user).
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/types'
import {
  AVATAR_BUCKET,
  AVATAR_EXTENSIONS,
  AVATAR_SIZE_ERROR,
  AVATAR_TYPE_ERROR,
  MAX_AVATAR_BYTES,
  newAvatarPath,
  ownAvatarPath,
} from './avatar'

type Client = SupabaseClient<Database>

export const AVATAR_UPLOAD_FAILED = 'Failed to upload file'
export const AVATAR_PROFILE_FAILED = 'Failed to update profile'

/** The checked file from a form, or the message to show. */
export function readAvatarFile(formData: FormData): { file: File } | { error: string } {
  const file = formData.get('file')
  if (!(file instanceof File)) return { error: 'No file provided' }
  if (!AVATAR_EXTENSIONS[file.type]) return { error: AVATAR_TYPE_ERROR }
  if (file.size > MAX_AVATAR_BYTES) return { error: AVATAR_SIZE_ERROR }
  return { file }
}

/**
 * Stores `file` as `targetUserId`'s avatar and returns its public URL. The file must
 * already have passed `readAvatarFile`.
 */
export async function replaceAvatar(
  client: Client,
  targetUserId: string,
  file: File
): Promise<{ url: string; path: string } | { error: string }> {
  const extension = AVATAR_EXTENSIONS[file.type]
  if (!extension) return { error: AVATAR_TYPE_ERROR }

  const { data: profile } = await client
    .from('profiles')
    .select('avatar_url')
    .eq('id', targetUserId)
    .single()
  const oldPath = ownAvatarPath(profile?.avatar_url, targetUserId)

  const filePath = newAvatarPath(targetUserId, extension)
  const { error: uploadError } = await client.storage
    .from(AVATAR_BUCKET)
    .upload(filePath, file, { cacheControl: '3600', contentType: file.type, upsert: false })

  if (uploadError) {
    console.error('Avatar upload error:', uploadError)
    return { error: AVATAR_UPLOAD_FAILED }
  }

  const { data: { publicUrl } } = client.storage.from(AVATAR_BUCKET).getPublicUrl(filePath)

  const { error: updateError } = await client
    .from('profiles')
    .update({ avatar_url: publicUrl, updated_at: new Date().toISOString() })
    .eq('id', targetUserId)

  if (updateError) {
    console.error('Avatar profile update error:', updateError)
    // The profile still points at the old photo; drop only the new upload.
    await client.storage.from(AVATAR_BUCKET).remove([filePath])
    return { error: AVATAR_PROFILE_FAILED }
  }

  // Best-effort: the profile already shows the new photo.
  if (oldPath && oldPath !== filePath) {
    const { error: removeError } = await client.storage.from(AVATAR_BUCKET).remove([oldPath])
    if (removeError) console.error('Old avatar not removed:', removeError)
  }

  return { url: publicUrl, path: filePath }
}
