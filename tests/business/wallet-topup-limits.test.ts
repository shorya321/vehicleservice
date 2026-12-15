/**
 * Every way to top up the wallet takes the same amounts, and the window shows that range.
 *
 * They used to disagree: the window offered AED 40 to 40,000, the new card and checkout
 * routes took 10 to 10,000, and the saved card route took any positive amount.
 */

import fs from 'fs'
import path from 'path'

const mockIntentCreate = jest.fn()
const mockSessionCreate = jest.fn()

jest.mock('server-only', () => ({}), { virtual: true })

jest.mock('stripe', () => {
  class StripeError extends Error {}
  class StripeCardError extends StripeError {}
  const Stripe = jest.fn(() => ({
    paymentIntents: { create: mockIntentCreate },
    checkout: { sessions: { create: mockSessionCreate } },
  }))
  return { __esModule: true, default: Object.assign(Stripe, { errors: { StripeError, StripeCardError } }) }
})

jest.mock('@/lib/business/api-utils', () => ({
  ...jest.requireActual('@/lib/business/api-utils'),
  requireBusinessOwner:
    (handler: (request: Request, user: object) => Promise<Response>) =>
    (request: Request) =>
      handler(request, { businessAccountId: 'acc-1', businessId: 'member-1' }),
}))

jest.mock('@/lib/stripe/business-customer', () => ({
  getOrCreateBusinessStripeCustomer: jest.fn().mockResolvedValue('cus_1'),
  formatBusinessDetails: jest.fn(),
}))

const ROWS: Record<string, object> = {
  business_accounts: {
    id: 'acc-1',
    business_name: 'Acme',
    stripe_customer_id: 'cus_1',
    payment_element_enabled: true,
  },
  payment_methods: { id: 'card-1', stripe_payment_method_id: 'pm_1', is_active: true },
}

jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => {
      const query: Record<string, unknown> = {}
      for (const step of ['select', 'eq', 'update']) query[step] = () => query
      query.single = async () => ({ data: ROWS[table], error: null })
      return query
    },
  }),
}))

import { POST as chargeSaved } from '@/app/api/business/wallet/payment-element/charge-saved/route'
import { POST as createIntent } from '@/app/api/business/wallet/payment-element/create-intent/route'
import { POST as checkout } from '@/app/api/business/wallet/checkout/route'

const RANGE_ERROR = 'Enter an amount between AED 40 and AED 40,000'

async function post(route: unknown, body: string): Promise<{ status: number; error?: string }> {
  const request = new Request('https://acme.test/api', { method: 'POST', body })
  const response = await (route as (r: Request) => Promise<Response>)(request)
  return { status: response.status, error: (await response.json()).error }
}

const stripeCalls = (): number => mockIntentCreate.mock.calls.length + mockSessionCreate.mock.calls.length

beforeEach(() => {
  mockIntentCreate.mockReset().mockResolvedValue({ id: 'pi_1', status: 'succeeded', client_secret: 's' })
  mockSessionCreate.mockReset().mockResolvedValue({ id: 'cs_1', url: 'https://stripe.test' })
})

describe.each([
  ['saved card', chargeSaved],
  ['new card', createIntent],
  ['checkout page', checkout],
])('%s', (_name, route) => {
  const body = (amount: string): string => `{"payment_method_id":"card-1","amount":${amount}}`

  it.each(['-5', '0', '0.01', '10', '39.99', '40000.01', '999999', '1e400', '"100"', 'null'])(
    'refuses %s with a clear message and never calls Stripe',
    async (amount) => {
      expect(await post(route, body(amount))).toEqual({ status: 400, error: RANGE_ERROR })
      expect(stripeCalls()).toBe(0)
    }
  )

  it.each([
    ['40', 4000],
    ['99.99', 9999],
    ['10001', 1000100],
    ['40000', 4000000],
  ])('accepts %s and charges exactly that', async (amount, fils) => {
    expect((await post(route, body(amount))).status).toBe(200)
    expect(stripeCalls()).toBe(1)
    const charged =
      mockIntentCreate.mock.calls[0]?.[0].amount ??
      mockSessionCreate.mock.calls[0]?.[0].line_items[0].price_data.unit_amount
    expect(charged).toBe(fils)
  })

  it('keeps the general message when the request itself is broken', async () => {
    expect(await post(route, 'not json')).toEqual({ status: 400, error: 'Invalid request body' })
    expect(stripeCalls()).toBe(0)
  })
})

it('a missing saved card is not reported as a wrong amount', async () => {
  expect(await post(chargeSaved, '{"amount":100}')).toEqual({ status: 400, error: 'Invalid request body' })
  expect(stripeCalls()).toBe(0)
})

it('the window takes its range from the same place as the routes', () => {
  const page = fs.readFileSync(
    path.join(process.cwd(), 'app/business/(portal)/wallet/components/wallet-page-content.tsx'),
    'utf8'
  )
  expect(page).toContain('const minAmount = WALLET_TOPUP_MIN_AED')
  expect(page).toContain('const maxAmount = WALLET_TOPUP_MAX_AED')
})
