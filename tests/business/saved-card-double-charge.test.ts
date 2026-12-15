/**
 * Retrying a saved card top-up never charges the card twice.
 *
 * When the reply to a charge got lost, the window said "Payment failed. Please try again."
 * and the retry was a second, unrelated charge. Each payment attempt now has its own id,
 * which Stripe uses to return the first result instead of charging again.
 */

import Stripe from 'stripe'

const mockIntentCreate = jest.fn()

jest.mock('server-only', () => ({}), { virtual: true })

jest.mock('stripe', () => {
  const actual = jest.requireActual('stripe')
  const Fake = jest.fn(() => ({ paymentIntents: { create: mockIntentCreate } }))
  return { __esModule: true, default: Object.assign(Fake, { errors: actual.default?.errors ?? actual.errors }) }
})

jest.mock('@/lib/business/api-utils', () => ({
  ...jest.requireActual('@/lib/business/api-utils'),
  requireBusinessOwner:
    (handler: (request: Request, user: object) => Promise<Response>) =>
    (request: Request) =>
      handler(request, { businessAccountId: 'acc-1', businessId: 'member-1' }),
}))

const ROWS: Record<string, object> = {
  business_accounts: { id: 'acc-1', business_name: 'Acme', stripe_customer_id: 'cus_1' },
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

import { POST } from '@/app/api/business/wallet/payment-element/charge-saved/route'
import { chargeSavedCard } from '@/app/business/(portal)/wallet/lib/charge-saved-card'

const ATTEMPT = '3b241101-e2bb-4255-8caf-4136c566a962'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

async function post(body: object): Promise<{ status: number; json: { error?: string; data?: object } }> {
  const request = new Request('https://acme.test/api', { method: 'POST', body: JSON.stringify(body) })
  const response = await (POST as unknown as (r: Request) => Promise<Response>)(request)
  return { status: response.status, json: await response.json() }
}

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {})
  mockIntentCreate.mockReset().mockResolvedValue({ id: 'pi_1', status: 'succeeded' })
})

afterEach(() => jest.restoreAllMocks())

describe('the charge route', () => {
  const charge = { payment_method_id: 'card-1', amount: 100 }

  it('sends Stripe the attempt id, tied to the business', async () => {
    expect((await post({ ...charge, attempt_id: ATTEMPT })).status).toBe(200)
    expect(mockIntentCreate.mock.calls[0][1]).toEqual({ idempotencyKey: `wallet-saved-card-acc-1-${ATTEMPT}` })
  })

  it('still charges for a tab opened before this change, which sends no id', async () => {
    expect((await post(charge)).status).toBe(200)
    expect(mockIntentCreate).toHaveBeenCalledTimes(1)
    expect(mockIntentCreate.mock.calls[0][1]).toBeUndefined()
  })

  it('refuses a malformed id without charging', async () => {
    expect((await post({ ...charge, attempt_id: 'x' })).status).toBe(400)
    expect(mockIntentCreate).not.toHaveBeenCalled()
  })

  const raw = (type: string, code?: string) => ({ type, code, message: 'stripe says' }) as never

  it.each([
    ['a declined card', new Stripe.errors.StripeCardError(raw('card_error')), 402],
    ['a request Stripe rejects', new Stripe.errors.StripeInvalidRequestError(raw('invalid_request_error')), 402],
  ])('%s is reported as refused, with the reason', async (_name, error, status) => {
    mockIntentCreate.mockRejectedValue(error)
    expect(await post({ ...charge, attempt_id: ATTEMPT })).toEqual({ status, json: { error: 'stripe says' } })
  })

  it.each([
    ['a lost connection to Stripe', new Stripe.errors.StripeConnectionError(raw('api_error'))],
    ['a Stripe outage', new Stripe.errors.StripeAPIError(raw('api_error'))],
    ['the first attempt still running', new Stripe.errors.StripeIdempotencyError(raw('idempotency_error'))],
    [
      'the first attempt still running, older error type',
      new Stripe.errors.StripeInvalidRequestError(raw('invalid_request_error', 'idempotency_key_in_use')),
    ],
    ['an unexpected crash', new Error('boom')],
  ])('%s is reported as unknown, never as refused', async (_name, error) => {
    mockIntentCreate.mockRejectedValue(error)
    expect((await post({ ...charge, attempt_id: ATTEMPT })).status).toBeGreaterThanOrEqual(500)
  })

  it('a payment still processing is unknown, a failed one is refused', async () => {
    mockIntentCreate.mockResolvedValue({ id: 'pi_1', status: 'processing' })
    expect((await post(charge)).status).toBe(502)
    mockIntentCreate.mockResolvedValue({ id: 'pi_1', status: 'requires_payment_method' })
    expect((await post(charge)).status).toBe(402)
  })
})

