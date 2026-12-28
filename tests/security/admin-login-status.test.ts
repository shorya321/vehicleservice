/**
 * The customer/vendor login refused inactive accounts; the admin login checked
 * only the role, so a suspended admin could still sign in.
 */
let profile: { role: string; status: string } = { role: 'admin', status: 'active' }
let signedOut = 0
let authResult: { data: { user: { id: string } | null }; error: { message: string; code: string } | null }

jest.mock('next/navigation', () => ({ redirect: () => {} }))
jest.mock('@/lib/supabase/server-actions', () => ({
  createServerActionClient: async () => {
    const query = { select: () => query, eq: () => query, single: async () => ({ data: profile, error: null }) }
    return {
      auth: {
        signInWithPassword: async () => authResult,
        signOut: async () => {
          signedOut += 1
          return { error: null }
        },
      },
      from: () => query,
    }
  },
}))

import { adminLogin } from '@/app/admin/login/actions'

beforeEach(() => {
  signedOut = 0
  authResult = { data: { user: { id: 'a1' } }, error: null }
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

describe('adminLogin', () => {
  it('signs in an active admin', async () => {
    profile = { role: 'admin', status: 'active' }
    expect(await adminLogin('a@test', 'pw')).toEqual({ success: true })
    expect(signedOut).toBe(0)
  })

  it.each(['suspended', 'inactive'])('refuses a %s admin and signs them out', async (status) => {
    profile = { role: 'admin', status }
    expect(await adminLogin('a@test', 'pw')).toEqual({ error: 'Your account is inactive. Please contact support.' })
    expect(signedOut).toBe(1)
  })

  it.each([
    ['success', () => { profile = { role: 'admin', status: 'active' } }],
    ['wrong password', () => { authResult = { data: { user: null }, error: { message: 'Invalid login credentials', code: 'invalid_credentials' } } }],
    ['no user returned', () => { authResult = { data: { user: null }, error: null } }],
    ['not an admin', () => { profile = { role: 'vendor', status: 'active' } }],
  ])('never logs the email: %s', async (_name, arrange) => {
    arrange()
    await adminLogin('someone@admin.test', 'pw')
    const lines = [...jest.mocked(console.log).mock.calls, ...jest.mocked(console.error).mock.calls]
    expect(JSON.stringify(lines)).not.toContain('someone@admin.test')
    expect(lines.length).toBeGreaterThan(0)
  })
})
