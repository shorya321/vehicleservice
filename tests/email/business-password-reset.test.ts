/** The branded reset email as a recipient gets it: tenant name throughout, no platform name. */

import { jsx } from 'react/jsx-runtime'
import { render } from '@react-email/render'
import { runWithBrand } from '@/lib/email/brand/brand-store.server'
import { buildBusinessBrand } from '@/lib/email/transport/business-brand'
import BusinessPasswordResetEmail from '@/lib/business/email/templates/password-reset'

const brand = buildBusinessBrand({
  business_name: 'Acme Hotel Group', brand_name: 'Acme Transfers', logo_url: null, business_email: 'help@acme.test',
  address: '1 Marina Walk, Dubai', subdomain: 'acme', custom_domain: 'transfers.acme.test', custom_domain_verified: true,
})
const resetUrl = 'https://transfers.acme.test/business/reset-password?token=abc'
const html = (name: string | null) =>
  runWithBrand(brand, () => render(jsx(BusinessPasswordResetEmail, { name, resetUrl }), { plainText: false }))

it('names the tenant and the person, links to the tenant domain, and never names the platform', async () => {
  const body = await html('Sam Lee')
  expect(body).toContain('Acme Transfers')
  expect(body).toMatch(/Hi (<!-- -->)?Sam Lee/)
  expect(body).toContain(resetUrl)
  expect(body).not.toMatch(/infinia/i)
  expect(body).not.toMatch(/[\u2013\u2014\u2026]/)
})

it('greets without a name when there is none', async () => {
  const body = await html(null)
  expect(body).toContain('Hello,')
  expect(body).not.toContain('null')
})
