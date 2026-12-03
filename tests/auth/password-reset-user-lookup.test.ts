/**
 * Public "Forgot password" and the shared /api/auth/reset-password (also used
 * by the admin "Send Password Reset" links) found the user with
 * auth.admin.listUsers(), which returns only the first page: 50 users. Past
 * that, forgot-password silently sent nothing and reset-password answered
 * "User account not found." after the user had typed a new password.
 *
 * The fake below has 60 users and, like Supabase, listUsers() returns only the
 * first 50. The user at position 55 must be able to reset.
 */

type AuthUser = { id: string; email: string; user_metadata: Record<string, string>; email_confirmed_at?: string | null }
type TokenRow = { id: string; email: string; token: string; domain: string; expires_at: string; used_at: string | null; business_account_id: string | null }

const state = {
  users: [] as AuthUser[],
  profiles: [] as Array<{ id: string; email: string }>,
  tokens: [] as TokenRow[],
  profileLookupError: null as { message: string } | null,
  sent: [] as Array<{ email: string; name: string; resetUrl: string }>,
  passwordUpdates: [] as Array<{ id: string; attrs: Record<string, unknown> }>,
}

const PAGE_SIZE = 50

function table(name: string) {
  let op: 'select' | 'insert' | 'update' = 'select'
  let payload: Record<string, unknown> = {}
  const filters: Array<(r: Record<string, unknown>) => boolean> = []
  const rows = (): Array<Record<string, unknown>> =>
    name === 'profiles' ? state.profiles : name === 'password_reset_tokens' ? state.tokens : []
  const run = () => {
    if (name === 'profiles' && state.profileLookupError) return { data: null, error: state.profileLookupError }
    if (op === 'insert') {
      const row = { id: `tok-${state.tokens.length + 1}`, used_at: null, business_account_id: null, ...payload } as TokenRow
      state.tokens.push(row)
      return { data: row, error: null }
    }
    const matched = rows().filter((r) => filters.every((f) => f(r)))
    if (op === 'update') {
      matched.forEach((r) => Object.assign(r, payload))
      return { data: null, error: null }
    }
    return { data: matched, error: null }
  }
  const one = async () => {
    const { data, error } = run()
    if (error) return { data: null, error }
    const list = Array.isArray(data) ? data : [data]
    return { data: list[0] ?? null, error: list[0] ? null : { message: 'no rows' } }
  }
  const builder = {
    select: () => builder,
    insert: (row: Record<string, unknown>) => ((op = 'insert'), (payload = row), builder),
    update: (row: Record<string, unknown>) => ((op = 'update'), (payload = row), builder),
    eq: (col: string, v: unknown) => (filters.push((r) => r[col] === v), builder),
    is: (col: string, v: unknown) => (filters.push((r) => (r[col] ?? null) === v), builder),
    // Postgres ILIKE with no unescaped wildcards: case-insensitive equality.
    ilike: (col: string, pattern: string) => (
      filters.push((r) => String(r[col]).toLowerCase() === pattern.replace(/\\([\\%_])/g, '$1').toLowerCase()),
      builder
    ),
    limit: () => builder,
    single: one,
    maybeSingle: async () => {
      const { data, error } = run()
      if (error) return { data: null, error }
      const list = Array.isArray(data) ? data : [data]
      return { data: list[0] ?? null, error: null }
    },
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(run()).then(resolve),
  }
  return builder
}

const adminClient = {
  from: table,
  auth: {
    admin: {
      listUsers: async () => ({ data: { users: state.users.slice(0, PAGE_SIZE) }, error: null }),
      getUserById: async (id: string) => {
        const user = state.users.find((u) => u.id === id)
        return user ? { data: { user }, error: null } : { data: { user: null }, error: { message: 'User not found' } }
      },
      updateUserById: async (id: string, attrs: Record<string, unknown>) => {
        state.passwordUpdates.push({ id, attrs })
        return { data: { user: { id } }, error: null }
      },
    },
  },
}

jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => adminClient }))
jest.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 }),
  },
}))
jest.mock('@/lib/email/services/auth-emails', () => ({
  sendPasswordResetEmail: async (data: { email: string; name: string; resetUrl: string }) => {
    state.sent.push(data)
    return { success: true }
  },
}))

import { POST as forgotPassword } from '@/app/api/auth/forgot-password/route'
import { POST as resetPassword } from '@/app/api/auth/reset-password/route'

type Reply = { body: Record<string, unknown>; status: number }

function request(body: unknown) {
  return {
    json: async () => body,
    headers: { get: (h: string) => (h.toLowerCase() === 'host' ? 'localhost:3001' : null) },
  } as unknown as Parameters<typeof forgotPassword>[0]
}

const GENERIC = 'If this email is registered, you will receive a password reset link.'
const LATE_USER: AuthUser = {
  id: 'user-55',
  email: 'user55@test.dev',
  user_metadata: { first_name: 'Late', last_name: 'User' },
  email_confirmed_at: '2026-01-01T00:00:00Z',
}
const NEW_PASSWORD = 'BrandNewPass!1'

function token(overrides: Partial<TokenRow> = {}): TokenRow {
  const row: TokenRow = {
    id: `tok-${state.tokens.length + 1}`,
    email: LATE_USER.email,
    token: 'a'.repeat(64),
    domain: 'localhost:3001',
    expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    used_at: null,
    business_account_id: null,
    ...overrides,
  }
  state.tokens.push(row)
  return row
}

