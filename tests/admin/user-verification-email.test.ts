/**
 * Admin > Users > "Send Verification Email" (row and bulk). Reproduced on
 * 2026-12-03: the action made a token, logged "verification_email_sent" and
 * reported success, but a TODO left the send as a console.log of the link, so
 * no email went out. Registration creates users unconfirmed, so a customer who
 * lost the welcome email stays locked out with "Email not confirmed".
 */

type Row = Record<string, string | boolean | null>

const state = {
  authUserId: 'admin-1' as string | null,
  roles: { 'admin-1': 'admin', 'cust-1': 'customer' } as Record<string, string>,
  profiles: {} as Record<string, Row>,
  tokens: [] as Row[],
  failTokenInsert: false,
  sendResult: { success: true } as { success: boolean; error?: string },
  sent: [] as Array<{ email: string; name: string; verificationUrl: string }>,
  activity: [] as Array<{ userId: string; action: string }>,
}

let nextTokenId = 0

function table(name: string) {
  let op: 'select' | 'insert' | 'delete' | 'update' = 'select'
  let payload: Row = {}
  const filters: Array<(r: Row) => boolean> = []
  const source = (): Row[] => {
    if (name === 'email_verification_tokens') return state.tokens
    if (name === 'profiles') {
      return Object.entries(state.profiles).map(([id, p]) => ({ id, role: state.roles[id] ?? null, ...p }))
        .concat(Object.keys(state.roles).filter((id) => !state.profiles[id]).map((id) => ({ id, role: state.roles[id] })))
    }
    return []
  }
  const run = (): { data: unknown; error: unknown } => {
    if (op === 'insert') {
      if (state.failTokenInsert) return { data: null, error: { message: 'insert failed' } }
      const row = { id: `tok-${++nextTokenId}`, used_at: null, ...payload }
      state.tokens.push(row)
      return { data: row, error: null }
    }
    const rows = source().filter((r) => filters.every((f) => f(r)))
    if (op === 'delete') {
      state.tokens = state.tokens.filter((r) => !rows.includes(r))
      return { data: null, error: null }
    }
    if (op === 'update') {
      rows.forEach((r) => Object.assign(r, payload))
      return { data: null, error: null }
    }
    return { data: rows, error: null }
  }
  const builder = {
    select: () => builder,
    insert: (row: Row) => ((op = 'insert'), (payload = row), builder),
    delete: () => ((op = 'delete'), builder),
    update: (row: Row) => ((op = 'update'), (payload = row), builder),
    eq: (col: string, v: unknown) => (filters.push((r) => r[col] === v), builder),
    neq: (col: string, v: unknown) => (filters.push((r) => r[col] !== v), builder),
    is: (col: string, v: unknown) => (filters.push((r) => (r[col] ?? null) === v), builder),
    single: async () => {
      const { data, error } = run()
      if (error) return { data: null, error }
      const row = Array.isArray(data) ? data[0] : data
      return row ? { data: row, error: null } : { data: null, error: { code: 'PGRST116', message: 'no rows' } }
    },
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(run()).then(resolve),
  }
  return builder
}

const client = {
  auth: { getUser: async () => ({ data: { user: state.authUserId ? { id: state.authUserId } : null } }) },
  from: table,
}

jest.mock('next/cache', () => ({ revalidatePath: () => {} }))
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => client }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => client }))
jest.mock('@/lib/email/config', () => ({ getAppUrl: () => 'https://app.test' }))
jest.mock('@/lib/email/services/auth-emails', () => ({
  sendVerificationEmail: async (data: { email: string; name: string; verificationUrl: string }) => {
    state.sent.push(data)
    return state.sendResult
  },
}))
jest.mock('@/app/admin/(shell)/users/actions/user-activity.actions', () => ({
  logUserActivity: async (userId: string, action: string) => {
    state.activity.push({ userId, action })
  },
}))

import {
  bulkSendVerificationEmails,
  sendVerificationEmail,
} from '@/app/admin/(shell)/users/actions/user-auth.actions'

const USER = '11111111-1111-4111-8111-111111111111'
const USER_2 = '22222222-2222-4222-8222-222222222222'
const VERIFIED = '33333333-3333-4333-8333-333333333333'

beforeEach(() => {
  state.authUserId = 'admin-1'
  state.failTokenInsert = false
  state.sendResult = { success: true }
  state.sent = []
  state.activity = []
  state.profiles = {
    [USER]: { email: 'one@test.dev', full_name: 'User One', email_verified: false },
    [USER_2]: { email: 'two@test.dev', full_name: null, email_verified: false },
    [VERIFIED]: { email: 'done@test.dev', full_name: 'Done', email_verified: true },
  }
  // An earlier, still valid link (for example the registration welcome email).
  state.tokens = [{ id: 'old', user_id: USER, token: 'old-token', expires_at: '2999-01-01T00:00:00.000Z', used_at: null }]
  jest.spyOn(console, 'error').mockImplementation(() => {})
  jest.spyOn(console, 'log').mockImplementation(() => {})
})

