/**
 * Deleting a business removed its Vercel domain and its Stripe customer (saved cards)
 * first, then unlinked its quotations, and only then tried the database delete. When
 * that delete failed, the business stayed live without its domain, its saved cards or
 * its quotation links. Now the database work runs first, in one transaction
 * (admin_delete_business), and the outside clean-up runs only once it has succeeded.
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

describe('deleteBusinessAction runs the database delete first', () => {
  it('deletes in one transaction, then removes domain, Stripe customer and logins', async () => {
    await expect(deleteBusinessAction(BIZ)).resolves.toEqual({ success: true })
    expect(events).toEqual([
      `rpc:admin_delete_business:${JSON.stringify({ p_business_id: BIZ })}`,
      'vercel:audit.example.invalid',
      'stripe:cus_AUDIT',
      'auth:owner-1',
      'auth:staff-1',
    ])
    // The unlink and the delete are both inside the function, never loose table writes.
    expect(writes()).toEqual([])
  })

  it('a failed database delete touches nothing outside', async () => {
    rpcResult = { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } }
    await expect(deleteBusinessAction(BIZ)).resolves.toEqual({
      success: false,
      error: 'Could not delete the business account. Please try again.',
    })
    expect(outside()).toEqual([])
  })

  it('keeps the linked-records message and touches nothing outside', async () => {
    rpcResult = { data: null, error: { code: '23503', message: 'violates foreign key constraint "x"' } }
    await expect(deleteBusinessAction(BIZ)).resolves.toEqual({
      success: false,
      error: 'This business still has records linked from elsewhere and cannot be deleted yet.',
    })
    expect(outside()).toEqual([])
  })

  it('says so when the business was already deleted', async () => {
    rpcResult = { data: null, error: { code: 'P0002', message: 'Business account not found' } }
    await expect(deleteBusinessAction(BIZ)).resolves.toEqual({
      success: false,
      error: 'This business no longer exists. Refresh the page.',
    })
    expect(outside()).toEqual([])
  })

  it('a failed team lookup refuses before anything is deleted', async () => {
    membersError = { code: '57014', message: 'canceling statement due to statement timeout' }
    await expect(deleteBusinessAction(BIZ)).resolves.toEqual({
      success: false,
      error: "Could not check this business's team. Nothing was deleted. Please try again.",
    })
    expect(events).toEqual([])
  })

  it('logs a login that could not be removed, and still reports the delete', async () => {
    authDeleteError = { message: 'User not found' }
    await expect(deleteBusinessAction(BIZ)).resolves.toEqual({ success: true })
    expect(logged.some((args) => String(args[0]).includes('owner-1'))).toBe(true)
  })
})

describe('bulkDeleteBusinessesAction', () => {
  it('counts a failed database delete as failed and touches nothing outside for it', async () => {
    rpcResult = { data: null, error: { code: '57014', message: 'timeout' } }
    await expect(bulkDeleteBusinessesAction([BIZ])).resolves.toEqual({
      success: false,
      error: 'Deleted 0 of 1 businesses. 1 failed.',
      count: 0,
    })
    expect(outside()).toEqual([])
  })
})
