import type { User } from '@supabase/supabase-js'
import type { createAdminClient } from '@/lib/supabase/admin'

type AdminClient = ReturnType<typeof createAdminClient>

/** Logins are unique by email, so more than one profile match is stale data. */
const MAX_CANDIDATES = 5

export type AuthUserLookup = { user: User | null; error?: string }

/**
 * Finds a platform login by email, for any number of users.
 *
 * auth.admin.listUsers() returns one page (50 users), so searching it misses
 * everyone after the first page. profiles.id is the auth user id and
 * profiles.email is kept equal to the login email (handle_new_user on signup;
 * the admin email edit changes both or neither). The login is then loaded by
 * id and its email checked again, so a stale profile can never select the
 * wrong account.
 *
 * Supabase stores login emails in lower case, but /register and the admin
 * create/edit save profiles.email as typed, so the profile is matched without
 * regard to case (ILIKE with its wildcards escaped) and the login email is then
 * compared in lower case. Server-only: uses the service-role client.
 */
export async function findAuthUserByEmail(admin: AdminClient, email: string): Promise<AuthUserLookup> {
  const normalized = email.trim().toLowerCase()
  if (!normalized) return { user: null }

  // Escape LIKE wildcards: `_` is common in real addresses.
  const pattern = normalized.replace(/[\\%_]/g, (c) => `\\${c}`)
  const { data: profiles, error: profileError } = await admin
    .from('profiles')
    .select('id')
    .ilike('email', pattern)
    .limit(MAX_CANDIDATES)

  if (profileError) {
    return { user: null, error: profileError.message }
  }

  for (const profile of profiles ?? []) {
    const { data, error: userError } = await admin.auth.admin.getUserById(profile.id)
    // A profile without a login is "no account", not a failure.
    if (userError || !data?.user) continue
    if (data.user.email?.toLowerCase() === normalized) {
      return { user: data.user }
    }
  }

  return { user: null }
}
