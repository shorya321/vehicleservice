/**
 * Suspend and reactivate update only rows still in the expected status, but never
 * looked at how many changed. A business another admin had already moved reported
 * "has been suspended" with nothing changed, and bulk reported the number selected
 * ("2 businesses suspended") rather than the number actually changed. The success
 * toast also read "suspendd", built as `${action}d`.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let changed: string[]

const ONE = '11111111-1111-4111-8111-111111111111'
const TWO = '22222222-2222-4222-8222-222222222222'

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'profiles') return { data: { role: 'admin' }, error: null }
  // An update returns the rows it changed: only those still in the expected status.
  if (q.table === 'business_accounts' && q.op === 'update') return { data: changed.map((id) => ({ id })), error: null }
  return { data: [], error: null }
}

function serviceClient() {
  return {
    from: (table: string) => makeFakeClient(respond, calls).from(table),
    rpc: async () => ({ data: null, error: null }),
    auth: { admin: { deleteUser: async () => ({ error: null }) } },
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
jest.mock('@/lib/vercel/api', () => ({ removeDomainFromVercel: async () => ({ success: true }), isVercelConfigured: () => false }))
jest.mock('@/lib/stripe/server', () => ({ stripe: null }))
jest.mock('@/lib/business/admin/account-status', () => ({
  approveBusinessAccount: async () => ({ success: true }),
  rejectBusinessAccount: async () => ({ success: true }),
}))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), unstable_cache: (fn: unknown) => fn }))

import {
  bulkReactivateBusinessesAction,
  bulkSuspendBusinessesAction,
  quickReactivateBusinessAction,
  quickSuspendBusinessAction,
} from '@/app/admin/(shell)/businesses/actions'
import { actionDone } from '@/app/admin/(shell)/businesses/components/action-words'

beforeEach(() => {
  calls = []
  changed = []
})

describe('single suspend and reactivate', () => {
  it('suspend succeeds when the row changed', async () => {
    changed = [ONE]
    await expect(quickSuspendBusinessAction(ONE)).resolves.toEqual({ success: true })
  })

  it('suspend refuses when the business was no longer active', async () => {
    await expect(quickSuspendBusinessAction(ONE)).resolves.toEqual({
      success: false,
      error: 'This business is no longer active, so it was not suspended. Refresh the page to see its current status.',
    })
  })

  it('reactivate refuses when the business was no longer suspended', async () => {
    await expect(quickReactivateBusinessAction(ONE)).resolves.toEqual({
      success: false,
      error: 'This business is no longer suspended, so it was not reactivated. Refresh the page to see its current status.',
    })
  })
})

describe('bulk suspend and reactivate count what changed', () => {
  it('reports only the businesses actually suspended', async () => {
    changed = [ONE]
    await expect(bulkSuspendBusinessesAction([ONE, TWO])).resolves.toEqual({ success: true, count: 1 })
  })

  it('refuses when none was still active', async () => {
    await expect(bulkSuspendBusinessesAction([ONE, TWO])).resolves.toEqual({
      success: false,
      error: 'None of these businesses is still active, so none was suspended. Refresh the page to see their current status.',
    })
  })

  it('reports only the businesses actually reactivated', async () => {
    changed = [TWO]
    await expect(bulkReactivateBusinessesAction([ONE, TWO])).resolves.toEqual({ success: true, count: 1 })
  })

  it('refuses when none was still suspended', async () => {
    await expect(bulkReactivateBusinessesAction([ONE])).resolves.toEqual({
      success: false,
      error: 'None of these businesses is still suspended, so none was reactivated. Refresh the page to see their current status.',
    })
  })
})

describe('actionDone (toast wording)', () => {
  it.each([
    ['approve', 'approved'],
    ['reject', 'rejected'],
    ['suspend', 'suspended'],
    ['reactivate', 'reactivated'],
    ['delete', 'deleted'],
  ] as const)('%s reads %s', (action, done) => {
    expect(actionDone(action)).toBe(done)
  })
})