const liveTokens = (userId: string) =>
  state.tokens.filter((t) => t.user_id === userId && t.used_at === null && String(t.expires_at) > new Date().toISOString())

describe('sendVerificationEmail', () => {
  it('sends the email with a link to the token it stored', async () => {
    expect(await sendVerificationEmail(USER)).toEqual({})
    expect(state.sent).toHaveLength(1)
    const [mail] = state.sent
    expect(mail.email).toBe('one@test.dev')
    expect(mail.name).toBe('User One')
    const newest = state.tokens[state.tokens.length - 1]
    expect(mail.verificationUrl).toBe(`https://app.test/verify-email?token=${newest.token}`)
  })

  it('leaves only the newest link working', async () => {
    await sendVerificationEmail(USER)
    const live = liveTokens(USER)
    expect(live).toHaveLength(1)
    expect(live[0].id).not.toBe('old')
  })

  it('logs the activity only after the email was sent', async () => {
    await sendVerificationEmail(USER)
    expect(state.activity).toEqual([{ userId: USER, action: 'verification_email_sent' }])
  })

  it('falls back to a greeting name when the profile has none', async () => {
    await sendVerificationEmail(USER_2)
    expect(state.sent[0].name).toBe('there')
  })

  it('reports a failed send, removes the unsent link, keeps the old one and logs nothing', async () => {
    state.sendResult = { success: false, error: 'API key is invalid' }
    const result = await sendVerificationEmail(USER)
    expect(result.error).toBe('Could not send the verification email. Please try again.')
    expect(state.tokens.map((t) => t.id)).toEqual(['old'])
    expect(liveTokens(USER)).toHaveLength(1)
    expect(state.activity).toEqual([])
  })

  it('never writes the link to the server log', async () => {
    const log = jest.spyOn(console, 'log')
    expect(await sendVerificationEmail(USER)).toEqual({})
    expect(state.sent).toHaveLength(1)
    expect(log).not.toHaveBeenCalled()
  })

  it('refuses an already verified user without sending', async () => {
    expect(await sendVerificationEmail(VERIFIED)).toEqual({ error: 'User is already verified' })
    expect(state.sent).toEqual([])
  })

  it('refuses a non-admin and a signed-out caller', async () => {
    state.authUserId = 'cust-1'
    expect(await sendVerificationEmail(USER)).toEqual({ error: 'Only admins can send verification emails' })
    state.authUserId = null
    expect(await sendVerificationEmail(USER)).toEqual({ error: 'Unauthorized' })
    expect(state.sent).toEqual([])
  })

  it('rejects a malformed id', async () => {
    expect(await sendVerificationEmail('nope')).toEqual({ error: 'Invalid user' })
  })

  it('does not send when the link cannot be stored', async () => {
    state.failTokenInsert = true
    expect(await sendVerificationEmail(USER)).toEqual({ error: 'Failed to create verification token' })
    expect(state.sent).toEqual([])
  })
})

describe('bulkSendVerificationEmails', () => {
  it('counts sent and already verified users', async () => {
    expect(await bulkSendVerificationEmails([USER, USER_2, VERIFIED])).toEqual({ sent: 2, skipped: 1, failed: 0 })
    expect(state.sent.map((m) => m.email)).toEqual(['one@test.dev', 'two@test.dev'])
  })

  it('returns an error when every send fails', async () => {
    state.sendResult = { success: false, error: 'down' }
    const result = await bulkSendVerificationEmails([USER, USER_2])
    expect(result.error).toContain('Could not send')
    expect(result.sent).toBe(0)
    expect(result.failed).toBe(2)
  })

  it('treats a selection of only verified users as nothing to do, not an error', async () => {
    expect(await bulkSendVerificationEmails([VERIFIED])).toEqual({ sent: 0, skipped: 1, failed: 0 })
  })

  it('rejects an empty or malformed selection', async () => {
    expect(await bulkSendVerificationEmails([])).toEqual({ error: 'No users selected' })
    expect(await bulkSendVerificationEmails(['nope'])).toEqual({ error: 'Invalid user selection' })
  })

  it('refuses a non-admin', async () => {
    state.authUserId = 'cust-1'
    expect(await bulkSendVerificationEmails([USER])).toEqual({ error: 'Only admins can send verification emails' })
    expect(state.sent).toEqual([])
  })
})

import { verificationSummary } from '@/app/admin/(shell)/users/components/verification-summary'

describe('verificationSummary', () => {
  it('reports what happened to every selected user', () => {
    expect(verificationSummary(1, 0, 0)).toBe('Verification email sent to 1 user.')
    expect(verificationSummary(2, 1, 0)).toBe('Verification email sent to 2 users. 1 already verified, skipped.')
    expect(verificationSummary(1, 0, 2)).toBe('Verification email sent to 1 user. 2 could not be sent, try again.')
  })

  it('says so when nobody needed an email', () => {
    expect(verificationSummary(0, 1, 0)).toBe('The selected user is already verified.')
    expect(verificationSummary(0, 3, 0)).toBe('All selected users are already verified.')
  })
})
