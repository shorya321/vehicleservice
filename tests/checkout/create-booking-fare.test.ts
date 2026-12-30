/**
 * One-way checkout: the fare and the saved addresses must both come from the
 * two locations, never from what the browser typed.
 */
jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('next/cache', () => ({ revalidatePath: () => undefined }))

type Row = Record<string, unknown>
interface Insert {
  table: string
  row: Row
}

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const UNPRICED = '33333333-3333-4333-8333-333333333333'
const INACTIVE = '44444444-4444-4444-8444-444444444444'
const NO_PICKUP = '55555555-5555-4555-8555-555555555555'
const NO_DROPOFF = '66666666-6666-4666-8666-666666666666'
const VEHICLE = '77777777-7777-4777-8777-777777777777'

let mockUser: { id: string } | null = null
let mockPricingFails = false
let mockTables: Record<string, Row[]> = {}
let mockInserts: Insert[] = []
let mockSigned: Row[] = []
let mockGuestGrants: string[] = []

/** Just enough of the query builder: filters, one/many reads, insert, update, delete. */
function mockClient() {
  return {
    auth: { getUser: async () => ({ data: { user: mockUser } }) },
    from(table: string) {
      let rows = mockTables[table] ?? []
      const failing = table === 'zone_pricing' && mockPricingFails
      const error = failing ? { message: 'connection lost' } : null
      const one = async () => ({ data: failing ? null : (rows[0] ?? null), error: error ?? (rows[0] ? null : { message: 'no rows' }) })
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => {
          rows = rows.filter((row) => row[column] === value)
          return query
        },
        in: (column: string, values: unknown[]) => {
          rows = rows.filter((row) => values.includes(row[column]))
          return query
        },
        single: one,
        maybeSingle: async () => ({ data: failing ? null : (rows[0] ?? null), error }),
        insert: (row: Row) => {
          mockInserts.push({ table, row })
          rows = [{ id: 'booking-1', trip_number: 'T-1', ...row }]
          return query
        },
        update: () => query,
        delete: () => query,
        then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: failing ? null : rows, error }).then(resolve),
      }
      return query
    },
  }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => mockClient() }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => mockClient() }))
jest.mock('@/lib/site-settings/server', () => ({ getSiteSettings: async () => ({}) }))
jest.mock('@/lib/trips/lead-time', () => ({ customerLeadMinutes: () => 0, leadSettingsOf: () => ({}) }))
jest.mock('@/lib/security/guest-access', () => ({
  clientAddress: async () => '203.0.113.7',
  grantGuestAccess: async (bookingNumber: string) => {
    mockGuestGrants.push(bookingNumber)
  },
}))
jest.mock('@/lib/security/booking-hmac', () => ({
  signBookingPayload: (payload: Row) => {
    mockSigned.push(payload)
    return { signature: 's', timestamp: 1, nonce: 'n' }
  },
}))

import { createBooking, getVehicleType, type BookingFormData } from '@/app/checkout/actions'
import { clearRateLimits } from '@/lib/security/rate-limit'

const location = (id: string, name: string, zone_id: string, extra: Row = {}): Row => ({
  id, name, slug: name, address: null, zone_id, allow_pickup: null, allow_dropoff: null, is_active: true, ...extra,
})

const input = (overrides: Row = {}): BookingFormData =>
  ({
    vehicleTypeId: VEHICLE,
    fromLocationId: A,
    toLocationId: B,
    pickupAddress: 'Airport',
    dropoffAddress: 'Marina',
    pickupDate: '2099-01-15',
    pickupTime: '10:00',
    passengerCount: 2,
    adults: 2,
    children: 0,
    infants: 0,
    firstName: 'Test',
    lastName: 'Guest',
    email: 'guest@example.com',
    phone: '+971501234567',
    basePrice: 264,
    agreeToTerms: true,
    paymentMethod: 'card',
    ...overrides,
  }) as unknown as BookingFormData

const bookingRow = (): Row | undefined => mockInserts.find((entry) => entry.table === 'bookings')?.row

