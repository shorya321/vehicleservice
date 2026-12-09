/**
 * Admin audit #4 batch 2: business account refusals reach the admin as sentences.
 * Suspend, reactivate (single and bulk) and delete passed Postgres text to the toast,
 * and the credit adjustment route returned the wallet RPC's raw error, including the
 * wallet_balance_check refusal when two adjustments race below zero.
 */

import { NextRequest } from 'next/server'
import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let errors: Partial<Record<string, { code?: string; message: string }>>
let rpcError: { code?: string; message: string } | null

const BIZ = '11111111-1111-4111-8111-111111111111'

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'profiles') return { data: { role: 'admin' }, error: null }
  const error = errors[`${q.table}.${q.op}`]
  if (error) return { data: null, error }
  // Status updates return the rows they changed; an empty list now means nothing changed.
  if (q.table === 'business_accounts' && q.op === 'update') return { data: [{ id: BIZ }], error: null }
  if (q.table === 'business_accounts' && q.op === 'select') {
    return { data: { id: BIZ, business_name: 'AUDIT', wallet_balance: 500 }, error: null }
  }
  return { data: [], error: null }
}

/** Built at module load, before `calls` exists, so each query looks the fake up then. */
function serviceClient() {
  return {
    from: (table: string) => makeFakeClient(respond, calls).from(table),
    rpc: async () => (rpcError ? { data: null, error: rpcError } : { data: 400, error: null }),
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
jest.mock('@/lib/vercel/api', () => ({ removeDomainFromVercel: jest.fn(), isVercelConfigured: () => false }))
jest.mock('@/lib/stripe/server', () => ({ stripe: null }))
jest.mock('@/lib/business/admin/account-status', () => ({
  approveBusinessAccount: jest.fn(),
  rejectBusinessAccount: jest.fn(),
}))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), unstable_cache: (fn: unknown) => fn }))

import {
  bulkReactivateBusinessesAction,
  bulkSuspendBusinessesAction,
  deleteBusinessAction,
  quickReactivateBusinessAction,
  quickSuspendBusinessAction,
} from '@/app/admin/(shell)/businesses/actions'
import { POST as adjustCredits } from '@/app/api/admin/businesses/[id]/credits/route'

const raw = { code: '22P02', message: 'invalid input syntax for type uuid: "x"' }

beforeEach(() => {
  calls = []
  errors = {}
  rpcError = null
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => jest.restoreAllMocks())

describe('status changes', () => {
  it('succeed as before', async () => {
    await expect(quickSuspendBusinessAction(BIZ)).resolves.toEqual({ success: true })
    await expect(bulkReactivateBusinessesAction([BIZ])).resolves.toEqual({ success: true, count: 1 })
  })

  it('never pass database text through', async () => {
    errors = { 'business_accounts.update': raw }
    await expect(quickSuspendBusinessAction(BIZ)).resolves.toEqual({
      success: false,
      error: 'Could not suspend the business. Please try again.',
    })
    await expect(quickReactivateBusinessAction(BIZ)).resolves.toEqual({
      success: false,
      error: 'Could not reactivate the business. Please try again.',
    })
    await expect(bulkSuspendBusinessesAction([BIZ])).resolves.toEqual({
      success: false,
      error: 'Could not suspend these businesses. Please try again.',
    })
    await expect(bulkReactivateBusinessesAction([BIZ])).resolves.toEqual({
      success: false,
      error: 'Could not reactivate these businesses. Please try again.',
    })
  })
})

describe('deleteBusinessAction', () => {
  it('keeps the linked-records message', async () => {
    // The delete runs inside admin_delete_business, so its refusal arrives from the RPC.
    rpcError = { code: '23503', message: 'violates foreign key constraint "x"' }
    await expect(deleteBusinessAction(BIZ)).resolves.toEqual({
      success: false,
      error: 'This business still has records linked from elsewhere and cannot be deleted yet.',
    })
  })

  it('never passes other database text through', async () => {
    rpcError = raw
    await expect(deleteBusinessAction(BIZ)).resolves.toEqual({
      success: false,
      error: 'Could not delete the business account. Please try again.',
    })
  })
})

describe('credit adjustment route', () => {
  async function adjust(amount: number): Promise<{ status: number; body: { error?: string } }> {
    const request = new NextRequest(`http://localhost/api/admin/businesses/${BIZ}/credits`, {
      method: 'POST',
      body: JSON.stringify({ amount, reason: 'AUDIT adjustment' }),
      headers: { 'content-type': 'application/json' },
    })
    const response = await adjustCredits(request, { params: Promise.resolve({ id: BIZ }) })
    return { status: response.status, body: await response.json() }
  }

  it('succeeds as before', async () => {
    const { status } = await adjust(-100)
    expect(status).toBe(200)
  })

  it('names a balance that another adjustment already lowered', async () => {
    rpcError = {
      code: '23514',
      message: 'new row for relation "business_accounts" violates check constraint "business_accounts_wallet_balance_check"',
    }
    const { status, body } = await adjust(-100)
    expect(status).toBe(400)
    expect(body.error).toBe(
      'This adjustment would make the balance negative. Refresh the page to see the current balance.'
    )
  })

  it('never passes other RPC text through', async () => {
    rpcError = { code: 'P0001', message: `Business account not found: ${BIZ}` }
    const { status, body } = await adjust(50)
    expect(status).toBe(500)
    expect(body.error).toBe('Could not adjust the credits. Please try again.')
  })
})