describe('the wallet window', () => {
  const mockFetch = jest.fn()
  const reply = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status })
  const paid = (): Response => reply(200, { data: { payment_intent_id: 'pi_1', status: 'succeeded' } })
  const sentIds = (): string[] => mockFetch.mock.calls.map(([, init]) => JSON.parse(init.body).attempt_id)

  let stored: Map<string, string>
  const originalFetch = global.fetch

  beforeEach(() => {
    stored = new Map()
    mockFetch.mockReset()
    global.fetch = mockFetch as unknown as typeof fetch
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => stored.get(k) ?? null,
        setItem: (k: string, v: string) => void stored.set(k, v),
        removeItem: (k: string) => void stored.delete(k),
      },
    })
  })

  afterEach(() => {
    global.fetch = originalFetch
    delete (globalThis as { sessionStorage?: unknown }).sessionStorage
    jest.useRealTimers()
  })

  it.each([
    ['the connection drops', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['the server times out with a web page', () => Promise.resolve(new Response('<html>', { status: 504 }))],
    ['the server reports an unknown result', () => Promise.resolve(reply(502, { error: 'unknown' }))],
    ['the reply is cut off', () => Promise.resolve(new Response('{"data":', { status: 200 }))],
    ['the session ran out on the retry', () => Promise.resolve(reply(401, { error: 'Unauthorized' }))],
  ])('when %s, the retry is the same attempt', async (_name, first) => {
    mockFetch.mockImplementationOnce(first).mockImplementation(async () => paid())
    expect((await chargeSavedCard('card-a', 100)).kind).not.toBe('paid')
    expect(await chargeSavedCard('card-a', 100)).toEqual({ kind: 'paid', paymentIntentId: 'pi_1' })
    expect(sentIds()[0]).toMatch(UUID)
    expect(sentIds()[1]).toBe(sentIds()[0])
  })

  it('a lost reply is reported as unconfirmed', async () => {
    mockFetch.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await chargeSavedCard('card-b', 100)).toEqual({ kind: 'unconfirmed' })
  })

  it('the attempt is saved before the request leaves, so a reload keeps it', async () => {
    let savedAtSend = ''
    mockFetch.mockImplementation(async (_url, init) => {
      savedAtSend = [...stored.values()].join()
      expect(savedAtSend).toContain(JSON.parse(init.body).attempt_id)
      throw new TypeError('page reloaded')
    })
    await chargeSavedCard('card-c', 100)
    expect(savedAtSend).not.toBe('')
    expect([...stored.values()].join()).toBe(savedAtSend)
  })

  it('a new top-up after a success is a new attempt', async () => {
    mockFetch.mockImplementation(async () => paid())
    await chargeSavedCard('card-d', 100)
    await chargeSavedCard('card-d', 100)
    expect(new Set(sentIds()).size).toBe(2)
  })

  it('a retry after a decline is a new attempt, or Stripe would repeat the decline', async () => {
    mockFetch.mockImplementationOnce(async () => reply(402, { error: 'Your card was declined.' }))
    mockFetch.mockImplementation(async () => paid())
    expect(await chargeSavedCard('card-e', 100)).toEqual({ kind: 'refused', message: 'Your card was declined.' })
    await chargeSavedCard('card-e', 100)
    expect(new Set(sentIds()).size).toBe(2)
  })

  it('another amount or card is another attempt, and the first is still remembered', async () => {
    mockFetch.mockRejectedValue(new TypeError('Failed to fetch'))
    await chargeSavedCard('card-f', 100)
    await chargeSavedCard('card-f', 200)
    await chargeSavedCard('card-g', 100)
    await chargeSavedCard('card-f', 100)
    const ids = sentIds()
    expect(new Set(ids.slice(0, 3)).size).toBe(3)
    expect(ids[3]).toBe(ids[0])
  })

  it('an attempt is forgotten before Stripe forgets it', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-15T08:00:00Z') })
    mockFetch.mockRejectedValue(new TypeError('Failed to fetch'))
    await chargeSavedCard('card-h', 100)
    jest.setSystemTime(new Date('2026-12-16T06:59:00Z'))
    await chargeSavedCard('card-h', 100)
    jest.setSystemTime(new Date('2026-12-16T07:01:00Z'))
    await chargeSavedCard('card-h', 100)
    const ids = sentIds()
    expect(ids[1]).toBe(ids[0])
    expect(ids[2]).not.toBe(ids[0])
  })

  it('still protects a retry when the browser blocks storage', async () => {
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      get: () => {
        throw new Error('blocked')
      },
    })
    mockFetch.mockRejectedValue(new TypeError('Failed to fetch'))
    await chargeSavedCard('card-i', 100)
    await chargeSavedCard('card-i', 100)
    expect(sentIds()[1]).toBe(sentIds()[0])
  })

  it('a card that needs extra authentication is neither paid nor unknown', async () => {
    mockFetch.mockResolvedValue(reply(200, { data: { requires_action: true, client_secret: 's' } }))
    expect(await chargeSavedCard('card-j', 100)).toEqual({ kind: 'needs_authentication' })
  })
})
