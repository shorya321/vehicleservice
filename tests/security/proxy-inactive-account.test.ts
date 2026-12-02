/**
 * profiles.status was only checked by the customer/vendor password login, so a
 * user an admin suspended or deactivated kept full access for as long as their
 * session lived. proxy.ts now reads status alongside role on /admin, /vendor
 * and /account and signs an inactive user out.
 */
import { NextRequest } from 'next/server'

let profile: { role: string; status: string } | null = null
let signedOut = 0

jest.mock('@supabase/ssr', () => ({
  createServerClient: () => {
    const query = {
      select: () => query,
      eq: () => query,
      single: async () => ({ data: profile, error: null }),
      maybeSingle: async () => ({ data: profile, error: null }),
    }
    return {
      auth: {
        getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }),
        signOut: async () => {
          signedOut += 1
          return { error: null }
        },
      },
      from: () => query,
      rpc: async () => ({ data: null, error: null }),
    }
  },
}))

import { proxy } from '@/proxy'

const ORIGIN = 'http://localhost:3001'

async function visit(path: string) {
  const request = new NextRequest(new URL(path, ORIGIN), { headers: { host: 'localhost:3001' } })
  return proxy(request)
}

function redirectPath(res: Response): string | null {
  const location = res.headers.get('location')
  return location ? new URL(location).pathname : null
}

beforeEach(() => {
  profile = null
  signedOut = 0
  process.env.NEXT_PUBLIC_SITE_URL = ORIGIN
})

describe.each([
  ['/admin/dashboard', 'admin', '/admin/login'],
  ['/vendor/dashboard', 'vendor', '/login'],
  ['/account', 'customer', '/login'],
])('%s', (path, role, loginPath) => {
  it('lets an active user through', async () => {
    profile = { role, status: 'active' }
    const res = await visit(path)
    expect(redirectPath(res)).toBeNull()
    expect(signedOut).toBe(0)
  })

  it.each(['suspended', 'inactive'])('signs a %s user out and sends them to sign in', async (status) => {
    profile = { role, status }
    const res = await visit(path)
    expect(redirectPath(res)).toBe(loginPath)
    expect(signedOut).toBe(1)
  })
})
