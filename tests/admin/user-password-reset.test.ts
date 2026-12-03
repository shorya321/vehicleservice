/**
 * Admin > Users > "Send Password Reset" (row and bulk). Proven on 2026-12-03:
 * the actions used Supabase's own recovery email with
 * `${NEXT_PUBLIC_APP_URL}/reset-password`. That variable is unset, so Supabase
 * fell back to its Site URL (http://localhost:3000); with it set, the link
 * still failed because /reset-password only accepts our own ?token= links and
 * sent the user to "link expired". The admin saw no message either way, and
 * the row action had no admin check.
 *
 * Both now send the same email as the public "Forgot password": our own
 * one-hour token in password_reset_tokens, through our mailer.
 */

type Row = Record<string, string | boolean | null>

const state = {
  admin: true,
  authUserId: 'admin-1' as string | null,
  roles: { 'admin-1': 'admin', 'cust-1': 'customer' } as Record<string, string>,
  profiles: [] as Row[],
  tokens: [] as Row[],
  failTokenInsert: false,
  sendResult: { success: true } as { success: boolean; error?: string },
  sent: [] as Array<{ email: string; name: string; resetUrl: string }>,
  activity: [] as Array<{ userId: string; action: string }>,
}

let nextId = 0

function table(name: string) {
  let op: 'select' | 'insert' | 'delete' = 'select'
  let payload: Row = {}
  const filters: Array<(r: Row) => boolean> = []
  const source = (): Row[] => {
    if (name === 'password_reset_tokens') return state.tokens
    if (name === 'profiles') {
      return [...state.profiles, ...Object.entries(state.roles).map(([id, role]) => ({ id, role }))]
    }
    return []
  }
  const run = (): { data: unknown; error: unknown } => {
    if (op === 'insert') {
      if (state.failTokenInsert) return { data: null, error: { message: 'insert failed' } }
      const row = { id: `tok-${++nextId}`, used_at: null, ...payload }
      state.tokens.push(row)
      return { data: row, error: null }
    }
    const rows = source().filter((r) => filters.every((f) => f(r)))
    if (op === 'delete') {
      state.tokens = state.tokens.filter((r) => !rows.includes(r))
      return { data: null, error: null }
    }
    return { data: rows, error: null }
  }
  const one = async () => {
    const { data, error } = run()
    if (error) return { data: null, error }
    const row = Array.isArray(data) ? data[0] : data
    return { data: row ?? null, error: null }
  }
  const builder = {
    select: () => builder,
    insert: (row: Row) => ((op = 'insert'), (payload = row), builder),
    delete: () => ((op = 'delete'), builder),
    eq: (col: string, v: unknown) => (filters.push((r) => r[col] === v), builder),
    in: (col: string, v: unknown[]) => (filters.push((r) => v.includes(r[col])), builder),
    single: one,
    maybeSingle: one,
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(run()).then(resolve),
  }
  return builder
}

const client = {
  auth: {
    getUser: async () => ({ data: { user: state.authUserId ? { id: state.authUserId } : null } }),
    resetPasswordForEmail: async () => {
      throw new Error('Supabase recovery email must not be used')
    },
  },
  from: table,
}

jest.mock('next/cache', () => ({ revalidatePath: () => {} }))
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => client }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => client }))
jest.mock('@/lib/auth/admin-action', () => ({
  requireAdminAction: async () => (state.admin ? { userId: 'admin-1' } : { error: 'Only admins can do that.' }),
}))
jest.mock('@/lib/email/config', () => ({ getAppUrl: () => 'https://app.test' }))
jest.mock('@/lib/email/services/auth-emails', () => ({
  sendPasswordResetEmail: async (data: { email: string; name: string; resetUrl: string }) => {
    state.sent.push(data)
    return state.sendResult
  },
  sendVerificationEmail: async () => ({ success: true }),
}))
jest.mock('@/app/admin/(shell)/users/actions/user-activity.actions', () => ({
  logUserActivity: async (userId: string, action: string) => {
    state.activity.push({ userId, action })
  },
}))

import { bulkSendPasswordReset, sendPasswordResetEmail } from '@/app/admin/(shell)/users/actions/user-auth.actions'

const USER = '11111111-1111-4111-8111-111111111111'
const USER_2 = '22222222-2222-4222-8222-222222222222'

