/**
 * The customer/vendor login refused inactive accounts; the admin login checked
 * only the role, so a suspended admin could still sign in.
 */
let profile: { role: string; status: string } = { role: 'admin', status: 'active' }
let signedOut = 0

jest.mock('next/navigation', () => ({ redirect: () => {} }))
jest.mock('@/lib/supabase/server-actions', () => ({
  createServerActionClient: async () => {
    const query = { select: () => query, eq: () => query, single: async () => ({ data: profile, error: null }) }
    return {
      auth: {
        signInWithPassword: async () => ({ data: { user: { id: 'a1' } }, error: null }),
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
})
