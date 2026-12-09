/**
 * Admin audit #4 batch 2: deleting a user appended Postgres text to two of its refusals:
 * "Failed to delete business account: <db text>" and "Failed to delete this user's
 * bookings: <db text>". The detail now stays in the server log.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

let calls: FakeQuery[]
let errors: Partial<Record<string, { code?: string; message: string }>>

const USER = 'user-1'
const ACCOUNT = 'acct-1'

function respond(q: FakeQuery): { data: unknown; error: unknown; count?: number } {
  const error = errors[`${q.table}.${q.op}`]
  if (error) return { data: null, error }
  if (q.table === 'profiles') return { data: { role: 'business', email: 'owner@example.invalid' }, error: null }
  if (q.table === 'business_users' && q.columns === 'id, role, business_account_id') {
    return { data: { id: 'bu-1', role: 'owner', business_account_id: ACCOUNT }, error: null }
  }
  if (q.table === 'business_accounts' && q.op === 'select') return { data: { business_name: 'AUDIT' }, error: null }
  // No other members, and an empty tenant: nothing blocks the delete.
  return { data: null, error: null, count: 0 }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: jest.fn() }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: jest.fn() }))
jest.mock('@/lib/vehicles/server-storage', () => ({
  getVehicleImageUrlsForUsers: jest.fn(),
  removeVehicleImages: jest.fn(),
}))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

import { cleanupBusinessData, deleteCustomerBookings } from '@/app/admin/(shell)/users/actions/user-delete.actions'

const admin = () => makeFakeClient(respond, calls) as unknown as SupabaseClient
const raw = { code: '57014', message: 'canceling statement due to statement timeout' }

beforeEach(() => {
  calls = []
  errors = {}
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => jest.restoreAllMocks())

describe('cleanupBusinessData (sole owner of an empty business)', () => {
  it('deletes the business as before', async () => {
    await expect(cleanupBusinessData(admin(), USER)).resolves.toEqual({})
    expect(calls.filter((c) => c.table === 'business_accounts' && c.op === 'delete')).toHaveLength(1)
  })

  it('keeps the quotation-link message', async () => {
    errors = { 'business_accounts.delete': { code: '23503', message: 'violates foreign key constraint "x"' } }
    await expect(cleanupBusinessData(admin(), USER)).resolves.toEqual({
      error: 'This business has records created from a quotation. Remove them from their quotation before deleting.',
    })
  })

  it('never passes other database text through', async () => {
    errors = { 'business_accounts.delete': raw }
    await expect(cleanupBusinessData(admin(), USER)).resolves.toEqual({
      error: "Could not delete this user's business account. Please try again.",
    })
  })
})

describe('deleteCustomerBookings', () => {
  it('never passes database text through', async () => {
    errors = { 'bookings.delete': raw }
    await expect(deleteCustomerBookings(admin(), USER)).resolves.toEqual({
      error: "Could not delete this user's bookings. Please try again.",
    })
  })

  it('succeeds as before', async () => {
    await expect(deleteCustomerBookings(admin(), USER)).resolves.toEqual({})
  })
})
