/**
 * The revenue route is the first way the browser can ask for revenue directly. The query
 * behind it uses the service-role client and the proxy does not gate /api/admin, so the
 * route itself must turn away everyone but an active admin.
 */

jest.mock('server-only', () => ({}), { virtual: true })

let user: { id: string } | null
let profile: { role: string; status: string } | null
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: profile }) }) }) }),
  }),
}))

const loadBookingTimezone = jest.fn()
jest.mock('@/lib/site-settings/timezone', () => ({ loadBookingTimezone: () => loadBookingTimezone() }))

const getRevenueTrendWithMeta = jest.fn()
jest.mock('@/app/admin/(shell)/dashboard/actions', () => ({
  getRevenueTrendWithMeta: (input: unknown) => getRevenueTrendWithMeta(input),
}))

import { NextRequest } from 'next/server'
import { GET } from '@/app/api/admin/dashboard/revenue/route'
import { getRevenueView } from '@/app/admin/(shell)/dashboard/revenue-view'

const get = (search = '') => GET(new NextRequest(`http://localhost/api/admin/dashboard/revenue${search}`))
const inputs = () => getRevenueTrendWithMeta.mock.calls.map(([input]) => input)

beforeEach(() => {
  jest.clearAllMocks()
  user = { id: 'u1' }
  profile = { role: 'admin', status: 'active' }
  getRevenueTrendWithMeta.mockImplementation(async (input: unknown) => ({ input, meta: { error: null } }))
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => jest.restoreAllMocks())

describe('GET /api/admin/dashboard/revenue', () => {
  it('turns away a signed-out caller without a query', async () => {
    user = null
    expect((await get()).status).toBe(401)
    expect(getRevenueTrendWithMeta).not.toHaveBeenCalled()
  })

  it.each([
    { role: 'vendor', status: 'active' },
    { role: 'customer', status: 'active' },
    { role: 'business', status: 'active' },
    { role: 'admin', status: 'inactive' },
    null,
  ])('turns away %j without a query', async (caller) => {
    profile = caller
    expect((await get()).status).toBe(403)
    expect(getRevenueTrendWithMeta).not.toHaveBeenCalled()
  })

  it('returns what the page itself loads, in the operating timezone', async () => {
    const response = await get('?from=2026-11-01&to=2026-12-20&source=business')
    expect(response.status).toBe(200)
    const expected = await getRevenueView({ from: '2026-11-01', to: '2026-12-20', source: 'business' })
    expect(await response.json()).toEqual({ data: JSON.parse(JSON.stringify(expected)) })
    expect(loadBookingTimezone).toHaveBeenCalled()
  })

  it('hides database text when loading fails', async () => {
    getRevenueTrendWithMeta.mockRejectedValue(new Error('relation "bookings" does not exist'))
    const response = await get()
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'Could not load revenue data' })
  })
})

describe('a query that failed inside getRevenueTrendWithMeta', () => {
  it('is not answered as a success, or the chart would keep the zeros', async () => {
    getRevenueTrendWithMeta.mockResolvedValue({ meta: { error: 'Refresh the page to try again.' } })
    expect((await get()).status).toBe(500)
  })
})

describe('getRevenueView', () => {
  it('loads the three tabs once each and reuses the one on screen', async () => {
    const view = await getRevenueView({ preset: 'last8w', source: 'customer' })
    expect(inputs()).toEqual([
      { preset: 'last7d', bucket: undefined, source: 'customer' },
      { preset: 'last8w', bucket: undefined, source: 'customer' },
      { preset: 'last12m', bucket: undefined, source: 'customer' },
    ])
    expect(view.current).toBe(view.presets[1])
  })

  it('shows daily by default', async () => {
    const view = await getRevenueView({})
    expect(view.current).toBe(view.presets[0])
  })

  it.each([{ from: '2026-11-01', to: '2026-12-20' }, { preset: 'ytd' }])(
    'also loads a range that has no tab: %j',
    async (params) => {
      const view = await getRevenueView(params)
      expect(inputs()).toHaveLength(4)
      expect(view.current).toEqual({ input: params, meta: { error: null } })
    }
  )
})
