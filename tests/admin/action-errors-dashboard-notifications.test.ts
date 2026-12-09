/**
 * Admin audit #4 batch 2: the dashboard revenue chart printed the database error under
 * "Could not load revenue data.", and clearing notifications showed the purge RPC's raw
 * error. The RPC's own refusals are written for people and stay as they are.
 */

let rpcError: { code?: string; message: string } | null
let queryError: { code?: string; message: string } | null

/** Any chain of query methods; awaiting it answers with `queryError`. */
function chain(): unknown {
  const result = () => (queryError ? { data: null, count: null, error: queryError } : { data: [], count: 0, error: null })
  const target = {}
  const proxy: unknown = new Proxy(target, {
    get(_t, prop) {
      if (prop === 'then') return (ok: (r: unknown) => unknown) => ok(result())
      return () => proxy
    },
  })
  return proxy
}

jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ from: () => chain() }) }))
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    rpc: async () => (rpcError ? { data: null, error: rpcError } : { data: 4, error: null }),
  }),
}))
jest.mock('@/lib/notifications/notification-service', () => ({ NotificationService: {} }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), unstable_cache: (fn: unknown) => fn }))

import { getRevenueTrendWithMeta } from '@/app/admin/(shell)/dashboard/actions'
import { purgeNotificationsAction } from '@/app/admin/(shell)/notifications/actions'

beforeEach(() => {
  rpcError = null
  queryError = null
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => jest.restoreAllMocks())

describe('getRevenueTrendWithMeta', () => {
  it('reports no error when the data loads', async () => {
    const { meta } = await getRevenueTrendWithMeta()
    expect(meta.error).toBeNull()
  })

  it('never puts database text in the chart notice', async () => {
    queryError = { code: '57014', message: 'canceling statement due to statement timeout' }
    const { meta, points } = await getRevenueTrendWithMeta()
    expect(meta.error).toBe('Refresh the page to try again.')
    expect(points.every((point) => point.revenue === 0)).toBe(true)
  })
})

describe('purgeNotificationsAction', () => {
  it('clears as before', async () => {
    await expect(purgeNotificationsAction(null, false)).resolves.toEqual({ success: true, deleted: 4 })
  })

  it('keeps the RPC refusals written for people', async () => {
    rpcError = { code: 'P0001', message: 'Cutoff date cannot be in the future' }
    await expect(purgeNotificationsAction('2099-01-01', true)).resolves.toEqual({
      error: 'Cutoff date cannot be in the future',
    })
  })

  it('never passes other database text through', async () => {
    rpcError = { code: '57014', message: 'canceling statement due to statement timeout' }
    await expect(purgeNotificationsAction(null, true)).resolves.toEqual({
      error: 'Could not clear the notifications. Please try again.',
    })
  })
})
