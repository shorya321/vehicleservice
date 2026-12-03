import type { User } from '@supabase/supabase-js'
import type { createAdminClient } from '@/lib/supabase/admin'

type AdminClient = ReturnType<typeof createAdminClient>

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
 * Supabase stores login emails in lower case, so the address is compared in
 * lower case. Server-only: uses the service-role client.
 */
export async function findAuthUserByEmail(admin: AdminClient, email: string): Promise<AuthUserLookup> {
  const normalized = email.trim().toLowerCase()
  if (!normalized) return { user: null }

  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('id')
    .eq('email', normalized)
    .maybeSingle()

  if (profileError) {
    return { user: null, error: profileError.message }
  }
  if (!profile) {
    return { user: null }
  }

  const { data, error: userError } = await admin.auth.admin.getUserById(profile.id)
  if (userError || !data?.user) {
    // A profile without a login is "no account", not a failure.
    return { user: null }
  }
  if (data.user.email?.toLowerCase() !== normalized) {
    return { user: null }
  }

  return { user: data.user }
}
