/** Which reset email goes out: branded on the tenant's domain, the platform's everywhere else. */

const mockRpc = jest.fn()
const mockInsert = jest.fn()
const mockName = jest.fn()
const mockBrand = jest.fn()
const mockBranded = jest.fn()
const mockPlatform = jest.fn()

jest.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: mockRpc,
    from: () => ({ insert: mockInsert, select: () => ({ eq: () => ({ maybeSingle: mockName }) }) }),
  }),
}))
jest.mock('@/lib/business/custom-domain-brand', () => ({ findCustomDomainBrand: (h: string) => mockBrand(h) }))
jest.mock('@/lib/business/email/services/business-emails', () => ({ sendBusinessPasswordResetEmail: (d: object) => mockBranded(d) }))
jest.mock('@/lib/email/services/auth-emails', () => ({ sendPasswordResetEmail: (d: object) => mockPlatform(d) }))
jest.mock('@/lib/business/activity/log', () => ({ logBusinessActivity: async () => undefined }))

import { NextRequest } from 'next/server'
import { POST } from '@/app/api/business/auth/forgot-password/route'

const USER = { auth_user_id: 'auth-1', business_account_id: 'biz-1', status: 'active', subdomain: 'acme', custom_domain: 'transfers.acme.test' }
const originalUrl = process.env.NEXT_PUBLIC_SITE_URL

async function ask(host: string): Promise<{ status: number; body: Record<string, string> }> {
  const res = await POST(new NextRequest(`https://${host}/api/business/auth/forgot-password`, {
    method: 'POST', headers: { host }, body: JSON.stringify({ email: 'sam@acme.test' }),
  }))
  return { status: res.status, body: await res.json() }
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_SITE_URL = 'https://platform.test'
  mockRpc.mockReset().mockImplementation(async (fn: string, args: { p_domain?: string }) =>
    fn === 'get_business_user_by_email'
      ? { data: [USER], error: null }
      : { data: args.p_domain === 'transfers.acme.test' ? [{ id: 'biz-1' }] : [], error: null })
  mockInsert.mockReset().mockResolvedValue({ error: null })
  mockName.mockReset().mockResolvedValue({ data: { full_name: 'Sam Lee' }, error: null })
  mockBrand.mockReset().mockImplementation(async (h: string) =>
    h === 'transfers.acme.test' ? { businessId: 'biz-1', name: 'Acme Transfers' } : null)
  mockBranded.mockReset().mockResolvedValue({ success: true })
  mockPlatform.mockReset().mockResolvedValue({ success: true })
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { process.env.NEXT_PUBLIC_SITE_URL = originalUrl; jest.restoreAllMocks() })

it.each(['platform.test', 'acme.platform.test'])('%s: only the platform email, unchanged', async (host) => {
  expect((await ask(host)).status).toBe(200)
  expect(mockBranded).not.toHaveBeenCalled()
  expect(mockPlatform).toHaveBeenCalledTimes(1)
  expect(mockPlatform).toHaveBeenCalledWith({
    email: 'sam@acme.test', name: 'Business User',
    resetUrl: expect.stringMatching(new RegExp(`^https://${host}/business/reset-password\\?token=[0-9a-f]{64}$`)),
  })
})

it('custom domain: one branded email with the person\'s name and the stored token', async () => {
  expect((await ask('transfers.acme.test')).status).toBe(200)
  const token = mockInsert.mock.calls[0][0].token
  expect(mockBranded).toHaveBeenCalledWith({
    businessAccountId: 'biz-1', email: 'sam@acme.test', name: 'Sam Lee', brandName: 'Acme Transfers',
    resetUrl: `https://transfers.acme.test/business/reset-password?token=${token}`,
  })
  expect(mockPlatform).not.toHaveBeenCalled()
})

it.each([
  ['fails', () => mockBranded.mockResolvedValue({ success: false, error: 'x' })],
  ['throws', () => mockBranded.mockRejectedValue(new Error('x'))],
])('branded email %s: the platform email is sent with the same link', async (_n, arrange) => {
  arrange()
  expect((await ask('transfers.acme.test')).status).toBe(200)
  expect(mockPlatform).toHaveBeenCalledTimes(1)
  expect(mockPlatform.mock.calls[0][0].resetUrl).toContain(mockInsert.mock.calls[0][0].token)
})

it('name cannot be read: branded email with no name', async () => {
  mockName.mockRejectedValue(new Error('down'))
  await ask('transfers.acme.test')
  expect(mockBranded).toHaveBeenCalledWith(expect.objectContaining({ name: null }))
})

it("another business's domain: same answer as an unknown address, nothing sent", async () => {
  mockRpc.mockImplementation(async (fn: string) =>
    fn === 'get_business_user_by_email' ? { data: [USER], error: null } : { data: [{ id: 'biz-2' }], error: null })
  expect(await ask('transfers.acme.test')).toEqual({
    status: 200, body: { message: 'If this email is registered, you will receive a password reset link.' },
  })
  expect(mockInsert).not.toHaveBeenCalled()
  expect(mockBranded).not.toHaveBeenCalled()
  expect(mockPlatform).not.toHaveBeenCalled()
})
