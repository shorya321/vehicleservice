/** Browser tab on a tenant's custom domain, and the platform's own tab staying as it was. */

const mockBrand = jest.fn()
let mockHost = 'platform.test'

jest.mock('@/app/business/globals.css', () => ({}))
jest.mock('next/headers', () => ({ headers: async () => new Headers({ host: mockHost }) }))
jest.mock('@/lib/business/custom-domain-brand', () => ({
  ...jest.requireActual('@/lib/business/custom-domain-brand'),
  getRequestBrand: () => mockBrand(),
}))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }))
jest.mock('@/lib/supabase/server', () => ({ createClient: async () => ({}) }))
jest.mock('@/app/business/login/components/login-page-content', () => ({ LoginPageContent: () => null }))

import { generateMetadata as layoutMetadata } from '@/app/business/layout'
import { generateMetadata as loginMetadata } from '@/app/business/login/page'

const BRAND = { businessId: 'b', name: 'Acme Transfers', logoUrl: null, faviconUrl: null, primaryColor: '#123456' }
const originalUrl = process.env.NEXT_PUBLIC_SITE_URL
beforeEach(() => {
  process.env.NEXT_PUBLIC_SITE_URL = 'https://platform.test'
  mockBrand.mockReset().mockResolvedValue(null)
  mockHost = 'platform.test'
})
afterAll(() => {
  process.env.NEXT_PUBLIC_SITE_URL = originalUrl
})

const PLATFORM_ICONS = {
  icon: [
    { url: '/brand/favicon-32.png', sizes: '32x32', type: 'image/png' },
    { url: '/brand/icon-192.png', sizes: '192x192', type: 'image/png' },
  ],
  apple: '/brand/apple-touch-icon.png',
}
const NOINDEX = { index: false, follow: false }

it('platform domain: exactly the metadata it had before', async () => {
  expect(await layoutMetadata()).toEqual({ icons: PLATFORM_ICONS, robots: NOINDEX })
  expect(await loginMetadata()).toEqual({
    title: 'Business Login | Vehicle Transfer Service',
    description: 'Sign in to your business account',
  })
})

it('unverified domain or failed lookup: exactly the metadata it had before', async () => {
  mockHost = 'unknown.test'
  expect(await layoutMetadata()).toEqual({ icons: null, robots: NOINDEX })
  mockBrand.mockRejectedValue(new Error('down'))
  expect(await layoutMetadata()).toEqual({ icons: null, robots: NOINDEX })
})

it('custom domain: the tenant name, its icon, still hidden from search', async () => {
  mockHost = 'transfers.acme.test'
  mockBrand.mockResolvedValue(BRAND)
  const meta = await layoutMetadata()
  expect(meta.title).toEqual({ template: '%s | Acme Transfers', default: 'Acme Transfers' })
  expect(meta.openGraph).toMatchObject({ siteName: 'Acme Transfers' })
  expect(meta.robots).toEqual(NOINDEX)
  expect(JSON.stringify(meta.icons)).toContain('data:image/svg+xml')
  expect((await loginMetadata()).title).toBe('Business Login')
})
