/**
 * The browser confirm route and the Stripe webhook both finalize a paid booking, often
 * within the same second. Only one of them may confirm it and send the emails.
 *
 * The admin client is a small in-memory row, so two overlapping calls really do race.
 */
process.env.BOOKING_HMAC_SECRET = 'test-booking-hmac-secret'

import { signBookingPayload } from '@/lib/security/booking-hmac'

type Row = Record<string, unknown>

const mockRetrievePI = jest.fn()
jest.mock('@/lib/stripe/server', () => ({
  retrievePaymentIntent: (...args: unknown[]) => mockRetrievePI(...args),
}))

let row: Row | null = null
let readError: { code: string; message: string } | null = null

jest.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      let payload: Row | null = null
      let matches: (status: unknown) => boolean = () => true
      let hidesUpdatedRow = false
      const run = async (): Promise<{ data: Row | null; error: { code: string; message: string } | null }> => {
        if (table !== 'bookings' && table !== 'booking_groups') return { data: null, error: null }
        if (readError) return { data: null, error: readError }
        if (!row) return { data: null, error: null }
        if (payload) {
          if (!matches(row.payment_status)) return { data: null, error: null }
          row = { ...row, ...payload }
          if (hidesUpdatedRow) return { data: null, error: null }
        }
        return { data: { ...row }, error: null }
      }
      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: () => builder,
        update: (next: Row) => {
          payload = next
          return builder
        },
        // As in SQL, a null status never satisfies NOT IN.
        not: (_column: string, _operator: string, list: string) => {
          matches = (status) => status !== null && !list.slice(1, -1).split(',').includes(String(status))
          return builder
        },
        is: (_column: string, value: unknown) => {
          matches = (status) => status === value
          return builder
        },
        // PostgREST applies `or` to the updated row too, so a claim using it saves the
        // change and then reports that nothing matched. Checked against the live API.
        or: () => {
          hidesUpdatedRow = true
          return builder
        },
        maybeSingle: run,
        single: async () => {
          const result = await run()
          return result.data || result.error
            ? result
            : { data: null, error: { code: 'PGRST116', message: 'no rows' } }
        },
      }
      return builder
    },
  }),
}))

const mockCustomerEmail = jest.fn().mockResolvedValue(undefined)
const mockAdminEmail = jest.fn().mockResolvedValue(undefined)
jest.mock('@/lib/email/services/booking-emails', () => ({
  sendBookingConfirmationEmail: (...args: unknown[]) => mockCustomerEmail(...args),
}))
jest.mock('@/lib/email/services/admin-emails', () => ({
  sendNewBookingNotificationEmail: (...args: unknown[]) => mockAdminEmail(...args),
}))
jest.mock('@/lib/email/config', () => ({
  getAdminEmail: () => 'admin@example.com',
  getAppUrl: () => 'http://localhost:3001',
}))

import { finalizeBookingPayment } from '@/lib/payment/finalize-booking'
import { finalizeGroupPayment } from '@/lib/payment/finalize-group'

const GUEST = 'guest@example.com'

function booking(overrides: Row = {}): Row {
  const sig = signBookingPayload({
    bookingId: 'booking-1',
    totalPrice: 100,
    customerId: `guest:${GUEST}`,
    vehicleTypeId: 'vehicle-1',
  })
  return {
    id: 'booking-1',
    customer_id: null,
    guest_email: GUEST,
    vehicle_type_id: 'vehicle-1',
    total_price: 100,
    base_price: 100,
    amenities_price: 0,
    payment_status: 'processing',
    booking_status: 'pending',
    price_signature: sig.signature,
    price_signature_timestamp: sig.timestamp,
    price_signature_nonce: sig.nonce,
    pickup_datetime: '2026-12-28T06:00:00.000Z',
    booking_number: 'BK-1',
    trip_number: 'TRIP-1',
    ...overrides,
  }
}

const finalize = () => finalizeBookingPayment({ paymentIntentId: 'pi_1', bookingId: 'booking-1', userCurrency: 'AED' })

beforeEach(() => {
  jest.clearAllMocks()
  readError = null
  row = booking()
  mockCustomerEmail.mockResolvedValue(undefined)
  mockAdminEmail.mockResolvedValue(undefined)
  mockRetrievePI.mockResolvedValue({
    id: 'pi_1',
    status: 'succeeded',
    amount: 10000,
    currency: 'aed',
    latest_charge: 'ch_1',
    payment_method_types: ['card'],
    metadata: { bookingId: 'booking-1' },
  })
})

describe('browser and webhook finalizing the same booking', () => {
  it('sends one set of emails when both run at the same time', async () => {
    const results = await Promise.all([finalize(), finalize()])

    expect(results.map((r) => r.ok)).toEqual([true, true])
    expect(results.filter((r) => r.alreadyCompleted)).toHaveLength(1)
    expect(mockCustomerEmail).toHaveBeenCalledTimes(1)
    expect(mockAdminEmail).toHaveBeenCalledTimes(1)
    expect(row).toMatchObject({ payment_status: 'completed', booking_status: 'confirmed' })
  })

  it('confirms a booking whose payment status was never set', async () => {
    row = booking({ payment_status: null })

    expect((await finalize()).ok).toBe(true)
    expect(row).toMatchObject({ payment_status: 'completed', booking_status: 'confirmed' })
    expect(mockCustomerEmail).toHaveBeenCalledTimes(1)
  })

  it('never re-confirms a refunded booking', async () => {
    row = booking({ payment_status: 'refunded', booking_status: 'cancelled' })

    const result = await finalize()

    expect(result).toMatchObject({ ok: false, status: 409 })
    expect(row).toMatchObject({ payment_status: 'refunded', booking_status: 'cancelled' })
    expect(mockCustomerEmail).not.toHaveBeenCalled()
  })
})

describe('database trouble while reading the booking', () => {
  beforeEach(() => {
    readError = { code: '57014', message: 'canceling statement due to statement timeout' }
  })

  it('is a server error for a booking, not "not found"', async () => {
    expect(await finalize()).toMatchObject({ ok: false, status: 500 })
  })

  it('is "not found" when the id is not one of ours, so Stripe does not retry forever', async () => {
    readError = { code: '22P02', message: 'invalid input syntax for type uuid' }
    expect(await finalize()).toMatchObject({ ok: false, status: 404 })
    expect(await finalizeGroupPayment({ paymentIntentId: 'pi_1', groupId: 'x' })).toMatchObject({ ok: false, status: 404 })
  })

  it('is a server error for a round trip, not "not found"', async () => {
    expect(await finalizeGroupPayment({ paymentIntentId: 'pi_1', groupId: 'group-1' })).toMatchObject({ ok: false, status: 500 })
  })
})
