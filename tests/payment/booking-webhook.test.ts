/**
 * @jest-environment node
 *
 * What the customer booking webhook tells Stripe. A 5xx makes Stripe send the event again;
 * a 2xx makes it forget the event.
 */
const mockConstructEvent = jest.fn()
jest.mock('@/lib/stripe/server', () => ({
  stripe: { webhooks: { constructEvent: (...args: unknown[]) => mockConstructEvent(...args) } },
  webhookSecret: 'whsec_test',
}))
jest.mock('next/headers', () => ({ headers: async () => new Headers({ 'stripe-signature': 'sig' }) }))

const mockBooking = jest.fn()
const mockGroup = jest.fn()
jest.mock('@/lib/payment/finalize-booking', () => ({ finalizeBookingPayment: (...args: unknown[]) => mockBooking(...args) }))
jest.mock('@/lib/payment/finalize-group', () => ({ finalizeGroupPayment: (...args: unknown[]) => mockGroup(...args) }))

import { NextRequest } from 'next/server'
import { POST } from '@/app/api/payment/webhook/route'

async function deliver(metadata: Record<string, string>): Promise<number> {
  mockConstructEvent.mockReturnValue({
    id: 'evt_1',
    type: 'payment_intent.succeeded',
    data: { object: { id: 'pi_1', metadata } },
  })
  const response = await POST(new NextRequest('http://localhost/api/payment/webhook', { method: 'POST', body: '{}' }))
  return response.status
}

beforeEach(() => {
  jest.clearAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  mockBooking.mockResolvedValue({ ok: true, status: 200 })
  mockGroup.mockResolvedValue({ ok: true, status: 200 })
})
afterEach(() => jest.restoreAllMocks())

describe('customer booking webhook reply', () => {
  it('accepts a confirmed booking', async () => {
    expect(await deliver({ bookingId: 'b1' })).toBe(200)
    expect(mockBooking).toHaveBeenCalledTimes(1)
  })

  it('accepts and ignores a wallet top-up', async () => {
    expect(await deliver({ business_account_id: 'biz' })).toBe(200)
    expect(mockBooking).not.toHaveBeenCalled()
    expect(mockGroup).not.toHaveBeenCalled()
  })

  it.each([403, 404, 409])('accepts a permanent refusal (%i), since a retry cannot help', async (status) => {
    mockBooking.mockResolvedValue({ ok: false, status, error: 'refused' })
    expect(await deliver({ bookingId: 'b1' })).toBe(200)
  })

  it('asks Stripe to retry when a booking could not be saved', async () => {
    mockBooking.mockResolvedValue({ ok: false, status: 500, error: 'Failed to update booking status' })
    expect(await deliver({ bookingId: 'b1' })).toBe(500)
  })

  it('asks Stripe to retry when a round trip could not be saved', async () => {
    mockGroup.mockResolvedValue({ ok: false, status: 500, error: 'Failed to update booking status' })
    expect(await deliver({ groupId: 'g1' })).toBe(500)
  })

  it('asks Stripe to retry when confirming crashes', async () => {
    mockBooking.mockRejectedValue(new Error('network'))
    expect(await deliver({ bookingId: 'b1' })).toBe(500)
  })
})