beforeEach(() => {
  mockUser = null
  mockPricingFails = false
  mockInserts = []
  mockSigned = []
  mockGuestGrants = []
  clearRateLimits()
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  mockTables = {
    profiles: [{ id: 'user-1', role: 'customer' }],
    vehicle_types: [{
      id: VEHICLE, name: 'Van', slug: 'van', description: null, passenger_capacity: 6, luggage_capacity: 4,
      image_url: null, price_multiplier: 2.2, is_active: true, vehicle_categories: { name: 'Vans' },
    }],
    locations: [
      location(A, 'Airport', 'zone-a'),
      location(B, 'Marina', 'zone-b'),
      location(UNPRICED, 'Desert', 'zone-c'),
      location(INACTIVE, 'Closed', 'zone-b', { is_active: false }),
      location(NO_PICKUP, 'No pickup', 'zone-a', { allow_pickup: false }),
      location(NO_DROPOFF, 'No dropoff', 'zone-b', { allow_dropoff: false }),
    ],
    zone_pricing: [
      { from_zone_id: 'zone-a', to_zone_id: 'zone-b', base_price: 120, is_active: true },
      { from_zone_id: 'zone-a', to_zone_id: 'zone-a', base_price: 70, is_active: true },
    ],
  }
})

describe('a normal one-way booking is unchanged', () => {
  const expected = {
    from_location_id: A, to_location_id: B, from_zone_id: 'zone-a', to_zone_id: 'zone-b',
    pickup_address: 'Airport', dropoff_address: 'Marina', base_price: 264, amenities_price: 0, total_price: 264,
  }

  it('for a guest', async () => {
    const result = await createBooking(input())
    expect(result).toMatchObject({ success: true, totalPrice: 264 })
    expect(bookingRow()).toMatchObject({ ...expected, customer_id: null, guest_email: 'guest@example.com' })
    expect(mockSigned).toEqual([expect.objectContaining({ bookingId: 'booking-1', totalPrice: 264, vehicleTypeId: VEHICLE })])
    expect(mockGuestGrants).toHaveLength(1)
  })

  it('for a signed-in customer', async () => {
    mockUser = { id: 'user-1' }
    await createBooking(input())
    expect(bookingRow()).toMatchObject({ ...expected, customer_id: 'user-1', guest_email: null })
    expect(mockSigned).toEqual([expect.objectContaining({ totalPrice: 264, customerId: 'user-1' })])
    expect(mockGuestGrants).toHaveLength(0)
  })
})

describe('a booking whose fare cannot be tied to two real locations is refused', () => {
  const refused: Array<[string, Row]> = [
    ['no location ids', { fromLocationId: undefined, toLocationId: undefined }],
    ['no pickup id', { fromLocationId: undefined }],
    ['no drop-off id', { toLocationId: undefined }],
    ['the same location twice', { toLocationId: A }],
    ['an unpriced pair', { toLocationId: UNPRICED }],
    ['an unknown location', { toLocationId: '99999999-9999-4999-8999-999999999999' }],
    ['an inactive location', { toLocationId: INACTIVE }],
    ['a location closed to pickups', { fromLocationId: NO_PICKUP }],
    ['a location closed to drop-offs', { toLocationId: NO_DROPOFF }],
  ]

  it.each(refused)('%s', async (_label, overrides) => {
    await expect(createBooking(input(overrides))).rejects.toThrow()
    expect(mockInserts).toEqual([])
  })

  it('a failed price lookup', async () => {
    mockPricingFails = true
    await expect(createBooking(input())).rejects.toThrow()
    expect(mockInserts).toEqual([])
  })
})

it('saves the priced locations as the addresses, whatever text was sent', async () => {
  await createBooking(input({ pickupAddress: 'Far away', dropoffAddress: 'Even further' }))
  expect(bookingRow()).toMatchObject({ pickup_address: 'Airport', dropoff_address: 'Marina', total_price: 264 })
})

describe('getVehicleType', () => {
  it('still returns the vehicle with no locations (hourly and multi-city pages)', async () => {
    await expect(getVehicleType(VEHICLE)).resolves.toMatchObject({ id: VEHICLE, name: 'Van', price: 50 })
  })

  it('prices a real pair', async () => {
    await expect(getVehicleType(VEHICLE, A, B)).resolves.toMatchObject({ price: 264 })
  })

  it('returns null for the same location twice or an unpriced pair', async () => {
    await expect(getVehicleType(VEHICLE, A, A)).resolves.toBeNull()
    await expect(getVehicleType(VEHICLE, A, UNPRICED)).resolves.toBeNull()
  })
})