beforeEach(() => {
  state.admin = true
  state.authUserId = 'admin-1'
  state.failTokenInsert = false
  state.sendResult = { success: true }
  state.sent = []
  state.activity = []
  state.tokens = []
  state.profiles = [
    { id: USER, email: 'one@test.dev', full_name: 'User One' },
    { id: USER_2, email: 'two@test.dev', full_name: null },
  ]
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

describe('sendPasswordResetEmail (row)', () => {
  it('sends our own reset email with a /reset-password?token= link it stored', async () => {
    expect(await sendPasswordResetEmail('one@test.dev')).toEqual({ success: true })
    expect(state.sent).toHaveLength(1)
    const [mail] = state.sent
    expect(mail.email).toBe('one@test.dev')
    expect(mail.name).toBe('User One')
    const [token] = state.tokens
    expect(mail.resetUrl).toBe(`https://app.test/reset-password?token=${token.token}`)
  })

  it('stores the token the way /api/auth/reset-password reads it', async () => {
    await sendPasswordResetEmail('one@test.dev')
    const [token] = state.tokens
    expect(token.email).toBe('one@test.dev')
    expect(token.domain).toBe('app.test')
    expect(token.business_account_id ?? null).toBeNull()
    const ttl = new Date(String(token.expires_at)).getTime() - Date.now()
    expect(ttl).toBeGreaterThan(59 * 60 * 1000)
    expect(ttl).toBeLessThanOrEqual(60 * 60 * 1000)
  })

  it('records the request in the activity log', async () => {
    await sendPasswordResetEmail('one@test.dev')
    expect(state.activity).toEqual([{ userId: USER, action: 'password_reset' }])
  })

  it('falls back to a greeting name', async () => {
    await sendPasswordResetEmail('two@test.dev')
    expect(state.sent[0].name).toBe('there')
  })

  it('reports a failed send and removes the unsent token', async () => {
    state.sendResult = { success: false, error: 'down' }
    expect(await sendPasswordResetEmail('one@test.dev')).toEqual({
      error: 'Could not send the password reset email. Please try again.',
    })
    expect(state.tokens).toEqual([])
    expect(state.activity).toEqual([])
  })

  it('does not send when the token cannot be stored', async () => {
    state.failTokenInsert = true
    expect(await sendPasswordResetEmail('one@test.dev')).toEqual({
      error: 'Could not send the password reset email. Please try again.',
    })
    expect(state.sent).toEqual([])
  })

  it('refuses a non-admin', async () => {
    state.admin = false
    expect(await sendPasswordResetEmail('one@test.dev')).toEqual({ error: 'Only admins can do that.' })
    expect(state.sent).toEqual([])
  })

  it('refuses an address that is not a user', async () => {
    expect(await sendPasswordResetEmail('stranger@test.dev')).toEqual({ error: 'User not found' })
    expect(await sendPasswordResetEmail('not-an-email')).toEqual({ error: 'Invalid email address' })
    expect(state.sent).toEqual([])
  })
})

describe('bulkSendPasswordReset', () => {
  it('sends to every selected user and counts them', async () => {
    expect(await bulkSendPasswordReset([USER, USER_2])).toEqual({ sent: 2, failed: 0 })
    expect(state.sent.map((m) => m.email)).toEqual(['one@test.dev', 'two@test.dev'])
    expect(state.activity.map((a) => a.action)).toEqual(['password_reset_sent_bulk', 'password_reset_sent_bulk'])
  })

  it('returns an error when every send fails', async () => {
    state.sendResult = { success: false, error: 'down' }
    const result = await bulkSendPasswordReset([USER, USER_2])
    expect(result.error).toContain('Could not send')
    expect(result).toMatchObject({ sent: 0, failed: 2 })
    expect(state.tokens).toEqual([])
  })

  it('rejects an empty or malformed selection', async () => {
    expect(await bulkSendPasswordReset([])).toEqual({ error: 'No users selected' })
    expect(await bulkSendPasswordReset(['nope'])).toEqual({ error: 'Invalid user selection' })
  })

  it('refuses a non-admin', async () => {
    state.authUserId = 'cust-1'
    expect(await bulkSendPasswordReset([USER])).toEqual({ error: 'Only admins can send password resets' })
    expect(state.sent).toEqual([])
  })
})

import { passwordResetSummary } from '@/app/admin/(shell)/users/components/verification-summary'

describe('passwordResetSummary', () => {
  it('reports sent and failed counts', () => {
    expect(passwordResetSummary(1, 0)).toBe('Password reset email sent to 1 user.')
    expect(passwordResetSummary(2, 1)).toBe('Password reset email sent to 2 users. 1 could not be sent, try again.')
  })
})