beforeEach(() => {
  state.users = Array.from({ length: 60 }, (_, i) =>
    i === 54 ? { ...LATE_USER } : { id: `user-${i + 1}`, email: `user${i + 1}@test.dev`, user_metadata: {} }
  )
  state.profiles = state.users.map((u) => ({ id: u.id, email: u.email }))
  state.tokens = []
  state.sent = []
  state.passwordUpdates = []
  state.profileLookupError = null
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

describe('POST /api/auth/forgot-password', () => {
  it('emails a user who is not in the first 50', async () => {
    const reply = (await forgotPassword(request({ email: LATE_USER.email }))) as unknown as Reply
    expect(reply).toEqual({ body: { message: GENERIC }, status: 200 })
    expect(state.sent).toHaveLength(1)
    expect(state.sent[0].email).toBe(LATE_USER.email)
    expect(state.sent[0].name).toBe('Late User')
    expect(state.tokens).toHaveLength(1)
    expect(state.tokens[0].email).toBe(LATE_USER.email)
    expect(state.sent[0].resetUrl).toContain(`/reset-password?token=${state.tokens[0].token}`)
  })

  it('finds the user whatever case the email is typed in', async () => {
    await forgotPassword(request({ email: 'User55@Test.DEV' }))
    expect(state.sent.map((m) => m.email)).toEqual([LATE_USER.email])
    expect(state.tokens[0].email).toBe(LATE_USER.email)
  })

  it('still answers generically and sends nothing for an unknown address', async () => {
    const reply = (await forgotPassword(request({ email: 'nobody@test.dev' }))) as unknown as Reply
    expect(reply).toEqual({ body: { message: GENERIC }, status: 200 })
    expect(state.sent).toEqual([])
    expect(state.tokens).toEqual([])
  })

  it('answers generically and sends nothing when the lookup fails', async () => {
    state.profileLookupError = { message: 'db down' }
    const reply = (await forgotPassword(request({ email: LATE_USER.email }))) as unknown as Reply
    expect(reply).toEqual({ body: { message: GENERIC }, status: 200 })
    expect(state.sent).toEqual([])
  })

  it('finds a user whose profile kept the email as it was typed at signup', async () => {
    // /register and admin create store the typed email; Supabase stores the login in lower case.
    state.profiles = state.profiles.map((p) => (p.id === LATE_USER.id ? { ...p, email: 'User55@Test.DEV' } : p))
    await forgotPassword(request({ email: 'user55@test.dev' }))
    expect(state.sent.map((m) => m.email)).toEqual([LATE_USER.email])
  })

  it('treats _ and % in an address as plain characters', async () => {
    state.users = [...state.users, { id: 'u-under', email: 'a_b@test.dev', user_metadata: {} }]
    state.profiles = [...state.profiles, { id: 'u-under', email: 'a_b@test.dev' }]
    await forgotPassword(request({ email: 'axb@test.dev' }))
    expect(state.sent).toEqual([])
    await forgotPassword(request({ email: 'a_b@test.dev' }))
    expect(state.sent.map((m) => m.email)).toEqual(['a_b@test.dev'])
  })

  it('does not trust a profile whose login email is different', async () => {
    state.profiles = state.profiles.map((p) => (p.id === LATE_USER.id ? { ...p, email: 'stale@test.dev' } : p))
    await forgotPassword(request({ email: 'stale@test.dev' }))
    expect(state.sent).toEqual([])
  })
})

describe('POST /api/auth/reset-password', () => {
  it('sets the password of a user who is not in the first 50', async () => {
    const row = token()
    const reply = (await resetPassword(request({ token: row.token, password: NEW_PASSWORD }))) as unknown as Reply
    expect(reply).toEqual({ body: { message: 'Password updated successfully.' }, status: 200 })
    expect(state.passwordUpdates).toHaveLength(1)
    expect(state.passwordUpdates[0].id).toBe(LATE_USER.id)
    expect(state.passwordUpdates[0].attrs.password).toBe(NEW_PASSWORD)
    expect(row.used_at).not.toBeNull()
  })

  it('refuses a token whose email has no account', async () => {
    const row = token({ email: 'gone@test.dev' })
    const reply = (await resetPassword(request({ token: row.token, password: NEW_PASSWORD }))) as unknown as Reply
    expect(reply).toEqual({ body: { error: 'User account not found.' }, status: 404 })
    expect(state.passwordUpdates).toEqual([])
    expect(row.used_at).toBeNull()
  })

  it('reports a failed lookup without changing anything', async () => {
    const row = token()
    state.profileLookupError = { message: 'db down' }
    const reply = (await resetPassword(request({ token: row.token, password: NEW_PASSWORD }))) as unknown as Reply
    expect(reply).toEqual({ body: { error: 'Failed to verify user account.' }, status: 500 })
    expect(state.passwordUpdates).toEqual([])
  })

  it('still refuses expired and used tokens', async () => {
    const expired = token({ token: 'b'.repeat(64), expires_at: new Date(Date.now() - 1000).toISOString() })
    const used = token({ token: 'c'.repeat(64), used_at: new Date().toISOString() })
    const r1 = (await resetPassword(request({ token: expired.token, password: NEW_PASSWORD }))) as unknown as Reply
    const r2 = (await resetPassword(request({ token: used.token, password: NEW_PASSWORD }))) as unknown as Reply
    expect(r1.status).toBe(400)
    expect(r2.status).toBe(400)
    expect(state.passwordUpdates).toEqual([])
  })
})

describe('reset-password and email confirmation', () => {
  // The reset link was emailed to this address, so using it proves the user
  // owns it, the same proof as our /verify-email link. Before, a user who never
  // clicked the welcome link set a new password and still got "Email not
  // confirmed" at login.
  it('confirms the email of a user who never confirmed it', async () => {
    state.users = state.users.map((u) => (u.id === LATE_USER.id ? { ...u, email_confirmed_at: null } : u))
    const row = token()
    const reply = (await resetPassword(request({ token: row.token, password: NEW_PASSWORD }))) as unknown as Reply
    expect(reply.status).toBe(200)
    expect(state.passwordUpdates).toEqual([{ id: LATE_USER.id, attrs: { password: NEW_PASSWORD, email_confirm: true } }])
  })

  it('changes only the password of a user already confirmed', async () => {
    const row = token()
    await resetPassword(request({ token: row.token, password: NEW_PASSWORD }))
    expect(state.passwordUpdates).toEqual([{ id: LATE_USER.id, attrs: { password: NEW_PASSWORD } }])
  })
})
