/**
 * The business forgot-password answer must be the same for every address, or anyone can
 * learn which emails are registered. The email itself must never reach the server log.
 */

const mockRpc = jest.fn()
const mockInsert = jest.fn()
const mockPlatform = jest.fn()

jest.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ rpc: mockRpc, from: () => ({ insert: mockInsert }) }),
}))
jest.mock('@/lib/business/auth/custom-domain-reset-email', () => ({ sendCustomDomainResetEmail: async () => null }))
jest.mock('@/lib/email/services/auth-emails', () => ({ sendPasswordResetEmail: (d: object) => mockPlatform(d) }))
jest.mock('@/lib/business/activity/log', () => ({ logBusinessActivity: async () => undefined }))

import { NextRequest } from 'next/server'
import { POST } from '@/app/api/business/auth/forgot-password/route'

const EMAIL = 'sam@acme.test'
const GENERIC = { message: 'If this email is registered, you will receive a password reset link.' }
const originalUrl = process.env.NEXT_PUBLIC_SITE_URL
let logged: string

function registeredAs(status: string | null): void {
  mockRpc.mockImplementation(async (fn: string) =>
    fn === 'get_business_user_by_email' && status
      ? { data: [{ auth_user_id: 'auth-1', business_account_id: 'biz-1', status, subdomain: 'acme', custom_domain: null }], error: null }
      : { data: [], error: null })
}

async function post(body: string, host = 'platform.test'): Promise<{ status: number; body: Record<string, string> }> {
  const res = await POST(new NextRequest(`https://${host}/api/business/auth/forgot-password`, {
    method: 'POST', headers: { host }, body,
  }))
  return { status: res.status, body: await res.json() }
}
const ask = (host?: string) => post(JSON.stringify({ email: EMAIL }), host)

beforeEach(() => {
  process.env.NEXT_PUBLIC_SITE_URL = 'https://platform.test'
  logged = ''
  mockInsert.mockReset().mockResolvedValue({ error: null })
  mockPlatform.mockReset().mockResolvedValue({ success: true, emailId: 'e-1' })
  for (const level of ['log', 'warn', 'error'] as const) {
    jest.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      logged += args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ') + '\n'
    })
  }
})
afterEach(() => { process.env.NEXT_PUBLIC_SITE_URL = originalUrl; jest.restoreAllMocks() })

describe('same answer for every address', () => {
  it.each(['pending', 'suspended', 'inactive', 'rejected'])('%s business: generic answer, nothing sent', async (status) => {
    registeredAs(status)
    expect(await ask()).toEqual({ status: 200, body: GENERIC })
    expect(mockInsert).not.toHaveBeenCalled()
    expect(mockPlatform).not.toHaveBeenCalled()
  })

  it("active business on another tenant's address: generic answer, nothing sent", async () => {
    registeredAs('active')
    expect(await ask('other.platform.test')).toEqual({ status: 200, body: GENERIC })
    expect(mockInsert).not.toHaveBeenCalled()
    expect(mockPlatform).not.toHaveBeenCalled()
  })

  it('unknown address: generic answer, nothing sent', async () => {
    registeredAs(null)
    expect(await ask()).toEqual({ status: 200, body: GENERIC })
    expect(mockPlatform).not.toHaveBeenCalled()
  })

  it('active business: generic answer, one token and one email', async () => {
    registeredAs('active')
    expect(await ask()).toEqual({ status: 200, body: GENERIC })
    expect(mockInsert).toHaveBeenCalledTimes(1)
    expect(mockPlatform).toHaveBeenCalledTimes(1)
  })
})

describe('server log', () => {
  it.each(['active', 'suspended', null])('never holds the email (%s)', async (status) => {
    registeredAs(status)
    await ask()
    expect(logged).not.toContain(EMAIL)
  })

  it('still says why a request was refused, by business id', async () => {
    registeredAs('suspended')
    await ask()
    expect(logged).toContain('suspended')
    expect(logged).toContain('biz-1')
  })

  it('never holds text a caller made up', async () => {
    registeredAs(null)
    expect((await post(JSON.stringify({ email: 'x\nFORGED line' }))).status).toBe(400)
    expect(logged).not.toContain('FORGED')
  })
})

it.each([['not JSON', EMAIL], ['null', 'null'], ['no email', '{}']])('%s body: 400 and not logged', async (_n, body) => {
  registeredAs(null)
  expect((await post(body)).status).toBe(400)
  expect(logged).not.toContain(EMAIL)
})
