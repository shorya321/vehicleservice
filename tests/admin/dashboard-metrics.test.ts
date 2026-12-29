/**
 * Locks what getDashboardMetrics returns, so how its queries are scheduled can change
 * without any card on the admin dashboard changing. The snapshots were recorded while the
 * queries still ran one after another.
 */

type Row = Record<string, unknown>
type Answer = { data: Row[] | null; count: number | null; error: { message: string } | null }

const NOW = '2026-12-29T10:00:00.000Z'
const FAILED: Answer = { data: null, count: null, error: { message: 'query failed' } }

let answer: (signature: string) => Answer
let started: string[]
let gate: Promise<void>

/** Records the whole query chain, and only "sends" it when awaited, as supabase-js does. */
function query(table: string): unknown {
  const calls: unknown[][] = []
  const proxy: unknown = new Proxy({}, {
    get(_target, prop) {
      if (prop === 'then') {
        const signature = `${table} ${JSON.stringify(calls).replace(/(\\n|\s)+/g, ' ')}`
        started.push(signature)
        return (ok: (value: Answer) => unknown, fail: (reason: unknown) => unknown) =>
          gate.then(() => answer(signature)).then(ok, fail)
      }
      return (...args: unknown[]) => {
        calls.push([String(prop), ...args])
        return proxy
      }
    },
  })
  return proxy
}

jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from: (table: string) => query(table) }) }))
jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))

import { getDashboardMetrics } from '@/app/admin/(shell)/dashboard/actions'

const rows = (data: Row[]): Answer => ({ data, count: data.length, error: null })
const many = (length: number): Answer => rows(Array.from({ length }, (_, i) => ({ id: `row-${i}` })))
const place = (name: string) => ({ name })

const booking = (id: string, createdAt: string, extra: Row = {}): Row => ({
  id,
  booking_number: `B-${id}`,
  trip_number: `T-${id}`,
  booking_status: 'confirmed',
  total_price: '223.50',
  pickup_datetime: '2026-12-30T21:30:00.000Z',
  created_at: createdAt,
  trip_type: 'one_way',
  duration_hours: null,
  guest_email: null,
  customer: { full_name: `Customer ${id}` },
  booking_passengers: [],
  from_location: place('Dubai Airport'),
  to_location: place('Marina'),
  ...extra,
})

const customerBookings = [
  booking('c1', '2026-12-29T09:59:40.000Z'),
  booking('c2', '2026-12-29T08:00:00.000Z', {
    customer: null,
    guest_email: 'guest@example.com',
    booking_passengers: [{ first_name: 'Sam', last_name: 'Lee', is_primary: true }],
  }),
  booking('c3', '2026-12-28T06:00:00.000Z', { trip_type: 'hourly', duration_hours: 5, to_location: null, trip_number: null }),
]
const businessBookings = [
  booking('b1', '2026-12-29T09:00:00.000Z', { customer_name: 'Hotel Guest', total_price: 2038 }),
  // Same instant as c2: which one is listed first must not change.
  booking('b2', '2026-12-29T08:00:00.000Z', { customer_name: null, booking_status: 'completed' }),
  booking('b3', '2026-12-27T11:00:00.000Z', { customer_name: 'Third Guest' }),
]

/** A busy day: every card, alert and activity type has something in it. */
function busy(signature: string): Answer {
  const table = signature.split(' ')[0]
  const has = (text: string) => signature.includes(text)
  const business = table === 'business_bookings'

  if (table === 'booking_assignments') return many(has('"rejected"') ? 2 : 3)
  if (table === 'vendor_drivers') return many(4)
  if (table === 'vehicles') {
    if (has('is_available')) return many(7)
    return rows([
      { id: 'v1', make: 'Lexus', model: 'ES', created_at: '2026-12-29T07:00:00.000Z', vendor: { business_name: 'Fleet One' } },
      { id: 'v2', make: 'Kia', model: 'Carnival', created_at: '2026-12-29T08:00:00.000Z', vendor: null },
    ])
  }
  if (table === 'vendor_applications') {
    if (has('"approved"')) return many(6)
    return rows([{ id: 'a1', business_name: 'New Fleet', created_at: '2026-12-28T10:00:00.000Z', user: null }])
  }
  if (table === 'profiles') {
    if (has('"active"')) return many(11)
    return rows([{ id: 'u1', full_name: null, created_at: '2026-12-29T08:00:00.000Z' }])
  }
  if (has('"total_price"')) {
    if (has('"lt"')) return rows([{ total_price: business ? '100.25' : 200 }])
    return rows(business ? [{ total_price: 500 }] : [{ total_price: '150.50' }, { total_price: 49.5 }])
  }
  if (has('booking_group_id')) {
    // Two journeys of one round trip count once.
    return rows([
      { id: 'p1', booking_group_id: 'g1' },
      { id: 'p2', booking_group_id: 'g1' },
      { id: 'p3', booking_group_id: null },
    ])
  }
  if (has('"head":true')) {
    if (has('"completed"')) return { data: null, count: business ? 1 : 4, error: null }
    return { data: null, count: business ? 2 : 5, error: null }
  }
  if (has('"neq","trip_type"')) {
    const route = { from_location: place('DXB'), to_location: place('Palm') }
    return business
      ? rows([route, { from_location: place('AUH'), to_location: place('Yas') }])
      : rows([{ from_location: place('AUH'), to_location: place('Yas') }, route, route, { from_location: null, to_location: null }])
  }
  return rows(business ? businessBookings : customerBookings)
}

const flush = async () => {
  for (let i = 0; i < 200; i += 1) await Promise.resolve()
}

/** The daily trend query is left out: no screen reads it. */
const isTrend = (signature: string) => signature.includes('"in","payment_status",["completed"]')

async function load(): Promise<Row> {
  const metrics = { ...(await getDashboardMetrics()) } as Row
  delete metrics.revenueTrend
  return metrics
}

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(NOW) })
  answer = busy
  started = []
  gate = Promise.resolve()
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

describe('getDashboardMetrics', () => {
  it('fills every card on a busy day', async () => {
    expect(await load()).toMatchSnapshot()
  })

  it('shows empty cards on an empty database', async () => {
    answer = () => ({ data: [], count: 0, error: null })
    expect(await load()).toMatchSnapshot()
  })

  it('still loads when every query fails', async () => {
    answer = () => FAILED
    expect(await load()).toMatchSnapshot()
  })

  it('sends the same queries', async () => {
    await load()
    expect(started.filter((signature) => !isTrend(signature)).sort()).toMatchSnapshot()
  })

  it('starts every query before the first one answers', async () => {
    let open: () => void = () => undefined
    gate = new Promise((resolve) => { open = resolve })
    const pending = load()
    await flush()
    const startedTogether = started.length
    open()
    await pending
    expect(startedTogether).toBe(started.length)
  })

  it('loses only the affected cards when one query fails', async () => {
    const healthy = await load()
    const signatures = started.filter((signature) => !isTrend(signature)).sort()
    const changes: Record<string, Row> = {}
    for (const broken of signatures) {
      answer = (signature) => (signature === broken ? FAILED : busy(signature))
      const metrics = await load()
      changes[broken] = Object.fromEntries(
        Object.entries(metrics).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(healthy[key]))
      )
    }
    expect(Object.keys(changes)).toHaveLength(signatures.length)
    expect(changes).toMatchSnapshot()
  })
})
