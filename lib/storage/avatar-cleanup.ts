/**
 * Removes the profile photos of deleted users (vendor audit #6: the files stayed in the
 * user-uploads bucket for good).
 *
 * Deleting a user cascades auth.users -> profiles, which destroys the only record of the
 * photo URL. Callers therefore read the photos with `getOwnedAvatars` BEFORE the delete,
 * and pass to `removeOwnedAvatars` only those whose user was actually deleted.
 *
 * Only a user's own upload (`avatars/<userId>-...`, see ownAvatarPath) is ever named: the
 * URL comes from a row its owner can edit, so it can never point this at someone else's
 * file. Both functions never throw. The users are already gone when the files are
 * removed, so a failure leaves an unused file and a log line, never an error.
 *
 * Server-only: call it with the service-role client.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/types'
import { AVATAR_BUCKET, ownAvatarPath } from './avatar'

export interface OwnedAvatar {
  userId: string
  url: string
  path: string
}

type Client = SupabaseClient<Database>

/** The own uploaded photo of each of these users. Empty when the read fails, so nothing is removed. */
export async function getOwnedAvatars(client: Client, userIds: string[]): Promise<OwnedAvatar[]> {
  if (userIds.length === 0) return []

  try {
    const { data, error } = await client.from('profiles').select('id, avatar_url').in('id', userIds)
    if (error) {
      console.error('[Avatar] Could not read profile photos before a user delete, photos kept:', error)
      return []
    }

    return (data ?? []).flatMap((row) => {
      const path = ownAvatarPath(row.avatar_url, row.id)
      return path && row.avatar_url ? [{ userId: row.id, url: row.avatar_url, path }] : []
    })
  } catch (error: unknown) {
    console.error('[Avatar] Could not read profile photos before a user delete, photos kept:', error)
    return []
  }
}

/** True unless no remaining profile shows this URL. Unknown counts as in use. */
async function isStillShown(client: Client, url: string): Promise<boolean> {
  const { count, error } = await client
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('avatar_url', url)
  if (error) {
    console.error('[Avatar] Photo use check failed, photo kept:', error)
    return true
  }
  return (count ?? 0) > 0
}

/** Removes the photos of users that were deleted. Call only after the delete succeeded. */
export async function removeOwnedAvatars(client: Client, avatars: OwnedAvatar[]): Promise<void> {
  if (avatars.length === 0) return

  try {
    const paths: string[] = []
    for (const avatar of avatars) {
      if (!(await isStillShown(client, avatar.url))) paths.push(avatar.path)
    }
    if (paths.length === 0) return

    const { error } = await client.storage.from(AVATAR_BUCKET).remove(paths)
    if (error) console.error('[Avatar] Could not remove photos of deleted users:', { paths, error })
  } catch (error: unknown) {
    console.error('[Avatar] Could not remove photos of deleted users:', error)
  }
}
