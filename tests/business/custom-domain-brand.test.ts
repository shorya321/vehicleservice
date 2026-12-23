/**
 * The one gate behind custom-domain branding. Everything that shows a tenant's name on
 * its own domain asks this function first, so "the platform's own domain never changes"
 * is proved here once.
 */

const mockRpc = jest.fn()
const mockFavicon = jest.fn()

jest.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: mockRpc,
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mockFavicon }) }) }),
  }),
}))

import { findCustomDomainBrand } from '@/lib/business/custom-domain-brand'

const ROW = {
  id: 'biz-1',
  business_name: 'Acme Hotel Group',
  brand_name: 'Acme Transfers',
  logo_url: 'https://cdn.test/logo.png',
  theme_config: { accent: { primary: '#123456' } },
  subdomain: 'acme',
  custom_domain: 'transfers.acme.test',
}
const originalUrl = process.env.NEXT_PUBLIC_SITE_URL

beforeEach(() => {
  process.env.NEXT_PUBLIC_SITE_URL = 'https://platform.test'
  mockRpc.mockReset().mockResolvedValue({ data: [ROW], error: null })
  mockFavicon.mockReset().mockResolvedValue({ data: { favicon_url: null }, error: null })
  jest.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  process.env.NEXT_PUBLIC_SITE_URL = originalUrl
  jest.restoreAllMocks()
})

it.each(['platform.test', 'platform.test:3001', 'PLATFORM.test', '', null])(
  'never brands the platform address %p, and never even looks it up',
  async (host) => {
    expect(await findCustomDomainBrand(host)).toBeNull()
    expect(mockRpc).not.toHaveBeenCalled()
  }
)

it('returns the tenant that owns a verified custom domain', async () => {
  mockFavicon.mockResolvedValue({ data: { favicon_url: 'https://cdn.test/f.png' }, error: null })
  expect(await findCustomDomainBrand('transfers.acme.test')).toEqual({
    businessId: 'biz-1',
    name: 'Acme Transfers',
    logoUrl: 'https://cdn.test/logo.png',
    faviconUrl: 'https://cdn.test/f.png',
    primaryColor: '#123456',
  })
})

it('ignores the port and letter case of the address', async () => {
  await findCustomDomainBrand('Transfers.ACME.test:3001')
  expect(mockRpc).toHaveBeenCalledWith('get_business_by_custom_domain', { p_domain: 'transfers.acme.test' })
})

it('is not branded when no verified business owns the address', async () => {
  mockRpc.mockResolvedValue({ data: [], error: null })
  expect(await findCustomDomainBrand('acme.platform.test')).toBeNull()
})

it('is not branded when the lookup errors or throws', async () => {
  mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'down' } })
  expect(await findCustomDomainBrand('transfers.acme.test')).toBeNull()
  mockRpc.mockRejectedValueOnce(new Error('network'))
  expect(await findCustomDomainBrand('transfers.acme.test')).toBeNull()
})

it('uses the business name when the brand name is blank', async () => {
  mockRpc.mockResolvedValue({ data: [{ ...ROW, brand_name: '  ' }], error: null })
  expect((await findCustomDomainBrand('transfers.acme.test'))?.name).toBe('Acme Hotel Group')
})

it('keeps the brand when only the tab icon cannot be read', async () => {
  mockFavicon.mockRejectedValue(new Error('network'))
  const brand = await findCustomDomainBrand('transfers.acme.test')
  expect(brand).toMatchObject({ name: 'Acme Transfers', faviconUrl: null })
})

it('survives a broken theme', async () => {
  mockRpc.mockResolvedValue({ data: [{ ...ROW, theme_config: null, logo_url: null }], error: null })
  const brand = await findCustomDomainBrand('transfers.acme.test')
  expect(brand?.logoUrl).toBeNull()
  expect(brand?.primaryColor).toMatch(/^#[0-9a-f]{6}$/i)
})
