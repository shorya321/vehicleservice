/**
 * Deleting a business left its logo and favicon in the business-logos bucket for good
 * (vendor audit #6). Its folder is now removed once the database delete has succeeded,
 * and never when it failed. Harness copied from business-delete-order.test.ts.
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
  getOwnedAvatars: async () => [],
  removeOwnedAvatars: async () => undefined,
}))
jest.mock('@/lib/storage/business-files-cleanup', () => ({
  removeDeletedBusinessFiles: async (_client: unknown, id: string) => {
    events.push(`files:${id}`)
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

describe('deleteBusinessAction removes the business files', () => {
  it('removes the folder after the database delete', async () => {
    await expect(deleteBusinessAction(BIZ)).resolves.toEqual({ success: true })
    expect(events.filter((e) => e.startsWith('files:'))).toEqual([`files:${BIZ}`])
    expect(events.indexOf(`files:${BIZ}`)).toBeGreaterThan(0)
  })

  it('still removes the folder when a login could not be deleted', async () => {
    authDeleteError = { message: 'User not found' }
    await deleteBusinessAction(BIZ)
    expect(events).toContain(`files:${BIZ}`)
  })

  it('touches no file when the database delete fails', async () => {
    rpcResult = { data: null, error: { code: '57014', message: 'timeout' } }
    await deleteBusinessAction(BIZ)
    expect(events.filter((e) => e.startsWith('files:'))).toEqual([])
  })

  it('touches no file when the team lookup fails', async () => {
    membersError = { code: '57014', message: 'timeout' }
    await deleteBusinessAction(BIZ)
    expect(events).toEqual([])
  })

  it('bulk delete removes the folder of each deleted business', async () => {
    await bulkDeleteBusinessesAction([BIZ])
    expect(events).toContain(`files:${BIZ}`)
  })
})
