/**
 * Deleting a business removes every member login after the database delete. Those logins
 * took their profile photos' only record with them and left the files in storage
 * (vendor audit #6). The photos are now read before anything is deleted and removed
 * after, only for the logins that were actually deleted. Harness copied from
 * business-delete-order.test.ts.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let events: string[]
let rpcResult: { data: unknown; error: { code?: string; message: string } | null }
let membersError: { code?: string; message: string } | null
let authDeleteError: { message: string } | null

const BIZ = '11111111-1111-4111-8111-111111111111'

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'profiles') return { data: { role: 'admin' }, error: null }
  if (q.table === 'business_accounts' && q.op === 'select') {
    return {
      data: {
        id: BIZ,
        business_name: 'AUDIT',
        custom_domain: 'audit.example.invalid',
        custom_domain_verified: true,
        stripe_customer_id: 'cus_AUDIT',
      },
      error: null,
    }
  }
  if (q.table === 'business_users') {
    return membersError ? { data: null, error: membersError } : { data: [{ auth_user_id: 'owner-1' }, { auth_user_id: 'staff-1' }], error: null }
  }
  return { data: [], error: null }
}

function serviceClient() {
  return {
    from: (table: string) => makeFakeClient(respond, calls).from(table),
    rpc: async (fn: string, args: unknown) => {
      events.push(`rpc:${fn}:${JSON.stringify(args)}`)
      return rpcResult
    },
    auth: {
      admin: {
        deleteUser: async (id: string) => {
          events.push(`auth:${id}`)
          return { error: authDeleteError }
        },
      },
    },
  }
}

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@supabase/supabase-js', () => ({ createClient: () => serviceClient() }))
jest.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    ...makeFakeClient(respond, calls),
    auth: { getUser: async () => ({ data: { user: { id: 'admin-1', email: 'admin@example.invalid' } } }) },
  }),
}))
jest.mock('@/lib/auth/admin-action', () => ({ requireAdminAction: async () => ({ userId: 'admin-1' }) }))
jest.mock('@/lib/vercel/api', () => ({
  // Plain functions: jest.config resetMocks clears jest.fn implementations per test.
  removeDomainFromVercel: async (domain: string) => {
    events.push(`vercel:${domain}`)
    return { success: true }
  },
  isVercelConfigured: () => true,
}))
jest.mock('@/lib/stripe/server', () => ({
  stripe: {
    customers: {
      del: async (id: string) => {
        events.push(`stripe:${id}`)
        return { id, deleted: true }
      },
    },
  },
}))
jest.mock('@/lib/business/admin/account-status', () => ({
  approveBusinessAccount: jest.fn(),
  rejectBusinessAccount: jest.fn(),
}))
jest.mock('@/lib/storage/avatar-cleanup', () => ({
  getOwnedAvatars: async (_client: unknown, ids: string[]) => {
    events.push(`collect:${ids.join(',')}`)
    return ids.map((userId) => ({ userId, url: `url-${userId}`, path: `avatars/${userId}-1.jpg` }))
  },
  removeOwnedAvatars: async (_client: unknown, avatars: Array<{ userId: string }>) => {
    events.push(`remove:${avatars.map((a) => a.userId).join(',')}`)
  },
}))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), unstable_cache: (fn: unknown) => fn }))

import { bulkDeleteBusinessesAction, deleteBusinessAction } from '@/app/admin/(shell)/businesses/actions'

const outside = () => events.filter((e) => !e.startsWith('rpc:'))
const writes = () => calls.filter((c) => c.op !== 'select')

let logged: unknown[][]

beforeEach(() => {
  calls = []
  events = []
  rpcResult = { data: null, error: null }
  membersError = null
  authDeleteError = null
  logged = []
  jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    logged.push(args)
  })
})

afterEach(() => jest.restoreAllMocks())

describe('deleteBusinessAction removes member photos', () => {
  it('reads the photos first and removes them after the logins are deleted', async () => {
    await expect(deleteBusinessAction(BIZ)).resolves.toEqual({ success: true })
    expect(events[0]).toBe('collect:owner-1,staff-1')
    expect(events.at(-1)).toBe('remove:owner-1,staff-1')
    expect(events.indexOf('auth:staff-1')).toBeLessThan(events.indexOf('remove:owner-1,staff-1'))
  })

  it('keeps the photo of a login that could not be deleted', async () => {
    authDeleteError = { message: 'User not found' }
    await deleteBusinessAction(BIZ)
    expect(events.filter((e) => e.startsWith('remove:') && e !== 'remove:')).toEqual([])
  })

  it('touches no photo when the database delete fails', async () => {
    rpcResult = { data: null, error: { code: '57014', message: 'timeout' } }
    await deleteBusinessAction(BIZ)
    expect(events.filter((e) => e.startsWith('remove:'))).toEqual([])
  })

  it('touches no photo when the team lookup fails', async () => {
    membersError = { code: '57014', message: 'timeout' }
    await deleteBusinessAction(BIZ)
    expect(events).toEqual([])
  })
})
