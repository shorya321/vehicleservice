/** Wallet PDFs carry the tenant's logo and name only when downloaded from its own domain. */

import React from 'react'

// Jest compiles JSX the classic way, so the PDF files need React in scope.
Object.assign(globalThis, { React })

const mockGenerate = jest.fn(async (_element: { props: Record<string, any> }) => Buffer.from('pdf'))
const mockBrand = jest.fn()
const mockLogo = jest.fn()
const LOGO = { data: Buffer.from('x'), format: 'png' as const }
const TX = {
  id: '12345678-0000', business_account_id: 'biz-1', transaction_type: 'credit_added', amount: 40, balance_after: 40,
  created_at: '2026-12-02T08:00:00.000Z', currency: 'AED', description: null, stripe_payment_intent_id: null, reference_id: null,
}

// ES module only, which Jest cannot load. The real PDFs are not drawn here, only their inputs.
jest.mock('@formepdf/react', () => new Proxy({}, { get: (_t, name) => String(name) }))
jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@/lib/pdf/utils/pdf-generator', () => ({
  generatePDFBuffer: (e: { props: Record<string, any> }) => mockGenerate(e),
  getPDFDownloadHeaders: () => ({}),
}))
jest.mock('@/lib/business/custom-domain-brand', () => ({ findCustomDomainBrand: (h: string | null) => mockBrand(h) }))
jest.mock('@/lib/business/quotations/brand-logo', () => ({
  ...jest.requireActual('@/lib/business/quotations/brand-logo'),
  resolveBrandLogo: (u: string | null) => mockLogo(u),
}))
jest.mock('@/lib/business/activity/log', () => ({ activityLogger: () => async () => undefined }))
jest.mock('next/server', () => ({ ...jest.requireActual('next/server'), after: () => undefined }))
jest.mock('@/lib/business/api-utils', () => ({
  ...jest.requireActual('@/lib/business/api-utils'),
  requireBusinessOwner: (h: (r: Request, u: object, c: object) => Promise<Response>) => (r: Request, c: object) =>
    h(r, { businessAccountId: 'biz-1' }, c),
}))
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => {
      const list = table === 'wallet_transactions' ? [TX] : []
      const one = table === 'wallet_transactions' ? TX : { id: 'biz-1', business_name: 'Acme Hotel Group', currency: 'AED', theme_config: null }
      const q: Record<string, any> = {}
      for (const step of ['select', 'eq', 'gte', 'lt', 'order', 'range', 'limit']) q[step] = () => q
      q.single = async () => ({ data: one, error: null })
      q.then = (done: (v: unknown) => unknown) => Promise.resolve({ data: list, error: null }).then(done)
      return q
    },
  }),
}))

import { GET as statement } from '@/app/api/business/wallet/statements/[year]/[month]/route'
import { GET as invoice } from '@/app/api/business/wallet/transactions/[id]/invoice/route'
import { TransactionInvoicePDF } from '@/lib/pdf/generators/transaction-invoice'
import { MonthlyStatementPDF } from '@/lib/pdf/generators/monthly-statement'

type Handler = (r: Request, c: object) => Promise<Response>
const CASES: [string, unknown, object, (data: any) => any][] = [
  ['invoice', invoice, { id: TX.id }, TransactionInvoicePDF],
  ['statement', statement, { year: '2026', month: '12' }, MonthlyStatementPDF],
]
async function download(handler: unknown, params: object): Promise<Record<string, any>> {
  mockGenerate.mockClear()
  const res = await (handler as Handler)(new Request('https://x.test', { headers: { host: 'x.test' } }), { params: Promise.resolve(params) })
  expect(res.status).toBe(200)
  return mockGenerate.mock.calls[0][0].props
}
const brand = (businessId: string) => ({ businessId, name: 'Acme Transfers', logoUrl: 'https://cdn.test/l.png', faviconUrl: null, primaryColor: '#123456' })

beforeEach(() => {
  mockBrand.mockReset().mockResolvedValue(null)
  mockLogo.mockReset().mockResolvedValue(LOGO)
})

describe.each(CASES)('%s', (_name, handler, params, Pdf) => {
  it('platform domain: no logo and the footer it had before', async () => {
    const data = await download(handler, params)
    expect(mockLogo).not.toHaveBeenCalled()
    const doc = Pdf(data)
    expect(doc.props.footerText).toMatch(/ \| Vehicle Service$/)
    expect(JSON.stringify(doc)).not.toContain('Acme Transfers')
  })

  it('own custom domain: tenant logo and name', async () => {
    mockBrand.mockResolvedValue(brand('biz-1'))
    const data = await download(handler, params)
    expect(mockLogo).toHaveBeenCalledWith('https://cdn.test/l.png')
    expect(data.logo).toBe(LOGO)
    const doc = Pdf(data)
    expect(doc.props.footerText).toMatch(/ \| Acme Transfers$/)
    expect(JSON.stringify(doc)).not.toContain('Vehicle Service')
  })

  it("someone else's custom domain: never their brand", async () => {
    mockBrand.mockResolvedValue(brand('biz-2'))
    const data = await download(handler, params)
    expect(mockLogo).not.toHaveBeenCalled()
    expect(Pdf(data).props.footerText).toMatch(/ \| Vehicle Service$/)
  })

  it('logo that cannot be drawn: still a PDF, with the name', async () => {
    mockBrand.mockResolvedValue(brand('biz-1'))
    mockLogo.mockResolvedValue(null)
    expect(Pdf(await download(handler, params)).props.footerText).toMatch(/ \| Acme Transfers$/)
  })
})
